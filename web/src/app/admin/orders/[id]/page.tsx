"use client";

import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import { OrderStatusBadge } from "@/components/orders/order-status";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { Card, DescriptionList, PageHeader } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";

/** Read-only: an admin follows an order; its business is the one that changes it. */
export default function AdminOrderPage() {
  const t = useTranslations("admin");
  const td = useTranslations("desk");
  const ts = useTranslations("orderStatus");
  const tc = useTranslations("common");
  const format = useFormatter();
  const describe = useErrorMessage();
  const api = useApi();
  const { id } = useParams<{ id: string }>();
  const order = useQuery({ queryKey: ["admin-order", id], queryFn: () => api.admin.orders.get(id) });
  if (order.error) return <Alert tone="error">{describe(order.error)}</Alert>;
  if (!order.data) return <Loading />;
  const o = order.data;
  return (
    <div className="space-y-6">
      <PageTitle title={`#${o.number} · ${o.business.name}`} />
      <Link href="/admin/orders" className="text-sm text-slate-500 hover:text-slate-800">{t("nav.orders")}</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">#{o.number} <OrderStatusBadge status={o.status} />{o.dispatch.escalated && <Badge tone="danger">{t("escalatedBadge")}</Badge>}</span>}
        description={<>{format.dateTime(new Date(o.createdAt), { dateStyle: "medium", timeStyle: "short" })} · <Link href={`/admin/businesses/${o.business.id}`} className="text-brand-600 hover:underline">{o.business.name}</Link> · {o.fulfilment.location.name}</>}
      />
      <Alert tone="info">
        {t("readOnlyOrder")}{" "}
        <Link href={`/dashboard/${o.business.id}/orders/${o.id}`} className="font-medium underline">{t("manageOrder")}</Link>
      </Alert>
      {o.status === "CANCELLED" && <Alert tone="error" title={ts("CANCELLED")}>{o.cancelReason}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card title={td("items", { count: o.lines.reduce((n, l) => n + l.quantity, 0) })}>
          <ul className="divide-y divide-slate-100 text-sm">
            {o.lines.map((line) => (
              <li key={line.variantId} className="flex justify-between gap-3 py-2">
                <span>{line.quantity} × {line.productName} <span className="text-slate-500">({line.variantName}) · {line.sku}</span></span>
                <Price money={line.lineTotal} />
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
            {o.discount.amount > 0 && <div className="flex justify-between"><dt>{td("discount")}</dt><dd>−<Price money={o.discount} /></dd></div>}
            <div className="flex justify-between"><dt>{td("deliveryFee")}</dt><dd><Price money={o.deliveryFee} /></dd></div>
            <div className="flex justify-between font-semibold"><dt>{tc("total")}</dt><dd><Price money={o.total} /></dd></div>
          </dl>
        </Card>
        <div className="space-y-6">
          <Card title={td("customer")}>
            <DescriptionList
              items={[
                [tc("name"), o.contact.name],
                [tc("phone"), o.contact.phone],
                [tc("email"), o.contact.email ?? "—"],
                [td("payment"), `${o.payment.method === "CASH_ON_DELIVERY" ? td("cod") : td("payAtPickup")} · ${o.payment.status === "PAID" ? td("paid") : td("unpaid")}`],
                ...(o.fulfilment.deliveryAddress ? ([[td("address"), `${o.fulfilment.deliveryAddress.address}, ${o.fulfilment.deliveryAddress.city}`]] as [string, string][]) : []),
              ]}
            />
          </Card>
          <Card title={td("history")}>
            <ol className="space-y-2 text-sm">
              {o.history.map((event, i) => (
                <li key={i}>
                  <p className="font-medium">{ts(event.to)} <span className="font-normal text-slate-500">· {td(`actor.${event.actor}`)}</span></p>
                  <p className="text-xs text-slate-500">{format.dateTime(new Date(event.at), { dateStyle: "short", timeStyle: "short" })}</p>
                  {event.note && <p className="text-slate-600">{event.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
