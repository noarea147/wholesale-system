"use client";

import type { VehicleOptions } from "@commerce/sdk";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/api/client";
import { Button } from "../ui/button";
import { compactInputClass } from "../ui/form";
import { useShop } from "./shop-context";

export interface Vehicle {
  make?: string;
  model?: string;
  engine?: string;
  year?: number;
}

/** Make → model → engine (→ year): lists the items that fit. Only shown when the shop has fitment data. */
export function VehicleFinder({ initial, current }: { initial: VehicleOptions; current: Vehicle }) {
  const t = useTranslations("shop.vehicle");
  const api = useApi();
  const router = useRouter();
  const { slug } = useShop();
  const [choice, setChoice] = useState({ make: current.make ?? "", model: current.model ?? "", engine: current.engine ?? "", year: current.year ? String(current.year) : "" });
  const options = useQuery({
    queryKey: ["vehicles", slug, choice.make, choice.model],
    queryFn: () => api.shop(slug).vehicles({ ...(choice.make ? { make: choice.make } : {}), ...(choice.make && choice.model ? { model: choice.model } : {}) }),
    initialData: choice.make === (current.make ?? "") && choice.model === (current.model ?? "") ? initial : undefined,
    staleTime: 300_000,
  });
  const o = options.data ?? { makes: initial.makes, models: [], engines: [] };
  const year = /^\d{4}$/.test(choice.year) ? choice.year : "";

  return (
    <form
      className="rounded-xl border border-slate-200 bg-white p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams({ make: choice.make, model: choice.model, ...(choice.engine ? { engine: choice.engine } : {}), ...(year ? { year } : {}) });
        router.push(`/shops/${slug}?${params}`);
      }}
    >
      <p className="mb-3 text-sm font-semibold text-slate-900">{t("title")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t("make")} value={choice.make} onChange={(e) => setChoice({ make: e.target.value, model: "", engine: "", year: choice.year })} className={compactInputClass}>
          <option value="">{t("make")}</option>
          {o.makes.map((make) => <option key={make} value={make}>{make}</option>)}
        </select>
        <select aria-label={t("model")} disabled={!choice.make} value={choice.model} onChange={(e) => setChoice({ ...choice, model: e.target.value, engine: "" })} className={compactInputClass}>
          <option value="">{t("model")}</option>
          {o.models.map((model) => <option key={model} value={model}>{model}</option>)}
        </select>
        {o.engines.length > 0 && (
          <select aria-label={t("engine")} value={choice.engine} onChange={(e) => setChoice({ ...choice, engine: e.target.value })} className={compactInputClass}>
            <option value="">{t("anyEngine")}</option>
            {o.engines.map((engine) => <option key={engine} value={engine}>{engine}</option>)}
          </select>
        )}
        <input
          aria-label={t("year")}
          placeholder={t("year")}
          inputMode="numeric"
          maxLength={4}
          value={choice.year}
          onChange={(e) => setChoice({ ...choice, year: e.target.value.replace(/\D/g, "") })}
          className={`${compactInputClass} w-24`}
        />
        <Button type="submit" disabled={!choice.make || !choice.model}>{t("find")}</Button>
      </div>
    </form>
  );
}
