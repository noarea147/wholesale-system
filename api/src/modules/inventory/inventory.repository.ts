import type { Location, Prisma, StockLevel, StockMovement, StockMovementType, Variant } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";


/** What a person needs to read a ledger line: the item and the place, by name. */
const movementNames = {
  variant: { select: { id: true, sku: true, name: true, product: { select: { name: true } } } },
  location: { select: { id: true, name: true } },
} satisfies Prisma.StockMovementInclude;
export type MovementWithNames = Prisma.StockMovementGetPayload<{ include: typeof movementNames }>;

export interface Balance {
  onHand: number;
  reserved: number;
}

export interface MovementData {
  businessId: string;
  locationId: string;
  variantId: string;
  type: StockMovementType;
  onHandDelta: number;
  reservedDelta: number;
  after: Balance;
  reason: string | null;
  referenceType: string | null;
  referenceId: string | null;
  actorUserId: string | null;
}

export type LevelWithVariant = StockLevel & {
  variant: Pick<Variant, "id" | "sku" | "name"> & { product: { id: string; name: string } };
};
export type LevelWithLocation = StockLevel & { location: Pick<Location, "id" | "name" | "code" | "type" | "status"> };

/**
 * Stock writes are single conditional SQL statements. The WHERE clause is the business
 * rule ("enough available stock"), so two concurrent requests can never both take the
 * last unit: the second UPDATE simply matches no row. The CHECK constraints on the
 * table are the final safety net.
 */
export class InventoryRepository {
  constructor(private readonly db: Db | Tx) {}

  // ─────────────── Writes (call inside a transaction, together with recordMovement) ───────────────

  /** Adds to on-hand, creating the stock row if needed. */
  async addOnHand(businessId: string, locationId: string, variantId: string, quantity: number): Promise<Balance> {
    const rows = await this.db.$queryRaw<Balance[]>`
      INSERT INTO stock_levels (id, business_id, location_id, variant_id, on_hand, reserved, updated_at)
      VALUES (gen_random_uuid(), ${businessId}::uuid, ${locationId}::uuid, ${variantId}::uuid, ${quantity}, 0, (now() AT TIME ZONE 'UTC'))
      ON CONFLICT (location_id, variant_id)
      DO UPDATE SET on_hand = stock_levels.on_hand + EXCLUDED.on_hand, updated_at = (now() AT TIME ZONE 'UTC')
      RETURNING on_hand AS "onHand", reserved`;
    return rows[0]!;
  }

  /** Removes available (unreserved) stock. Returns null when there is not enough. */
  async takeAvailable(businessId: string, locationId: string, variantId: string, quantity: number): Promise<Balance | null> {
    const rows = await this.db.$queryRaw<Balance[]>`
      UPDATE stock_levels SET on_hand = on_hand - ${quantity}, updated_at = (now() AT TIME ZONE 'UTC')
      WHERE business_id = ${businessId}::uuid AND location_id = ${locationId}::uuid AND variant_id = ${variantId}::uuid
        AND on_hand - reserved >= ${quantity}
      RETURNING on_hand AS "onHand", reserved`;
    return rows[0] ?? null;
  }

  /** Moves available stock into reserved (an order is holding it). Returns null when there is not enough. */
  async reserve(businessId: string, locationId: string, variantId: string, quantity: number): Promise<Balance | null> {
    const rows = await this.db.$queryRaw<Balance[]>`
      UPDATE stock_levels SET reserved = reserved + ${quantity}, updated_at = (now() AT TIME ZONE 'UTC')
      WHERE business_id = ${businessId}::uuid AND location_id = ${locationId}::uuid AND variant_id = ${variantId}::uuid
        AND on_hand - reserved >= ${quantity}
      RETURNING on_hand AS "onHand", reserved`;
    return rows[0] ?? null;
  }

  /** Gives reserved stock back to available. Returns null if less than `quantity` is reserved. */
  async release(businessId: string, locationId: string, variantId: string, quantity: number): Promise<Balance | null> {
    const rows = await this.db.$queryRaw<Balance[]>`
      UPDATE stock_levels SET reserved = reserved - ${quantity}, updated_at = (now() AT TIME ZONE 'UTC')
      WHERE business_id = ${businessId}::uuid AND location_id = ${locationId}::uuid AND variant_id = ${variantId}::uuid
        AND reserved >= ${quantity}
      RETURNING on_hand AS "onHand", reserved`;
    return rows[0] ?? null;
  }

