import { describe, expect, it } from "vitest";
import { effectiveTiers, resolveUnitPrice } from "../src/modules/pricing/price-resolver.js";

const RETAIL = 45_000; // 45.000 TND
const tiers = [
  { minQuantity: 1, unitPrice: 40_000 },
  { minQuantity: 50, unitPrice: 36_500 },
  { minQuantity: 200, unitPrice: 33_000 },
];

describe("resolveUnitPrice", () => {
  it("charges retail when there are no tiers", () => {
    expect(resolveUnitPrice(RETAIL, 10, [])).toEqual({ unitPrice: RETAIL, source: "RETAIL", tierMinQuantity: null });
  });

  it.each([
    [1, 40_000, 1],
    [49, 40_000, 1],
    [50, 36_500, 50],
    [199, 36_500, 50],
    [200, 33_000, 200],
    [10_000, 33_000, 200],
  ])("quantity %i → %i (tier %i)", (quantity, unitPrice, tierMinQuantity) => {
    expect(resolveUnitPrice(RETAIL, quantity, tiers)).toEqual({ unitPrice, source: "PRICE_LIST", tierMinQuantity });
  });

  it("falls back to retail below the first tier", () => {
    expect(resolveUnitPrice(RETAIL, 9, [{ minQuantity: 10, unitPrice: 30_000 }]).source).toBe("RETAIL");
  });

  it("never charges more than retail, even if a tier is misconfigured", () => {
    expect(resolveUnitPrice(RETAIL, 5, [{ minQuantity: 1, unitPrice: 50_000 }])).toEqual({
      unitPrice: RETAIL,
      source: "RETAIL",
      tierMinQuantity: null,
    });
  });

  it("does not depend on tier order", () => {
    expect(resolveUnitPrice(RETAIL, 60, [...tiers].reverse()).unitPrice).toBe(36_500);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects invalid quantity %s", (quantity) => {
    expect(() => resolveUnitPrice(RETAIL, quantity, tiers)).toThrow(RangeError);
  });
});

describe("effectiveTiers", () => {
  it("sorts tiers and hides those that are not cheaper than retail", () => {
    expect(
      effectiveTiers(RETAIL, [
        { minQuantity: 100, unitPrice: 35_000 },
        { minQuantity: 1, unitPrice: 46_000 },
      ]),
    ).toEqual([{ minQuantity: 100, unitPrice: 35_000 }]);
  });
});
