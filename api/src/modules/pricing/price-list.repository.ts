import type { PriceList, PriceListEntry, PriceListStatus, Variant } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import type { Tx } from "../../lib/transaction.js";
import type { PriceTier } from "./price-resolver.js";

export type EntryWithVariant = PriceListEntry & { variant: Pick<Variant, "id" | "sku" | "name" | "price"> };

export class PriceListRepository {
  constructor(private readonly db: Db | Tx) {}

  list(businessId: string): Promise<PriceList[]> {
    return this.db.priceList.findMany({ where: { businessId }, orderBy: { name: "asc" } });
  }

  findById(businessId: string, id: string): Promise<PriceList | null> {
    return this.db.priceList.findUnique({ where: { businessId_id: { businessId, id } } });
  }

  async nameExists(businessId: string, name: string, exceptId?: string): Promise<boolean> {
    const count = await this.db.priceList.count({
      where: { businessId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    });
    return count > 0;
  }

  create(businessId: string, name: string, minOrderAmount: number | null): Promise<PriceList> {
    return this.db.priceList.create({ data: { businessId, name, minOrderAmount } });
  }

  update(
    businessId: string,
    id: string,
    data: { name?: string; status?: PriceListStatus; minOrderAmount?: number | null },
  ): Promise<PriceList> {
    return this.db.priceList.update({ where: { businessId_id: { businessId, id } }, data });
  }

  entries(businessId: string, priceListId: string): Promise<EntryWithVariant[]> {
    return this.db.priceListEntry.findMany({
      where: { businessId, priceListId },
      include: { variant: { select: { id: true, sku: true, name: true, price: true } } },
      orderBy: [{ variant: { sku: "asc" } }, { minQuantity: "asc" }],
    });
  }

  /** Tiers of one price list for many variants at once (avoids one query per variant). */
  async tiersForVariants(businessId: string, priceListId: string, variantIds: string[]): Promise<Map<string, PriceTier[]>> {
    const rows = await this.db.priceListEntry.findMany({
      where: { businessId, priceListId, variantId: { in: variantIds } },
      select: { variantId: true, minQuantity: true, unitPrice: true },
    });
    const byVariant = new Map<string, PriceTier[]>();
    for (const { variantId, minQuantity, unitPrice } of rows) {
      byVariant.set(variantId, [...(byVariant.get(variantId) ?? []), { minQuantity, unitPrice }]);
    }
    return byVariant;
  }

  /** Replaces all tiers of one variant in one price list. Call inside a transaction. */
  async replaceTiers(businessId: string, priceListId: string, variantId: string, tiers: PriceTier[]): Promise<void> {
    await this.db.priceListEntry.deleteMany({ where: { businessId, priceListId, variantId } });
    await this.db.priceListEntry.createMany({
      data: tiers.map((tier) => ({ businessId, priceListId, variantId, ...tier })),
    });
  }
}
