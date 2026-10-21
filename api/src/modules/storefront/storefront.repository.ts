import type { Business, Category, Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { ProductWithDetails } from "../catalog/products/product.repository.js";

export type Shop = Pick<
  Business,
  "id" | "name" | "slug" | "currency" | "deliveryEnabled" | "pickupEnabled" | "deliveryFee" | "freeDeliveryThreshold"
>;

/** Only what customers may see: published products and their active variants. */
const publicDetails = {
  variants: { where: { status: "ACTIVE" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  images: {
    orderBy: { position: "asc" },
    include: { upload: { select: { provider: true, url: true, width: true, height: true } } },
  },
} satisfies Prisma.ProductInclude;

/**
 * Read model for the public shop. Every query is filtered to visible data here,
 * so a forgotten filter in a service cannot expose drafts or archived items.
 */
export class StorefrontRepository {
  constructor(private readonly db: Db) {}

  /** Active shops, for the public directory and the sitemap. Public facts only. */
  async listShops(page: PageQuery, q?: string) {
    const rows = await this.db.business.findMany({
      where: { status: "ACTIVE", ...(q ? { name: { contains: q, mode: "insensitive" } } : {}) },
      select: { id: true, name: true, slug: true, createdAt: true },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  findShop(slug: string): Promise<Shop | null> {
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
      },
    });
  }

  /** Points of sale customers can pick up from. Public information only. */
  pickupLocations(businessId: string) {
    return this.db.location.findMany({
      where: { businessId, type: "POINT_OF_SALE", status: "ACTIVE", sellsOnline: true },
      select: { id: true, name: true, addressLine: true, city: true, phone: true, latitude: true, longitude: true },
      orderBy: { name: "asc" },
    });
  }

  categories(businessId: string): Promise<Category[]> {
    return this.db.category.findMany({ where: { businessId }, orderBy: [{ position: "asc" }, { name: "asc" }] });
  }

  async products(
    businessId: string,
    filters: { categoryIds?: string[]; q?: string; variantIds?: string[] },
    page: PageQuery,
  ): Promise<Page<ProductWithDetails>> {
    const rows = await this.db.product.findMany({
      where: {
        businessId,
        status: "ACTIVE",
        ...(filters.categoryIds ? { categoryId: { in: filters.categoryIds } } : {}),
        ...(filters.q ? { name: { contains: filters.q, mode: "insensitive" } } : {}),
        ...(filters.variantIds ? { variants: { some: { id: { in: filters.variantIds }, status: "ACTIVE" } } } : {}),
      },
      include: publicDetails,
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  product(businessId: string, slug: string): Promise<ProductWithDetails | null> {
    return this.db.product.findFirst({ where: { businessId, slug, status: "ACTIVE" }, include: publicDetails });
  }

  /** Variants with available stock at an active location that sells online. Quantities are never exposed. */
  async inStockVariantIds(businessId: string, variantIds: string[]): Promise<Set<string>> {
    if (variantIds.length === 0) return new Set();
    const rows = await this.db.$queryRaw<{ variantId: string }[]>`
      SELECT DISTINCT s.variant_id AS "variantId"
      FROM stock_levels s
      JOIN locations l ON l.id = s.location_id
      WHERE s.business_id = ${businessId}::uuid
        AND s.variant_id = ANY(${variantIds}::uuid[])
        AND l.status = 'ACTIVE' AND l.sells_online
        AND s.on_hand - s.reserved > 0`;
    return new Set(rows.map((row) => row.variantId));
  }
}
