"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { inputClass, compactInputClass } from "../ui/form";
import { useBusiness } from "./business-context";

/** The location a stock page works on, kept in the URL (?location=…), defaulting to the first. */
export function useCurrentLocation() {
  const { business, manage } = useBusiness();
  const locations = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list() });
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("location");
  const current = locations.data?.find((l) => l.id === requested) ?? locations.data?.[0] ?? null;
  const select = (id: string) => {
    const search = new URLSearchParams(params);
    search.set("location", id);
    router.replace(`?${search}`);
  };
  return { locations: locations.data ?? [], loading: locations.isLoading, current, select };
}

export function LocationSelect({ value }: { value: ReturnType<typeof useCurrentLocation> }) {
  const t = useTranslations("stock");
  if (value.locations.length === 0) return null;
  return (
    <select aria-label={t("location")} value={value.current?.id ?? ""} onChange={(e) => value.select(e.target.value)} className={compactInputClass}>
      {value.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
    </select>
  );
}
