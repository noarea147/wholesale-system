import type { Money } from "@commerce/sdk";

/** Decimal places of a currency: TND 3 (millimes), EUR 2, JPY 0. */
export function currencyDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function formatMoney(money: Money, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: money.currency }).format(
    money.amount / 10 ** currencyDigits(money.currency),
  );
}

/** What a person typed ("45", "45.5", "45,500") → minor units, or null if it is not an amount. Exact: no floats. */
export function parseAmount(input: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  const normalized = input.trim().replace(/\s/g, "").replace(",", ".");
  if (!new RegExp(`^\\d{1,12}(\\.\\d{0,${digits}})?$`).test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || "0");
}

/** Minor units → the text an input field shows ("45.000"). */
export function amountInput(amount: number, currency: string): string {
  const digits = currencyDigits(currency);
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  const whole = Math.floor(abs / 10 ** digits);
  const fraction = String(abs % 10 ** digits).padStart(digits, "0");
  return digits === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}

/** Basis points → "12.5 %" style text. */
export function formatPercent(bps: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(bps / 10_000);
}
