import type { Locale } from "./locale.js";
import { z } from "zod";

/**
 * Money is always an integer number of minor units (cents, millimes…) plus a currency.
 * Floats never touch prices.
 */
export interface Money {
  amount: number;
  currency: string;
}

// Postgres INTEGER limit; unit prices above this make no sense.
const MAX_UNIT_AMOUNT = 2_147_483_647;

export const amountSchema = z
  .number({ message: "Amount must be an integer in minor units (e.g. 45000 = 45.000 TND)" })
  .int("Amount must be an integer in minor units (e.g. 45000 = 45.000 TND)")
  .min(0)
  .max(MAX_UNIT_AMOUNT);

export function money(amount: number, currency: string): Money {
  return { amount, currency };
}

/** Decimal places of a currency: TND → 3, EUR → 2, JPY → 0. */
export function minorUnitDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** An amount as people read it in their language: "45,000 TND" (fr), "TND 45.000" (en). For emails and notifications. */
export function formatMoneyIn(locale: Locale, amount: number, currency: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency, numberingSystem: "latn" }).format(amount / 10 ** minorUnitDigits(currency));
}

/** Human-readable amount for emails, e.g. formatMoney(45000, "TND") → "45.000 TND". */
export function formatMoney(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  return `${(amount / 10 ** digits).toFixed(digits)} ${currency}`;
}

/** "45000" (TND) → "45.000". For exports people edit in spreadsheets. */
export function formatDecimal(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  if (digits === 0) return String(amount);
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return `${sign}${Math.floor(abs / 10 ** digits)}.${String(abs % 10 ** digits).padStart(digits, "0")}`;
}

/**
 * "45.5" (TND) → 45500. Parsed as text, never through floating point. Accepts a dot or comma
 * as decimal separator; rejects more decimals than the currency has, signs and thousands separators.
 * Returns null when the text is not a valid amount.
 */
export function parseDecimal(text: string, currency: string): number | null {
  const digits = minorUnitDigits(currency);
  const match = /^(\d{1,10})(?:[.,](\d+))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  if (fraction.length > digits) return null;
  const amount = Number(match[1]) * 10 ** digits + Number(fraction.padEnd(digits, "0") || "0");
  return Number.isSafeInteger(amount) ? amount : null;
}
