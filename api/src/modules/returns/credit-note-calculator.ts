import { BusinessRuleError } from "../../lib/errors.js";
import { vatIncluded, type InvoiceLine } from "../invoices/invoice-calculator.js";

/**
 * What a return gives back, from the invoice it offsets. Pure integer arithmetic.
 *
 * Each returned line is credited from what the customer actually paid for that invoice line
 * (its total after its share of the discount), cumulatively: after k of n units have come back,
 * floor(total × k / n) has been credited. Partial returns therefore never drift: returning
 * everything, in any number of steps, credits exactly the invoiced amount. Delivery can be
 * refunded once. VAT is extracted per line like on the invoice.
 */

export const DELIVERY_SKU = "DELIVERY";

export interface CreditLine {
  sku: string;
  description: string;
  quantity: number;
  unitPriceInclVat: number;
  totalInclVat: number;
  vatRateBps: number;
  vat: number;
  totalExclVat: number;
}

export interface CreditBreakdown {
  lines: CreditLine[];
  vatSummary: { vatRateBps: number; totalExclVat: number; vat: number }[];
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
  /** Goods only (no delivery): the basis for taking back referral commission. */
  goodsInclVat: number;
}

export function computeCredit(input: {
  invoiceLines: InvoiceLine[];
  /** Units of each SKU returned by earlier credit notes (DELIVERY: 1 if already refunded). */
  alreadyReturned: Map<string, number>;
  returns: { sku: string; quantity: number }[];
  refundDelivery: boolean;
}): CreditBreakdown {
  const lines: CreditLine[] = [];
  for (const { sku, quantity } of input.returns) {
    if (quantity <= 0) continue;
    const invoiced = input.invoiceLines.find((line) => line.sku === sku && sku !== DELIVERY_SKU);
    if (!invoiced) throw new BusinessRuleError("This item is not on the invoice", "LINE_NOT_IN_ORDER", { sku });
    const before = input.alreadyReturned.get(sku) ?? 0;
    if (before + quantity > invoiced.quantity) {
      throw new BusinessRuleError("More than was sold would be returned", "RETURN_EXCEEDS_SOLD", {
        sku,
        sold: invoiced.quantity,
        alreadyReturned: before,
      });
    }
    const credited = (units: number) => Math.floor((invoiced.totalInclVat * units) / invoiced.quantity);
    const total = credited(before + quantity) - credited(before);
    lines.push(creditLine(invoiced, quantity, total));
  }

  if (input.refundDelivery) {
    const delivery = input.invoiceLines.find((line) => line.sku === DELIVERY_SKU);
    if (!delivery) throw new BusinessRuleError("This order had no delivery charge", "NO_DELIVERY_CHARGE");
    if ((input.alreadyReturned.get(DELIVERY_SKU) ?? 0) > 0) {
      throw new BusinessRuleError("The delivery charge was already refunded", "DELIVERY_ALREADY_REFUNDED");
    }
    lines.push(creditLine(delivery, 1, delivery.totalInclVat));
  }

  const nonZero = lines.filter((line) => line.totalInclVat > 0);
  if (nonZero.length === 0) throw new BusinessRuleError("Nothing to refund", "NOTHING_TO_RETURN");

  const byRate = new Map<number, { vatRateBps: number; totalExclVat: number; vat: number }>();
  for (const line of nonZero) {
    const bucket = byRate.get(line.vatRateBps) ?? { vatRateBps: line.vatRateBps, totalExclVat: 0, vat: 0 };
    bucket.totalExclVat += line.totalExclVat;
    bucket.vat += line.vat;
    byRate.set(line.vatRateBps, bucket);
  }
  const sum = (pick: (line: CreditLine) => number) => nonZero.reduce((total, line) => total + pick(line), 0);
  return {
    lines: nonZero,
    vatSummary: [...byRate.values()].sort((a, b) => a.vatRateBps - b.vatRateBps),
    totalExclVat: sum((line) => line.totalExclVat),
    totalVat: sum((line) => line.vat),
    totalInclVat: sum((line) => line.totalInclVat),
    goodsInclVat: nonZero.filter((line) => line.sku !== DELIVERY_SKU).reduce((total, line) => total + line.totalInclVat, 0),
  };
}

function creditLine(invoiced: InvoiceLine, quantity: number, totalInclVat: number): CreditLine {
  const vat = vatIncluded(totalInclVat, invoiced.vatRateBps);
  return {
    sku: invoiced.sku,
    description: invoiced.description,
    quantity,
    unitPriceInclVat: invoiced.unitPriceInclVat,
    totalInclVat,
    vatRateBps: invoiced.vatRateBps,
    vat,
    totalExclVat: totalInclVat - vat,
  };
}
