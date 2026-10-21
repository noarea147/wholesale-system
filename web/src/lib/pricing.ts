import type { Money, PublicProduct } from "@commerce/sdk";

type Variant = PublicProduct["variants"][number];

/**
 * The unit price this viewer pays for `quantity` — the API's rule, for display: the largest
 * quantity break reached, never above retail. The checkout quote is always the final word.
 */
export function unitPriceFor(variant: Variant, quantity: number): Money {
  let best = variant.price;
  for (const tier of variant.tiers) {
    if (quantity >= tier.minQuantity && tier.unitPrice.amount < best.amount) best = tier.unitPrice;
  }
  return best;
}

/** The lowest price shown on a product card ("from …"). */
export function lowestPrice(product: PublicProduct): Money | null {
  let lowest: Money | null = null;
  for (const variant of product.variants) {
    for (const candidate of [variant.price, ...variant.tiers.map((t) => t.unitPrice)]) {
      if (!lowest || candidate.amount < lowest.amount) lowest = candidate;
    }
  }
  return lowest;
}
