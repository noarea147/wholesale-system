"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { useApi } from "@/lib/api/client";
import { PageTitle } from "@/components/ui/page-title";

export default function MyApplicationsPage() {
  const t = useTranslations("account");
  const tt = useTranslations("trade");
  const format = useFormatter();
  const api = useApi();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["my-trade-applications"], queryFn: () => api.me.tradeApplications.list() });

  return (
    <div>
      <PageTitle title={t("applicationsTab")} />
      <PageHeader title={t("applicationsTab")} description={t("applicationsHint")} />
      {list.isLoading ? (
        <Loading />
      ) : (list.data ?? []).length === 0 ? (
        <EmptyState title={t("noApplications")} />
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {list.data!.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span className="text-sm">
                <Link href={`/shops/${a.shop.slug}`} className="font-medium hover:underline">{a.shop.name}</Link> · {a.companyName}
                <span className="block text-slate-500">{format.dateTime(new Date(a.createdAt), { dateStyle: "medium" })}</span>
                {a.decisionNote && <span className="block text-slate-600">{a.decisionNote}</span>}
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={a.status === "APPROVED" ? "success" : a.status === "PENDING" ? "warning" : "neutral"}>{tt(`status.${a.status}`)}</Badge>
                {a.status === "PENDING" && (
                  <Button size="sm" variant="ghost" onClick={async () => { await api.me.tradeApplications.withdraw(a.id); await queryClient.invalidateQueries({ queryKey: ["my-trade-applications"] }); }}>
                    {tt("withdraw")}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
