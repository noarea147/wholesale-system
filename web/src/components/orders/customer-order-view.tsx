"use client";

import type { CustomerOrder } from "@commerce/sdk";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "../ui/button";
import { Alert } from "../ui/feedback";
import { TextArea } from "../ui/form";
import { Card, DescriptionList } from "../ui/layout";
import { Price } from "../ui/money";
import { Dialog } from "../ui/dialog";
import { PageTitle } from "../ui/page-title";
import { OrderStatusBadge } from "./order-status";
import { Arrow } from "@/components/ui/arrow";

const FLOW: Record<"DELIVERY" | "PICKUP", CustomerOrder["status"][]> = {
  DELIVERY: ["PENDING", "CONFIRMED", "OUT_FOR_DELIVERY", "COMPLETED"],
  PICKUP: ["PENDING", "CONFIRMED", "READY_FOR_PICKUP", "COMPLETED"],
};

/** An order as its customer sees it (guest link or account). */
export function CustomerOrderView({
  order,
  onCancel,
  invoice,
  creditNote,
  placed,
}: {
  order: CustomerOrder;
  onCancel: (reason?: string) => Promise<{ ok: boolean }>;
  invoice: React.ReactNode;
  /** A download control for one credit note (a link with the order token, or a button). */
  creditNote: (note: CustomerOrder["creditNotes"][number]) => React.ReactNode;
  placed?: boolean;
}) {
  const t = useTranslations("order");
  const ts = useTranslations("orderStatus");
  const tc = useTranslations("common");
  const format = useFormatter();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const reached = new Map(order.history.map((h) => [h.status, h.at]));
  const steps = FLOW[order.fulfilment.type];
  return (
    <div className="space-y-6">
      <PageTitle title={`${t("number", { number: order.number })} · ${order.shop.name}`} />
      {placed && <Alert tone="success" title={t("thanks")}>{order.fulfilment.type === "DELIVERY" ? t("thanksDelivery") : t("thanksPickup")}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("number", { number: order.number })}</h1>
          <p className="text-sm text-slate-500">
            {order.shop.name} · {format.dateTime(new Date(order.createdAt), { dateStyle: "medium", timeStyle: "short" })}
          </p>
        </div>
        <OrderStatusBadge status={order.status} />
      </div>

      {order.status === "CANCELLED" ? (
        <Alert tone="error" title={ts("CANCELLED")}>{order.cancelReason}</Alert>
      ) : (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {steps.map((step) => {
            const at = reached.get(step);
            return (
              <li key={step} className={`rounded-xl border p-3 text-sm ${at ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white text-slate-400"}`}>
                <p className="font-medium">{ts(step)}</p>
                {at && <p className="text-xs text-slate-500">{format.dateTime(new Date(at), { dateStyle: "short", timeStyle: "short" })}</p>}
              </li>
            );
          })}
        </ol>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card title={order.fulfilment.type === "DELIVERY" ? t("delivery") : t("pickup")}>
          <DescriptionList
            items={[
              ...(order.fulfilment.deliveryAddress
                ? ([[t("deliverTo"), `${order.fulfilment.deliveryAddress.address}, ${order.fulfilment.deliveryAddress.city}`]] as [string, string][])
                : []),
              [order.fulfilment.type === "DELIVERY" ? t("from") : t("store"), `${order.fulfilment.location.name} — ${order.fulfilment.location.address}, ${order.fulfilment.location.city}`],
              ...(order.fulfilment.location.phone ? ([[tc("phone"), order.fulfilment.location.phone]] as [string, string][]) : []),
              [t("payment"), t("paymentOnReceipt")],
              [t("contact"), `${order.contact.name} · ${order.contact.phone}`],
            ]}
          />
        </Card>
        <Card title={t("items")}>
          <ul className="space-y-2 text-sm">
            {order.lines.map((line) => (
              <li key={line.variantId} className="flex justify-between gap-3">
                <span>
                  {line.quantity} × {line.productName} <span className="text-slate-500">({line.variantName})</span>
                </span>
                <Price money={line.lineTotal} />
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm">
            {order.discount.amount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <dt>{t("discount")}</dt>
                <dd>−<Price money={order.discount} /></dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>{t("deliveryFee")}</dt>
              <dd><Price money={order.deliveryFee} /></dd>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <dt>{tc("total")}</dt>
              <dd><Price money={order.total} /></dd>
            </div>
          </dl>
        </Card>
      </div>

      {order.amendments.length > 0 && (
        <Card title={t("changed")}>
          <ul className="space-y-2 text-sm">
            {order.amendments.map((amendment, i) => (
              <li key={i}>
                <p>{amendment.reason}</p>
                <p className="text-xs text-slate-500">
                  {format.dateTime(new Date(amendment.at), { dateStyle: "short", timeStyle: "short" })} · <Price money={amendment.totalBefore} /> <Arrow /> <Price money={amendment.totalAfter} />
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {order.creditNotes.length > 0 && (
        <Card title={t("refunds")}>
          <ul className="divide-y divide-slate-100 text-sm">
            {order.creditNotes.map((note) => (
              <li key={note.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  {t("refunded", { number: note.number })}
                  <span className="block text-xs text-slate-500">{format.dateTime(new Date(note.issuedAt), { dateStyle: "medium" })}</span>
                </span>
                <span className="flex items-center gap-3">
                  <Price money={note.total} className="font-medium" />
                  {creditNote(note)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex flex-wrap gap-3">
        {order.status === "COMPLETED" && invoice}
        {order.status === "PENDING" && (
          <Button variant="secondary" onClick={() => setCancelOpen(true)}>
            {t("cancel")}
          </Button>
        )}
      </div>

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={t("cancelTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              {tc("back")}
            </Button>
            <Button
              variant="danger"
              loading={cancelling}
              onClick={async () => {
                setCancelling(true);
                const result = await onCancel(reason.trim() || undefined);
                setCancelling(false);
                if (result.ok) setCancelOpen(false);
              }}
            >
              {t("cancelConfirm")}
            </Button>
          </>
        }
      >
        <TextArea label={`${t("cancelReason")} (${tc("optional")})`} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Dialog>
    </div>
  );
}
