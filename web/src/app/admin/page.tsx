"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { OrderStatusBadge } from "@/components/orders/order-status";
import { Alert, Loading } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";

/** The platform at a glance, and what needs an admin now. */
export default function AdminOverviewPage() {
  const t = useTranslations("admin");
  const describe = useErrorMessage();
  const api = useApi();
  const stats = useQuery({ queryKey: ["admin-stats"], queryFn: () => api.admin.stats(), refetchInterval: 60_000 });
  if (stats.error) return <Alert tone="error">{describe(stats.error)}</Alert>;
  if (!stats.data) return <Loading />;
  const s = stats.data;
  const attention = [
    s.now.escalatedOrders > 0 && { href: "/admin/orders?escalated=1", text: t("attention.escalated", { count: s.now.escalatedOrders }) },
    s.now.waitingEmails > 0 && { href: "/admin/emails?status=PENDING", text: t("attention.waitingEmails", { count: s.now.waitingEmails }) },
    s.last7Days.failedEmails > 0 && { href: "/admin/emails?status=FAILED", text: t("attention.failedEmails", { count: s.last7Days.failedEmails }) },
    s.suspendedBusinesses > 0 && { href: "/admin/businesses?status=SUSPENDED", text: t("attention.suspended", { count: s.suspendedBusinesses }) },
  ].filter(Boolean) as { href: string; text: string }[];

  return (
    <div className="space-y-6">
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} />
      {attention.length > 0 ? (
        <Alert tone="warning" title={t("attention.title")}>
          <ul className="mt-1 space-y-1">
            {attention.map((a) => <li key={a.href}><Link href={a.href} className="underline">{a.text}</Link></li>)}
          </ul>
        </Alert>
      ) : (
        <Alert tone="success">{t("attention.none")}</Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Figure label={t("activeUsers")} value={s.activeUsers} hint={t("newThisWeek", { count: s.last7Days.newUsers })} href="/admin/users" />
        <Figure label={t("activeBusinesses")} value={s.activeBusinesses} hint={t("newThisWeek", { count: s.last7Days.newBusinesses })} href="/admin/businesses" />
        <Figure label={t("escalatedNow")} value={s.now.escalatedOrders} href="/admin/orders?escalated=1" />
        <Figure label={t("waitingEmails")} value={s.now.waitingEmails} href="/admin/emails?status=PENDING" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("revenue30")}>
          {s.last30Days.completedRevenue.length === 0 ? (
            <p className="text-sm text-slate-500">—</p>
          ) : (
            s.last30Days.completedRevenue.map((r) => (
              <p key={r.currency} className="font-semibold">
                <Price money={{ amount: r.amount, currency: r.currency }} /> <span className="text-sm font-normal text-slate-500">· {t("orders", { count: r.orders })}</span>
              </p>
            ))
          )}
        </Card>
        <Card title={t("ordersByStatus30")}>
          <ul className="space-y-2 text-sm">
            {Object.entries(s.last30Days.ordersByStatus).map(([status, count]) => (
              <li key={status} className="flex items-center justify-between">
                <Link href={`/admin/orders?status=${status}`}><OrderStatusBadge status={status as Parameters<typeof OrderStatusBadge>[0]["status"]} /></Link>
                <span className="tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Figure({ label, value, hint, href }: { label: string; value: number; hint?: string; href: string }): ReactNode {
  return (
    <Link href={href} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-300">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Link>
  );
}
