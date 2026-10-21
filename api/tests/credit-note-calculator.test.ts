import { describe, expect, it } from "vitest";
import { computeInvoice } from "../src/modules/invoices/invoice-calculator.js";
import { computeCredit } from "../src/modules/returns/credit-note-calculator.js";

// 3 × 45.000 oil + 1 × 15.000 filter, 10% discount (15.000) spread over the lines, delivery 7.000.
const invoice = computeInvoice({
  lines: [
    { sku: "OIL", description: "Oil", quantity: 3, unitPrice: 45_000, lineTotal: 135_000, vatRateBps: 1_900 },
    { sku: "FLT", description: "Filter", quantity: 1, unitPrice: 15_000, lineTotal: 15_000, vatRateBps: 700 },
  ],
  discount: 15_000,
  deliveryFee: 7_000,
  deliveryVatRateBps: 1_900,
});
const oil = invoice.lines.find((l) => l.sku === "OIL")!;

describe("credit notes", () => {
  it("credit what was actually paid for the line, after its share of the discount", () => {
    const credit = computeCredit({ invoiceLines: invoice.lines, alreadyReturned: new Map(), returns: [{ sku: "OIL", quantity: 1 }], refundDelivery: false });
    expect(oil.totalInclVat).toBe(135_000 - 13_500);
    expect(credit.totalInclVat).toBe(40_500);
    expect(credit.totalVat + credit.totalExclVat).toBe(credit.totalInclVat);
    expect(credit.goodsInclVat).toBe(40_500);
  });

  it("returning everything in steps credits exactly the invoice, never a millime more or less", () => {
    // An awkward total: 3 units for 100 → 33 + 33 + 34.
    const lines = computeInvoice({ lines: [{ sku: "X", description: "X", quantity: 3, unitPrice: 34, lineTotal: 100, vatRateBps: 1_900 }], discount: 0, deliveryFee: 0, deliveryVatRateBps: 1_900 }).lines;
    let returned = 0;
    let credited = 0;
    for (const quantity of [1, 1, 1]) {
      const credit = computeCredit({ invoiceLines: lines, alreadyReturned: new Map([["X", returned]]), returns: [{ sku: "X", quantity }], refundDelivery: false });
      credited += credit.totalInclVat;
      returned += quantity;
    }
    expect(credited).toBe(100);
  });

  it("refuses more than was sold, unknown items, an empty return and a second delivery refund", () => {
    const base = { invoiceLines: invoice.lines, refundDelivery: false };
    expect(() => computeCredit({ ...base, alreadyReturned: new Map([["OIL", 2]]), returns: [{ sku: "OIL", quantity: 2 }] })).toThrow(/More than was sold/);
    expect(() => computeCredit({ ...base, alreadyReturned: new Map(), returns: [{ sku: "NOPE", quantity: 1 }] })).toThrow(/not on the invoice/);
    expect(() => computeCredit({ ...base, alreadyReturned: new Map(), returns: [{ sku: "DELIVERY", quantity: 1 }] })).toThrow(/not on the invoice/);
    expect(() => computeCredit({ ...base, alreadyReturned: new Map(), returns: [] })).toThrow(/Nothing to refund/);
    expect(() => computeCredit({ invoiceLines: invoice.lines, alreadyReturned: new Map([["DELIVERY", 1]]), returns: [], refundDelivery: true })).toThrow(/already refunded/);
  });

  it("refunds delivery once, at its own VAT rate, and keeps VAT per rate", () => {
    const credit = computeCredit({ invoiceLines: invoice.lines, alreadyReturned: new Map(), returns: [{ sku: "FLT", quantity: 1 }], refundDelivery: true });
    expect(credit.totalInclVat).toBe(13_500 + 7_000);
    expect(credit.goodsInclVat).toBe(13_500);
    expect(credit.vatSummary.map((b) => b.vatRateBps)).toEqual([700, 1_900]);
  });
});
