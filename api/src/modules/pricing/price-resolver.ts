/**
 * The single source of truth for "what does this unit cost this customer at this quantity".
 * Pure and synchronous: the storefront uses it to display prices, checkout (Phase 4) uses it
 * to charge them, so what a customer sees is exactly what they pay.
 */

export interface PriceTier {
  minQuantity: number;
  unitPrice: number;
}

export interface ResolvedPrice {
  unitPrice: number;
  source: "RETAIL" | "PRICE_LIST";
  /** The tier that applied, when source is PRICE_LIST. */
  tierMinQuantity: number | null;
}

/**
 * Rules:
 * 1. Without tiers (retail customer, or no negotiated price for this variant) → retail price.
 * 2. Otherwise the tier with the highest `minQuantity` that the quantity reaches applies.
 * 3. A customer never pays more than retail: if the applicable tier is not cheaper, retail wins.
 */
export function resolveUnitPrice(retailPrice: number, quantity: number, tiers: readonly PriceTier[]): ResolvedPrice {
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError("quantity must be a positive integer");

  let applicable: PriceTier | null = null;
  for (const tier of tiers) {
    if (tier.minQuantity <= quantity && (!applicable || tier.minQuantity > applicable.minQuantity)) {
      applicable = tier;
    }
  }

  if (!applicable || applicable.unitPrice >= retailPrice) {
    return { unitPrice: retailPrice, source: "RETAIL", tierMinQuantity: null };
  }
  return { unitPrice: applicable.unitPrice, source: "PRICE_LIST", tierMinQuantity: applicable.minQuantity };
}

/** The tiers a customer will actually get, as shown on a product page (sorted, never above retail). */
export function effectiveTiers(retailPrice: number, tiers: readonly PriceTier[]): PriceTier[] {
  return [...tiers]
    .sort((a, b) => a.minQuantity - b.minQuantity)
    .map((tier) => ({ minQuantity: tier.minQuantity, unitPrice: resolveUnitPrice(retailPrice, tier.minQuantity, tiers).unitPrice }))
    .filter((tier) => tier.unitPrice < retailPrice);
}
