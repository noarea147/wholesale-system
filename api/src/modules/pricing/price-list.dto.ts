import type { PriceList } from "@prisma/client";
import { money, type Money } from "../../lib/money.js";
import type { EntryWithVariant } from "./price-list.repository.js";

export interface PriceListDto {
  id: string;
  name: string;
  status: PriceList["status"];
  minOrderAmount: number | null;
  createdAt: string;
}

export interface PriceListEntryDto {
  variantId: string;
  sku: string;
  variantName: string;
  retailPrice: Money;
  tiers: { minQuantity: number; unitPrice: Money }[];
}

export function toPriceListDto(priceList: PriceList): PriceListDto {
  return {
    id: priceList.id,
    name: priceList.name,
    status: priceList.status,
    minOrderAmount: priceList.minOrderAmount,
    createdAt: priceList.createdAt.toISOString(),
  };
}

/** Groups flat tier rows into one entry per variant (rows arrive sorted by sku, then minQuantity). */
export function toEntryDtos(rows: EntryWithVariant[], currency: string): PriceListEntryDto[] {
  const byVariant = new Map<string, PriceListEntryDto>();
  for (const row of rows) {
    let entry = byVariant.get(row.variantId);
    if (!entry) {
      entry = {
        variantId: row.variant.id,
        sku: row.variant.sku,
        variantName: row.variant.name,
        retailPrice: money(row.variant.price, currency),
        tiers: [],
      };
      byVariant.set(row.variantId, entry);
    }
    entry.tiers.push({ minQuantity: row.minQuantity, unitPrice: money(row.unitPrice, currency) });
  }
  return [...byVariant.values()];
}
