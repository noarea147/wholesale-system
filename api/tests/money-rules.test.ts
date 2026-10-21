import { describe, expect, it } from "vitest";
import { allocate, computeInvoice, vatIncluded } from "../src/modules/invoices/invoice-calculator.js";
import { commissionAmount, promotionDiscount } from "../src/modules/promotions/promotion-rules.js";

describe("VAT and invoice breakdown", () => {
  it("extracts VAT from tax-inclusive amounts (19% of 119.000 TND is 19.000)", () => {
    expect(vatIncluded(119_000, 1900)).toBe(19_000);
    expect(vatIncluded(45_000, 1900)).toBe(7_185); // 45.000 → 37.815 + 7.185
    expect(vatIncluded(10_000, 0)).toBe(0);
  });

  it("allocates a discount proportionally and exactly", () => {
    expect(allocate(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocate(1_000, [90_000, 190_000])).toEqual([321, 679]);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
    for (const [amount, weights] of [[7, [3, 3, 3]], [99_999, [1, 2, 3, 4]], [1, [100, 1]]] as [number, number[]][]) {
      expect(allocate(amount, weights).reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });

  it("builds a mixed-rate invoice whose total equals the order total", () => {
    const invoice = computeInvoice({
      lines: [
        { sku: "OIL-1L", description: "Engine Oil 1 L", quantity: 2, unitPrice: 45_000, lineTotal: 90_000, vatRateBps: 1900 },
        { sku: "BOOK", description: "Manual", quantity: 1, unitPrice: 21_400, lineTotal: 21_400, vatRateBps: 700 },
      ],
      discount: 11_140, // 10%
      deliveryFee: 7_000,
      deliveryVatRateBps: 1900,
    });

    expect(invoice.totalInclVat).toBe(90_000 + 21_400 - 11_140 + 7_000);
    expect(invoice.lines.map((line) => line.discount)).toEqual([9_000, 2_140, 0]);
    expect(invoice.lines.map((line) => line.sku)).toEqual(["OIL-1L", "BOOK", "DELIVERY"]);
    expect(invoice.vatSummary.map((bucket) => bucket.vatRateBps)).toEqual([700, 1900]);
    expect(invoice.totalExclVat + invoice.totalVat).toBe(invoice.totalInclVat);
    for (const line of invoice.lines) expect(line.totalExclVat + line.vat).toBe(line.totalInclVat);
  });

  it("omits the delivery line when delivery is free", () => {
    const invoice = computeInvoice({
      lines: [{ sku: "A", description: "A", quantity: 1, unitPrice: 1000, lineTotal: 1000, vatRateBps: 1900 }],
      discount: 0,
      deliveryFee: 0,
      deliveryVatRateBps: 1900,
    });
    expect(invoice.lines).toHaveLength(1);
  });
});

describe("promotions", () => {
  const base = {
    kind: "PERCENT" as const,
    value: 1000,
    minSubtotal: null,
    startsAt: null,
    endsAt: null,
    status: "ACTIVE" as const,
    maxRedemptions: null,
    redemptions: 0,
    oncePerCustomer: false,
  };
  const now = new Date("2026-10-19T10:00:00Z");

  it("computes percent and fixed discounts, never below zero", () => {
    expect(promotionDiscount(base, 90_000, now, { signedIn: false })).toBe(9_000);
    expect(promotionDiscount({ ...base, value: 333 }, 1_000, now, { signedIn: false })).toBe(33); // rounded down
    expect(promotionDiscount({ ...base, kind: "FIXED_AMOUNT", value: 5_000 }, 90_000, now, { signedIn: false })).toBe(5_000);
    expect(promotionDiscount({ ...base, kind: "FIXED_AMOUNT", value: 50_000 }, 20_000, now, { signedIn: false })).toBe(20_000);
  });

  it.each([
    [{ status: "DISABLED" as const }, "PROMO_INVALID"],
    [{ startsAt: new Date("2026-11-01") }, "PROMO_INVALID"],
    [{ endsAt: new Date("2026-10-19T10:00:00Z") }, "PROMO_INVALID"],
    [{ maxRedemptions: 3, redemptions: 3 }, "PROMO_EXHAUSTED"],
    [{ oncePerCustomer: true }, "PROMO_REQUIRES_ACCOUNT"],
    [{ minSubtotal: 100_000 }, "PROMO_MINIMUM_NOT_MET"],
  ])("refuses %j with %s", (override, code) => {
    expect(() => promotionDiscount({ ...base, ...override }, 90_000, now, { signedIn: false })).toThrow(
      expect.objectContaining({ code }),
    );
  });

  it("commission is a rounded-down percentage of goods after discount", () => {
    expect(commissionAmount(80_000, 500)).toBe(4_000);
    expect(commissionAmount(12_345, 250)).toBe(308);
    expect(commissionAmount(0, 500)).toBe(0);
  });
});
