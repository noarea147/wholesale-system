import type { Promotion } from "@prisma/client";
import { BusinessRuleError } from "../../lib/errors.js";

/**
 * Whether a promotion applies right now to this basket, and for how much.
 * Pure: the caller enforces the redemption cap atomically when the order is written.
 */
export function promotionDiscount(
  promotion: Pick<Promotion, "kind" | "value" | "minSubtotal" | "startsAt" | "endsAt" | "status" | "maxRedemptions" | "redemptions" | "oncePerCustomer">,
  subtotal: number,
  now: Date,
  context: { signedIn: boolean },
): number {
  const invalid = (message: string, code = "PROMO_INVALID") => new BusinessRuleError(message, code);

  if (promotion.status !== "ACTIVE") throw invalid("This promo code is not active");
  if (promotion.startsAt && now < promotion.startsAt) throw invalid("This promo code is not valid yet");
  if (promotion.endsAt && now >= promotion.endsAt) throw invalid("This promo code has expired");
  if (promotion.maxRedemptions !== null && promotion.redemptions >= promotion.maxRedemptions) {
    throw invalid("This promo code has been fully used", "PROMO_EXHAUSTED");
  }
  if (promotion.oncePerCustomer && !context.signedIn) {
    throw invalid("Sign in to use this promo code", "PROMO_REQUIRES_ACCOUNT");
  }
  if (promotion.minSubtotal !== null && subtotal < promotion.minSubtotal) {
    throw new BusinessRuleError("Your basket is below this promo code's minimum", "PROMO_MINIMUM_NOT_MET", {
      minSubtotal: promotion.minSubtotal,
    });
  }

  return discountAmount(promotion, subtotal);
}

/**
 * The arithmetic alone, for an order that already earned the promotion and is being changed:
 * a percentage of the goods, or a fixed amount, never more than the goods; nothing once the
 * basket falls below the promotion's minimum.
 */
export function discountAmount(promotion: Pick<Promotion, "kind" | "value" | "minSubtotal">, subtotal: number): number {
  if (promotion.minSubtotal !== null && subtotal < promotion.minSubtotal) return 0;
  const raw = promotion.kind === "PERCENT" ? Math.floor((subtotal * promotion.value) / 10_000) : promotion.value;
  return Math.min(raw, subtotal); // a discount never makes goods negative
}

/** Commission on goods actually paid for (after discount, delivery excluded), rounded down. */
export function commissionAmount(goodsAfterDiscount: number, commissionBps: number): number {
  return Math.floor((goodsAfterDiscount * commissionBps) / 10_000);
}

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}
