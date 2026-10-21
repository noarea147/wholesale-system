"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { ConfirmDeadline } from "@/components/dashboard/deadline";
import { OrderStatusBadge, type OrderStatus } from "@/components/orders/order-status";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { inputClass, compactInputClass } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { RelativeTime } from "@/components/ui/relative-time";
import { useErrorMessage } from "@/lib/errors";
import { usePaged } from "@/lib/use-paged";
import { Arrow } from "@/components/ui/arrow";

const TABS: (OrderStatus | "ALL")[] = ["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED", "ALL"];

function OrderDesk() {
  const t = useTranslations("desk");
  const ts = useTranslations("orderStatus");
  const describe = useErrorMessage();
  const router = useRouter();
  const params = useSearchParams();
  const { business, manage, base } = useBusiness();
  const status = (params.get("status") ?? "PENDING") as OrderStatus | "ALL";
  const locationId = params.get("location") ?? "";
  const locations = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list() });
  const orders = usePaged(
    ["orders", business.id, status, locationId],
    (cursor) => manage.orders.list({ cursor, limit: 30, ...(status === "ALL" ? {} : { status }), ...(locationId ? { locationId } : {}) }),
    { refetchInterval: 30_000 },
  );
  const go = (next: { status?: string; location?: string }) => {
    const search = new URLSearchParams({ status, ...(locationId ? { location: locationId } : {}), ...next });
    if (!search.get("location")) search.delete("location");
    router.replace(`${base}/orders?${search}`);
  };

  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader
        title={t("title")}
        actions={
          (locations.data?.length ?? 0) > 1 && (
            <select aria-label={t("location")} value={locationId} onChange={(e) => go({ location: e.target.value })} className={compactInputClass}>
              <option value="">{t("allLocations")}</option>
              {locations.data!.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )
        }
      />
      <nav className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4" aria-label={t("filter")}>
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={tab === status}
            onClick={() => go({ status: tab })}
            className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm whitespace-nowrap aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white"
          >
            {tab === "ALL" ? t("all") : ts(tab)}
          </button>
        ))}
      </nav>
      {orders.error ? (
        <Alert tone="error">{describe(orders.error)}</Alert>
      ) : orders.isLoading ? (
        <Loading />
      ) : orders.items.length === 0 ? (
        <EmptyState title={status === "PENDING" ? t("noPending") : t("noOrders")} />
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {orders.items.map((order) => (
            <li key={order.id}>
              <Link href={`${base}/orders/${order.id}`} className={`grid gap-2 p-4 hover:bg-slate-50 sm:grid-cols-[1fr_auto] ${order.dispatch.escalated ? "bg-red-50" : ""}`}>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">#{order.number}</span>
                    <span className="truncate">{order.contact.name}</span>
                    <Badge tone={order.fulfilment.type === "DELIVERY" ? "brand" : "neutral"}>{order.fulfilment.type === "DELIVERY" ? t("delivery") : t("pickup")}</Badge>
                    {order.pricing === "WHOLESALE" && <Badge tone="brand">{t("trade")}</Badge>}
                    {order.dispatch.escalated && <Badge tone="danger">{t("escalated")}</Badge>}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    <RelativeTime date={order.createdAt} /> · {order.fulfilment.location.name}
                    {order.fulfilment.deliveryAddress?.city ? <> <Arrow /> {order.fulfilment.deliveryAddress.city}</> : ""} · {t("items", { count: order.lines.reduce((n, l) => n + l.quantity, 0) })}
                  </p>
                  {order.status === "PENDING" && (
                    <p className="mt-1 text-sm">
                      <ConfirmDeadline confirmBy={order.dispatch.confirmBy} />
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                  <Price money={order.total} className="font-semibold" />
                  <OrderStatusBadge status={order.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={orders} />
    </div>
  );
}

export default function OrderDeskPage() {
  return (
    <Suspense>
      <OrderDesk />
    </Suspense>
  );
}
