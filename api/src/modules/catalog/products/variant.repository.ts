import type { Prisma, Variant, VariantStatus } from "@prisma/client";
import type { Db } from "../../../lib/db.js";
import type { Tx } from "../../../lib/transaction.js";

export interface VariantData {
  sku: string;
  name: string;
  options: Record<string, string>;
  price: number;
  compareAtPrice: number | null;
  status: VariantStatus;
  position: number;
  minOrderQuantity: number;
  reorderLevel?: number | null;
}

export class VariantRepository {
  constructor(private readonly db: Db | Tx) {}

  findById(businessId: string, id: string): Promise<Variant | null> {
    return this.db.variant.findUnique({ where: { businessId_id: { businessId, id } } });
  }

  /** Existing variants for these SKUs, with the slug of the product they belong to. */
  findBySkus(businessId: string, skus: string[]) {
    return this.db.variant.findMany({
      where: { businessId, sku: { in: skus } },
      select: { id: true, sku: true, productId: true, product: { select: { slug: true } } },
    });
  }

  async skuExists(businessId: string, sku: string, exceptId?: string): Promise<boolean> {
    const count = await this.db.variant.count({ where: { businessId, sku, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
    return count > 0;
  }

  create(businessId: string, productId: string, data: VariantData): Promise<Variant> {
    return this.db.variant.create({ data: { businessId, productId, ...data } });
  }

  update(businessId: string, id: string, data: Partial<VariantData>): Promise<Variant> {
    return this.db.variant.update({
      where: { businessId_id: { businessId, id } },
      data: data as Prisma.VariantUpdateInput,
    });
  }

  countActive(businessId: string, productId: string): Promise<number> {
    return this.db.variant.count({ where: { businessId, productId, status: "ACTIVE" } });
  }
}
