"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { Field, inputClass } from "./form";

/** An amount typed as decimals ("45.500"); the form converts it with parseAmount on submit. */
export function MoneyField({ label, currency, error, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; currency: string; error?: string; hint?: ReactNode }) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(a11y) => (
        <div className="relative">
          <input inputMode="decimal" autoComplete="off" className={`${inputClass} pe-14 tabular-nums`} {...a11y} {...props} />
          <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-medium text-slate-400">{currency}</span>
        </div>
      )}
    </Field>
  );
}

/** "19" or "7,5" (%) → basis points (1900, 750); null if not a percentage. */
export function parsePercent(input: string): number | null {
  const normalized = input.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(normalized)) return null;
  const bps = Math.round(Number(normalized) * 100);
  return bps <= 10_000 ? bps : null;
}

export function percentInput(bps: number): string {
  return String(bps / 100);
}
