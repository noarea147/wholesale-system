import type { Business, Location, Prisma, Product, Variant } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";

export type CheckoutShop = Pick<
  Business,
  | "id"
  | "name"
  | "slug"
  | "currency"
  | "deliveryEnabled"
  | "pickupEnabled"
  | "deliveryFee"
  | "freeDeliveryThreshold"
  | "timezone"
  | "orderConfirmationMinutes"
  | "vatRateBps"
>;

export type CheckoutVariant = Pick<Variant, "id" | "sku" | "name" | "price" | "status" | "minOrderQuantity"> & {
  product: Pick<Product, "name" | "status" | "vatRateBps">;
};

export type FulfilmentCandidate = Pick<
  Location,
  "id" | "type" | "name" | "addressLine" | "city" | "latitude" | "longitude" | "deliveryRadiusKm"
> & { openingHours: Prisma.JsonValue };

export interface WantedLine {
  variantId: string;
  quantity: number;
}

/** Read queries checkout and dispatch need: the shop's settings, sellable variants, and where stock is. */
export class CheckoutRepository {
  constructor(private readonly db: Db | Tx) {}

  shop(slug: string): Promise<CheckoutShop | null> {
    return this.db.business.findFirst({
      where: { slug, status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        slug: true,
        currency: true,
        deliveryEnabled: true,
        pickupEnabled: true,
        deliveryFee: true,
        freeDeliveryThreshold: true,
        timezone: true,
        orderConfirmationMinutes: true,
        vatRateBps: true,
      },
    });
  }

  variants(businessId: string, variantIds: string[]): Promise<CheckoutVariant[]> {
    return this.db.variant.findMany({
      where: { businessId, id: { in: variantIds } },
      select: {
        id: true,
        sku: true,
        name: true,
        price: true,
        status: true,
        minOrderQuantity: true,
        product: { select: { name: true, status: true, vatRateBps: true } },
      },
    });
  }

  pickupLocation(businessId: string, locationId: string) {
    return this.db.location.findFirst({
      where: { businessId, id: locationId, type: "POINT_OF_SALE", status: "ACTIVE", sellsOnline: true },
      select: {
        id: true,
        type: true,
        name: true,
        addressLine: true,
        city: true,
        latitude: true,
        longitude: true,
        deliveryRadiusKm: true,
        openingHours: true,
      },
    });
  }

  /**
   * Active, online-selling locations (optionally limited to `locationIds`) that have every
   * wanted line available right now. A read, not a reservation: checkout still reserves
   * atomically and retries if another order took the stock in between.
   */
  locationsWithAllLines(
    businessId: string,
    lines: WantedLine[],
    options: { onlyIds?: string[]; excludeIds?: string[] } = {},
  ): Promise<FulfilmentCandidate[]> {
    const onlyIds = options.onlyIds ?? null;
    const excludeIds = options.excludeIds ?? [];
    const variantIds = lines.map((line) => line.variantId);
    const quantities = lines.map((line) => line.quantity);
    return this.db.$queryRaw<FulfilmentCandidate[]>`
      SELECT l.id, l.type, l.name, l.address_line AS "addressLine", l.city, l.latitude, l.longitude,
             l.delivery_radius_km AS "deliveryRadiusKm", l.opening_hours AS "openingHours"
      FROM locations l
      WHERE l.business_id = ${businessId}::uuid
        AND l.status = 'ACTIVE' AND l.sells_online
        AND (${onlyIds}::uuid[] IS NULL OR l.id = ANY(${onlyIds}::uuid[]))
        AND NOT (l.id = ANY(${excludeIds}::uuid[]))
        AND (
          SELECT count(*) FROM stock_levels s
          JOIN unnest(${variantIds}::uuid[], ${quantities}::int[]) AS wanted(variant_id, quantity)
            ON s.variant_id = wanted.variant_id
          WHERE s.location_id = l.id AND s.on_hand - s.reserved >= wanted.quantity
        ) = ${lines.length}`;
  }

  /** For "out of stock" answers: the most of each variant any single eligible location has. */
  async bestAvailability(businessId: string, variantIds: string[], locationIds?: string[]): Promise<Map<string, number>> {
    const rows = await this.db.$queryRaw<{ variantId: string; available: number }[]>`
      SELECT s.variant_id AS "variantId", max(s.on_hand - s.reserved)::int AS available
      FROM stock_levels s JOIN locations l ON l.id = s.location_id
      WHERE s.business_id = ${businessId}::uuid AND s.variant_id = ANY(${variantIds}::uuid[])
        AND l.status = 'ACTIVE' AND l.sells_online
        AND (${locationIds ?? null}::uuid[] IS NULL OR l.id = ANY(${locationIds ?? null}::uuid[]))
      GROUP BY s.variant_id`;
    return new Map(rows.map((row) => [row.variantId, row.available]));
  }
}
