/**
 * Turns a completed order (tax-inclusive prices) into an invoice breakdown.
 * Pure integer arithmetic in minor units; no floats touch money.
 *
 * Rules:
 *  - A promo discount is spread over the goods lines in proportion to their totals
 *    (largest-remainder method, so the shares add up to the discount exactly).
 *  - VAT is extracted per line from its tax-inclusive amount: vat = round(gross × r / (1 + r)).
 *  - Delivery is its own line at the delivery VAT rate.
 *  - The invoice total always equals the order total.
 */

export interface InvoiceInputLine {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: number; // incl. VAT
  lineTotal: number; // incl. VAT, before discount
  vatRateBps: number;
}

export interface InvoiceInput {
  lines: InvoiceInputLine[];
  discount: number;
  deliveryFee: number;
  deliveryVatRateBps: number;
}

export interface InvoiceLine {
  sku: string;
  description: string;
  quantity: number;
  unitPriceInclVat: number;
  discount: number;
  totalInclVat: number;
  vatRateBps: number;
  vat: number;
  totalExclVat: number;
}

export interface InvoiceBreakdown {
  lines: InvoiceLine[];
  vatSummary: { vatRateBps: number; totalExclVat: number; vat: number }[];
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
}

export function vatIncluded(grossAmount: number, rateBps: number): number {
  return Math.round((grossAmount * rateBps) / (10_000 + rateBps));
}

/** Splits `amount` across `weights` proportionally; the parts always sum to `amount`. */
export function allocate(amount: number, weights: number[]): number[] {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (amount === 0 || totalWeight === 0) return weights.map(() => 0);

  const exact = weights.map((weight) => (amount * weight) / totalWeight);
  const parts = exact.map(Math.floor);
  let remainder = amount - parts.reduce((sum, part) => sum + part, 0);
  const byFraction = exact.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction);
  for (const { index } of byFraction) {
    if (remainder === 0) break;
    parts[index]! += 1;
    remainder -= 1;
  }
  return parts;
}

export function computeInvoice(input: InvoiceInput): InvoiceBreakdown {
  const discounts = allocate(input.discount, input.lines.map((line) => line.lineTotal));

  const lines: InvoiceLine[] = input.lines.map((line, index) => {
    const discount = discounts[index]!;
    const totalInclVat = line.lineTotal - discount;
    const vat = vatIncluded(totalInclVat, line.vatRateBps);
    return {
      sku: line.sku,
      description: line.description,
      quantity: line.quantity,
      unitPriceInclVat: line.unitPrice,
      discount,
      totalInclVat,
      vatRateBps: line.vatRateBps,
      vat,
      totalExclVat: totalInclVat - vat,
    };
  });

  if (input.deliveryFee > 0) {
    const vat = vatIncluded(input.deliveryFee, input.deliveryVatRateBps);
    lines.push({
      sku: "DELIVERY",
      description: "Delivery",
      quantity: 1,
      unitPriceInclVat: input.deliveryFee,
      discount: 0,
      totalInclVat: input.deliveryFee,
      vatRateBps: input.deliveryVatRateBps,
      vat,
      totalExclVat: input.deliveryFee - vat,
    });
  }

  const byRate = new Map<number, { vatRateBps: number; totalExclVat: number; vat: number }>();
  for (const line of lines) {
    const bucket = byRate.get(line.vatRateBps) ?? { vatRateBps: line.vatRateBps, totalExclVat: 0, vat: 0 };
    bucket.totalExclVat += line.totalExclVat;
    bucket.vat += line.vat;
    byRate.set(line.vatRateBps, bucket);
  }

  const totalVat = lines.reduce((sum, line) => sum + line.vat, 0);
  const totalInclVat = lines.reduce((sum, line) => sum + line.totalInclVat, 0);
  return {
    lines,
    vatSummary: [...byRate.values()].sort((a, b) => a.vatRateBps - b.vatRateBps),
    totalExclVat: totalInclVat - totalVat,
    totalVat,
    totalInclVat,
  };
}
