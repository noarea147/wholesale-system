"use client";

import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { OrderStatusBadge } from "@/components/orders/order-status";
import { Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { Checkbox, compactInputClass, inputClass } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { usePaged } from "@/lib/use-paged";

const STATUSES = ["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"] as const;

function Orders() {
  const t = useTranslations("admin");
  const ts = useTranslations("orderStatus");
  const tc = useTranslations("common");
  const format = useFormatter();
  const api = useApi();
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const businessId = params.get("businessId") ?? "";
  const escalated = params.get("escalated") === "1";
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/admin/orders?${next}`);
  };
  const list = usePaged(["admin-orders", q, status, businessId, escalated], (cursor) =>
    api.admin.orders.list({
      cursor,
      limit: 50,
      ...(q.trim() ? { q: q.trim() } : {}),
      ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}),
      ...(/^[0-9a-f-]{36}$/i.test(businessId) ? { businessId } : {}),
      ...(escalated ? { escalated: true } : {}),
    }),
  );
  return (
    <div>
      <PageTitle title={t("nav.orders")} />
      <PageHeader
        title={t("nav.orders")}
        description={t("ordersHint")}
        actions={
          <select aria-label={tc("status")} value={status} onChange={(e) => setFilter("status", e.target.value)} className={compactInputClass}>
            <option value="">{tc("all")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{ts(s)}</option>)}
          </select>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <input type="search" defaultValue={q} placeholder={t("searchOrders")} aria-label={t("searchOrders")} onChange={(e) => setFilter("q", e.target.value)} className={`${inputClass} max-w-md`} />
        <Checkbox label={t("escalatedOnly")} checked={escalated} onChange={(e) => setFilter("escalated", e.target.checked ? "1" : "")} />
        {businessId && <button type="button" className="text-sm text-brand-600 hover:underline" onClick={() => setFilter("businessId", "")}>{t("allBusinessesFilter")}</button>}
      </div>
      {list.isLoading ? <Loading /> : list.items.length === 0 ? <EmptyState title={t("noResults")} /> : (
        <Table head={[t("order"), t("business"), t("customer"), tc("total"), tc("status"), tc("date")]}>
          {list.items.map((o) => (
            <tr key={o.id}>
              <Td><Link href={`/admin/orders/${o.id}`} className="font-medium text-brand-700 hover:underline">#{o.number}</Link></Td>
              <Td><Link href={`/admin/businesses/${o.business.id}`} className="hover:underline">{o.business.name}</Link></Td>
              <Td>{o.customer}</Td>
              <Td><Price money={o.total} /></Td>
              <Td><span className="flex flex-wrap gap-1"><OrderStatusBadge status={o.status} />{o.escalated && <Badge tone="danger">{t("escalatedBadge")}</Badge>}</span></Td>
              <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(o.createdAt), { dateStyle: "short", timeStyle: "short" })}</Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={list} />
    </div>
  );
}

export default function AdminOrdersPage() {
  return <Suspense><Orders /></Suspense>;
}
