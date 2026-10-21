"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { ButtonLink } from "@/components/ui/button";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";

function Locations() {
  const t = useTranslations("locations");
  const { business, manage, base, can } = useBusiness();
  const welcome = useSearchParams().get("welcome") === "1";
  const list = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list() });
  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} actions={can("MANAGER") && <ButtonLink href={`${base}/locations/new`}>{t("new")}</ButtonLink>} />
      {welcome && <div className="mb-6"><Alert tone="success" title={t("welcomeTitle")}>{t("welcome")}</Alert></div>}
      {list.isLoading ? (
        <Loading />
      ) : (list.data ?? []).length === 0 ? (
        <EmptyState title={t("empty")} action={can("MANAGER") && <ButtonLink href={`${base}/locations/new`}>{t("new")}</ButtonLink>}>{t("emptyHint")}</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {list.data!.map((l) => (
            <li key={l.id}>
              <Link href={`${base}/locations/${l.id}`} className="block rounded-xl border border-slate-200 bg-white p-5 hover:shadow-md">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {l.name} <span className="text-xs font-normal text-slate-400">{l.code}</span>
                </p>
                <p className="mt-1 text-sm text-slate-500">{l.address.line}, {l.address.city}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge tone={l.type === "WAREHOUSE" ? "neutral" : "brand"}>{t(`types.${l.type}`)}</Badge>
                  {l.sellsOnline && <Badge tone="success">{t("sellsOnline")}</Badge>}
                  {l.status === "INACTIVE" && <Badge tone="danger">{t("inactive")}</Badge>}
                  {!l.coordinates && l.type === "POINT_OF_SALE" && <Badge tone="warning">{t("noPin")}</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function LocationsPage() {
  return (
    <Suspense>
      <Locations />
    </Suspense>
  );
}
