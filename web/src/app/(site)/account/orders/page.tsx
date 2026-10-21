"use client";

import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { OrderStatusBadge } from "@/components/orders/order-status";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { useApi } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";
import { usePaged } from "@/lib/use-paged";
import { PageTitle } from "@/components/ui/page-title";

export default function MyOrdersPage() {
  const t = useTranslations("account");
  const to = useTranslations("order");
  const format = useFormatter();
  const describe = useErrorMessage();
  const api = useApi();
  const orders = usePaged(["my-orders"], (cursor) => api.me.orders.list({ cursor, limit: 20 }));

  return (
    <div>
      <PageTitle title={t("ordersTab")} />
      <PageHeader title={t("ordersTab")} />
      {orders.error ? (
        <Alert tone="error">{describe(orders.error)}</Alert>
      ) : orders.isLoading ? (
        <Loading />
      ) : orders.items.length === 0 ? (
        <EmptyState title={t("noOrders")} />
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {orders.items.map((order) => (
            <li key={order.id}>
              <Link href={`/account/orders/${order.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-slate-50">
                <span>
                  <span className="font-medium">{to("number", { number: order.number })}</span> · {order.shop.name}
                  <span className="block text-sm text-slate-500">{format.dateTime(new Date(order.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
                </span>
                <span className="flex items-center gap-3">
                  <Price money={order.total} className="font-medium" />
                  <OrderStatusBadge status={order.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={orders} />
    </div>
  );
}
