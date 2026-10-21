"use client";

import type { SalesReport } from "@commerce/sdk";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { compactInputClass } from "@/components/ui/form";
import { Card, PageHeader, Table, Td } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";

/** Sales from invoices, refunds from credit notes: the figures match the accounting documents. */
export default function ReportsPage() {
  const t = useTranslations("reports");
  const ts = useTranslations("orderStatus");
  const describe = useErrorMessage();
  const { business, manage } = useBusiness();
  const [period, setPeriod] = useState<{ from?: string; to?: string }>({});
  const [locationId, setLocationId] = useState("");
  const locations = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list() });
  const report = useQuery({
    queryKey: ["report", business.id, period, locationId],
    queryFn: () => manage.reports.sales({ ...period, ...(locationId ? { locationId } : {}) }),
  });

  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader
        title={t("title")}
        description={report.data ? t("period", { from: report.data.period.from, to: report.data.period.to, timezone: report.data.period.timezone }) : t("subtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" aria-label={t("from")} value={period.from ?? report.data?.period.from ?? ""} onChange={(e) => setPeriod({ ...period, from: e.target.value || undefined })} className={compactInputClass} />
            <span aria-hidden>–</span>
            <input type="date" aria-label={t("to")} value={period.to ?? report.data?.period.to ?? ""} onChange={(e) => setPeriod({ ...period, to: e.target.value || undefined })} className={compactInputClass} />
            <select aria-label={t("location")} value={locationId} onChange={(e) => setLocationId(e.target.value)} className={compactInputClass}>
              <option value="">{t("allLocations")}</option>
              {(locations.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        }
      />
      {report.error ? <Alert tone="error">{describe(report.error)}</Alert> : !report.data ? <Loading /> : <Figures report={report.data} statusLabel={(s) => (s in STATUSES ? ts(s as keyof typeof STATUSES) : s)} />}
    </div>
  );
}

const STATUSES = { PENDING: 1, CONFIRMED: 1, READY_FOR_PICKUP: 1, OUT_FOR_DELIVERY: 1, COMPLETED: 1, CANCELLED: 1 };

function Figures({ report, statusLabel }: { report: SalesReport; statusLabel: (status: string) => string }) {
  const t = useTranslations("reports");
  const format = useFormatter();
  const { totals } = report;
  if (totals.orders === 0 && totals.refundCount === 0) return <EmptyState title={t("empty")}>{t("emptyHint")}</EmptyState>;
  const peak = Math.max(1, ...report.byDay.map((d) => d.sales.amount));
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("sales")} value={<Price money={totals.sales} />} hint={t("orders", { count: totals.orders })} />
        <Stat label={t("refunds")} value={<>−<Price money={totals.refunds} /></>} hint={t("creditNotes", { count: totals.refundCount })} />
        <Stat label={t("net")} value={<Price money={totals.net} />} hint={t("discounts")} extra={<Price money={totals.discounts} />} />
        <Stat label={t("averageOrder")} value={<Price money={totals.averageOrder} />} />
      </div>

      <Card title={t("byDay")}>
        <div className="flex h-40 items-end gap-px" role="img" aria-label={t("byDay")}>
          {report.byDay.map((day) => (
            <div
              key={day.day}
              title={`${format.dateTime(new Date(`${day.day}T12:00:00`), { dateStyle: "medium" })}: ${t("orders", { count: day.orders })}`}
              className="min-w-0 flex-1 rounded-t bg-brand-500/80 hover:bg-brand-600"
              style={{ height: `${Math.max(day.sales.amount > 0 ? 3 : 0, (day.sales.amount / peak) * 100)}%` }}
            />
          ))}
        </div>
        <div className="mt-2 flex justify-between text-xs text-slate-500">
          <span>{report.byDay[0]?.day}</span>
          <span>{report.byDay.at(-1)?.day}</span>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={t("topProducts")}>
          <Table head={[t("product"), t("quantity"), t("sales")]}>
            {report.topProducts.map((p) => (
              <tr key={p.sku}>
                <Td>{p.description}<span className="block text-xs text-slate-400">{p.sku}</span></Td>
                <Td className="tabular-nums">{p.quantity}</Td>
                <Td><Price money={p.sales} /></Td>
              </tr>
            ))}
          </Table>
        </Card>
        <div className="space-y-6">
          <Card title={t("byLocation")}>
            <Table head={[t("location"), t("ordersColumn"), t("sales")]}>
              {report.byLocation.map((l) => (
                <tr key={l.locationId}>
                  <Td>{l.name}</Td>
                  <Td className="tabular-nums">{l.orders}</Td>
                  <Td><Price money={l.sales} /></Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title={t("outcomes")}>
            <ul className="space-y-1 text-sm">
              {Object.entries(report.outcomes).map(([status, count]) => (
                <li key={status} className="flex justify-between"><span>{statusLabel(status)}</span><span className="tabular-nums">{count}</span></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, hint, extra }: { label: string; value: React.ReactNode; hint?: string; extra?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint} {extra}</p>}
    </div>
  );
}
