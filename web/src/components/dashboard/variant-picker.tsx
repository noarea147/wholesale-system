"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { inputClass } from "../ui/form";
import { useBusiness } from "./business-context";

export interface PickedVariant {
  variantId: string;
  label: string;
  sku: string;
}

/** Search the catalogue and pick a product option (for receipts, transfers, price lists). */
export function VariantPicker({ onPick, exclude = [] }: { onPick: (variant: PickedVariant) => void; exclude?: string[] }) {
  const t = useTranslations("stock");
  const { business, manage } = useBusiness();
  const [q, setQ] = useState("");
  const results = useQuery({
    queryKey: ["variant-search", business.id, q],
    queryFn: () => manage.products.list({ q: q.trim(), limit: 10 }),
    enabled: q.trim().length >= 2,
  });
  const options = (results.data?.items ?? []).flatMap((p) =>
    p.variants.filter((v) => !exclude.includes(v.id)).map((v) => ({ variantId: v.id, label: `${p.name} — ${v.name}`, sku: v.sku })),
  );
  return (
    <div className="relative">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("findProduct")} aria-label={t("findProduct")} className={inputClass} />
      {q.trim().length >= 2 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {results.isLoading ? (
            <li className="px-3 py-2 text-sm text-slate-500">…</li>
          ) : options.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">{t("noMatch")}</li>
          ) : (
            options.map((o) => (
              <li key={o.variantId}>
                <button
                  type="button"
                  className="block w-full px-3 py-2 text-start text-sm hover:bg-slate-50"
                  onClick={() => {
                    onPick(o);
                    setQ("");
                  }}
                >
                  {o.label} <span className="text-slate-400">· {o.sku}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** Lines being prepared (receipt, transfer): picked options with a quantity each. */
export function useLines() {
  const [lines, setLines] = useState<(PickedVariant & { quantity: string })[]>([]);
  return {
    lines,
    add: (v: PickedVariant) => setLines((all) => (all.some((l) => l.variantId === v.variantId) ? all : [...all, { ...v, quantity: "1" }])),
    set: (variantId: string, quantity: string) => setLines((all) => all.map((l) => (l.variantId === variantId ? { ...l, quantity } : l))),
    remove: (variantId: string) => setLines((all) => all.filter((l) => l.variantId !== variantId)),
    clear: () => setLines([]),
    valid: () => lines.length > 0 && lines.every((l) => /^\d+$/.test(l.quantity) && Number(l.quantity) > 0),
    payload: () => lines.map((l) => ({ variantId: l.variantId, quantity: Number(l.quantity) })),
  };
}

export function LinesEditor({ lines }: { lines: ReturnType<typeof useLines> }) {
  const t = useTranslations("stock");
  return (
    <div className="space-y-3">
      <VariantPicker onPick={lines.add} exclude={lines.lines.map((l) => l.variantId)} />
      {lines.lines.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {lines.lines.map((l) => (
            <li key={l.variantId} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{l.label}</span>
              <input type="number" min={1} inputMode="numeric" aria-label={t("quantity")} value={l.quantity} onChange={(e) => lines.set(l.variantId, e.target.value)} className={`${inputClass} w-24`} />
              <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => lines.remove(l.variantId)} aria-label={t("removeLine")}>✕</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
