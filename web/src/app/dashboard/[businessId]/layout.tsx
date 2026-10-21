"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { BusinessProvider } from "@/components/dashboard/business-context";
import { LiveOrders } from "@/components/dashboard/live-orders";
import { DashboardNav } from "@/components/dashboard/nav";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { useApi } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";

export default function BusinessLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("dashboard");
  const tr = useTranslations("roles");
  const api = useApi();
  const describe = useErrorMessage();
  const { businessId } = useParams<{ businessId: string }>();
  const business = useQuery({ queryKey: ["business", businessId], queryFn: () => api.business(businessId).get() });

  if (business.error) return <main className="mx-auto max-w-6xl px-4 py-8"><Alert tone="error">{describe(business.error)}</Alert></main>;
  if (!business.data) return <Loading />;
  const b = business.data;
  return (
    <BusinessProvider business={b}>
      <LiveOrders businessId={b.id} />
      {b.supportAccess && (
        <div role="status" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          {t("supportBanner")}{" "}
          <Link href={`/admin/businesses/${b.id}`} className="font-medium underline">{t("supportBack")}</Link>
        </div>
      )}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link href={b.supportAccess ? "/admin/businesses" : "/dashboard"} className="text-sm text-slate-500 hover:text-slate-800">{t("allBusinesses")}</Link>
            <span className="text-slate-300">/</span>
            <span className="font-semibold">{b.name}</span>
            {b.myRole && <Badge>{tr(b.myRole)}</Badge>}
            {b.status === "SUSPENDED" && <Badge tone="danger">{t("suspended")}</Badge>}
          </div>
          <Link href={`/shops/${b.slug}`} target="_blank" className="text-sm font-medium text-brand-600 hover:underline">
            {t("viewShop")} ↗
          </Link>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row">
        <DashboardNav />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </BusinessProvider>
  );
}