  /** Reserved stock physically leaves (order handed over). Returns null if less than `quantity` is reserved. */
  async consumeReserved(businessId: string, locationId: string, variantId: string, quantity: number): Promise<Balance | null> {
    const rows = await this.db.$queryRaw<Balance[]>`
      UPDATE stock_levels SET on_hand = on_hand - ${quantity}, reserved = reserved - ${quantity}, updated_at = (now() AT TIME ZONE 'UTC')
      WHERE business_id = ${businessId}::uuid AND location_id = ${locationId}::uuid AND variant_id = ${variantId}::uuid
        AND reserved >= ${quantity}
      RETURNING on_hand AS "onHand", reserved`;
    return rows[0] ?? null;
  }

  /** Locks the stock row (creating an empty one if needed) and returns its balance. For stock counts. */
  async lockLevel(businessId: string, locationId: string, variantId: string): Promise<Balance> {
    await this.db.$executeRaw`
      INSERT INTO stock_levels (id, business_id, location_id, variant_id, on_hand, reserved, updated_at)
      VALUES (gen_random_uuid(), ${businessId}::uuid, ${locationId}::uuid, ${variantId}::uuid, 0, 0, (now() AT TIME ZONE 'UTC'))
      ON CONFLICT (location_id, variant_id) DO NOTHING`;
    const rows = await this.db.$queryRaw<Balance[]>`
      SELECT on_hand AS "onHand", reserved FROM stock_levels
      WHERE business_id = ${businessId}::uuid AND location_id = ${locationId}::uuid AND variant_id = ${variantId}::uuid
      FOR UPDATE`;
    return rows[0]!;
  }

  /** Sets on-hand on a row previously locked with lockLevel. */
  async setOnHand(businessId: string, locationId: string, variantId: string, onHand: number): Promise<Balance> {
    const rows = await this.db.$queryRaw<Balance[]>`
      UPDATE stock_levels SET on_hand = ${onHand}, updated_at = (now() AT TIME ZONE 'UTC')
      WHERE business_id = ${businessId}::uuid AND location_id = ${locationId}::uuid AND variant_id = ${variantId}::uuid
      RETURNING on_hand AS "onHand", reserved`;
    return rows[0]!;
  }

  async recordMovement(data: MovementData): Promise<void> {
    const { after, ...rest } = data;
    await this.db.stockMovement.create({ data: { ...rest, onHandAfter: after.onHand, reservedAfter: after.reserved } });
  }

  // ─────────────── Reads ───────────────

  async levelsAtLocation(
    businessId: string,
    locationId: string,
    filters: { q?: string },
    page: PageQuery,
  ): Promise<Page<LevelWithVariant>> {
    const { orderBy: _ignored, ...paging } = pageArgs(page);
    const rows = await this.db.stockLevel.findMany({
      where: {
        businessId,
        locationId,
        ...(filters.q
          ? {
              variant: {
                OR: [
                  { sku: { contains: filters.q, mode: "insensitive" } },
                  { product: { name: { contains: filters.q, mode: "insensitive" } } },
                ],
              },
            }
          : {}),
      },
      include: { variant: { select: { id: true, sku: true, name: true, product: { select: { id: true, name: true } } } } },
      ...paging,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
    return toPage(rows, page.limit);
  }

  levelsForVariant(businessId: string, variantId: string, locationIds: string[] | null): Promise<LevelWithLocation[]> {
    return this.db.stockLevel.findMany({
      where: { businessId, variantId, ...(locationIds ? { locationId: { in: locationIds } } : {}) },
      include: { location: { select: { id: true, name: true, code: true, type: true, status: true } } },
      orderBy: { location: { name: "asc" } },
    });
  }

  async movements(
    businessId: string,
    filters: { locationIds?: string[]; variantId?: string; type?: StockMovementType },
    page: PageQuery,
  ): Promise<Page<MovementWithNames>> {
    const where: Prisma.StockMovementWhereInput = {
      businessId,
      ...(filters.locationIds ? { locationId: { in: filters.locationIds } } : {}),
      ...(filters.variantId ? { variantId: filters.variantId } : {}),
      ...(filters.type ? { type: filters.type } : {}),
    };
    const rows = await this.db.stockMovement.findMany({ where, include: movementNames, ...pageArgs(page) });
    return toPage(rows, page.limit);
  }
}
