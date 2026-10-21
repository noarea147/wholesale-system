"use client";

import type { StaffOrder } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { ConfirmDeadline } from "@/components/dashboard/deadline";
import { OrderStatusBadge } from "@/components/orders/order-status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { Checkbox, SelectField, TextArea, TextField } from "@/components/ui/form";
import { Card, DescriptionList } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { saveFile } from "@/lib/download";
import { useErrorMessage } from "@/lib/errors";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

type Step = "confirm" | "markReady" | "dispatch" | "complete";

/** The next step forward for this order, if any. */
function nextStep(order: StaffOrder): Step | null {
  if (order.status === "PENDING") return "confirm";
  if (order.status === "CONFIRMED") return order.fulfilment.type === "PICKUP" ? "markReady" : "dispatch";
  if (order.status === "READY_FOR_PICKUP" || order.status === "OUT_FOR_DELIVERY") return "complete";
  return null;
}

/** Quantities typed in a dialog, per variant; only the changed ones are sent. */
type Quantities = Record<string, string>;
const whole = (text: string | undefined) => (text !== undefined && /^\d{1,5}$/.test(text) ? Number(text) : null);

export default function StaffOrderPage() {
  const t = useTranslations("desk");
  const tc = useTranslations("common");
  const ts = useTranslations("orderStatus");
  const format = useFormatter();
  const describe = useErrorMessage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { orderId } = useParams<{ orderId: string }>();
  const { business, manage, base, can } = useBusiness();
  const key = ["order", business.id, orderId];
  const order = useQuery({ queryKey: key, queryFn: () => manage.orders.get(orderId), refetchInterval: 30_000 });
  const locations = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list(), enabled: can("MANAGER") });

  const [dialog, setDialog] = useState<null | "cancel" | "reject" | "reassign" | "amend" | "return">(null);
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState("");
  const [quantities, setQuantities] = useState<Quantities>({});
  const [restock, setRestock] = useState(true);
  const [refundDelivery, setRefundDelivery] = useState(false);

  const done = (updated: StaffOrder) => {
    queryClient.setQueryData(key, updated);
    void queryClient.invalidateQueries({ queryKey: ["orders", business.id] });
    setDialog(null);
    setReason("");
  };
  const step = useAction(async (action: Step) => done(await manage.orders[action](orderId)));
  const cancel = useAction(async () => done(await manage.orders.cancel(orderId, reason.trim())));
  const reassign = useAction(async () => done(await manage.orders.reassign(orderId, target)));
  const amend = useAction(async (lines: { variantId: string; quantity: number }[]) => done(await manage.orders.amend(orderId, { lines, reason: reason.trim() })));
  const giveBack = useAction(async (lines: { variantId: string; quantity: number }[]) => {
    await manage.orders.returnGoods(orderId, { lines, reason: reason.trim(), restock, refundDelivery });
    done(await manage.orders.get(orderId));
    void queryClient.invalidateQueries({ queryKey: ["credit-notes", business.id] });
  });
  const download = useAction(async (note: { id: string; number: string }) => saveFile(await manage.creditNotes.pdf(note.id), `${note.number}.pdf`));
  const reject = useAction(async () => {
    await manage.orders.reject(orderId, reason.trim());
    void queryClient.invalidateQueries({ queryKey: ["orders", business.id] });
    router.push(`${base}/orders`); // it now belongs to another location
  });

  if (order.error) return <Alert tone="error">{describe(order.error)}</Alert>;
  if (!order.data) return <Loading />;
  const o = order.data;
  const next = nextStep(o);
  const final = o.status === "COMPLETED" || o.status === "CANCELLED";
  const error = step.error ?? cancel.error ?? reject.error ?? reassign.error ?? download.error;
  // Before preparation an order may grow (stock allowing); afterwards it can only shrink.
  const canGrow = o.status === "PENDING" || o.status === "CONFIRMED";
  const openDialog = (kind: "amend" | "return") => {
    setQuantities(Object.fromEntries(o.lines.map((line) => [line.variantId, kind === "amend" ? String(line.quantity) : "0"])));
    setReason("");
    setRestock(true);
    setRefundDelivery(false);
    setDialog(kind);
  };
  const changed = o.lines
    .map((line) => ({ variantId: line.variantId, quantity: whole(quantities[line.variantId]), was: line.quantity }))
    .filter((line) => line.quantity !== null && (dialog === "amend" ? line.quantity !== line.was : line.quantity > 0)) as { variantId: string; quantity: number; was: number }[];
  const quantitiesValid = o.lines.every((line) => {
    const quantity = whole(quantities[line.variantId]);
    return quantity !== null && (dialog === "amend" ? canGrow || quantity <= line.quantity : quantity <= line.quantity);
  });
  const mapUrl = o.deliveryCoordinates ? `https://www.openstreetmap.org/?mlat=${o.deliveryCoordinates.latitude}&mlon=${o.deliveryCoordinates.longitude}#map=17/${o.deliveryCoordinates.latitude}/${o.deliveryCoordinates.longitude}` : null;

  return (
    <div className="space-y-6">
      <PageTitle title={`#${o.number} · ${t("title")}`} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={`${base}/orders`} className="text-sm text-slate-500 hover:text-slate-800"><Arrow back /> {t("title")}</Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold">
            #{o.number} <OrderStatusBadge status={o.status} />
            {o.dispatch.escalated && <Badge tone="danger">{t("escalated")}</Badge>}
          </h1>
          <p className="text-sm text-slate-500">
            {format.dateTime(new Date(o.createdAt), { dateStyle: "medium", timeStyle: "short" })} · {o.fulfilment.location.name}
            {o.status === "PENDING" && <> · <ConfirmDeadline confirmBy={o.dispatch.confirmBy} /></>}
          </p>
        </div>
        {!final && (
          <div className="flex flex-wrap gap-2">
            {next && (
              <Button size="lg" loading={step.pending} onClick={() => void step.run(next)}>
                {t(`action.${next}`)}
              </Button>
            )}
            {o.status === "PENDING" && o.fulfilment.type === "DELIVERY" && (
              <Button variant="secondary" onClick={() => setDialog("reject")}>{t("reject")}</Button>
            )}
            {o.status === "PENDING" && can("MANAGER") && (
              <Button variant="secondary" onClick={() => setDialog("reassign")}>{t("reassign")}</Button>
            )}
            <Button variant="secondary" onClick={() => openDialog("amend")}>{t("amend")}</Button>
            <Button variant="ghost" onClick={() => setDialog("cancel")}>{t("cancel")}</Button>
          </div>
        )}
        {o.status === "COMPLETED" && can("MANAGER") && (
          <Button variant="secondary" onClick={() => openDialog("return")}>{t("returnGoods")}</Button>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {o.dispatch.escalated && <Alert tone="error" title={t("escalatedTitle")}>{t("escalatedHint")}</Alert>}
      {o.status === "CANCELLED" && <Alert tone="error" title={ts("CANCELLED")}>{o.cancelReason}</Alert>}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card title={t("items", { count: o.lines.reduce((n, l) => n + l.quantity, 0) })}>
          <ul className="divide-y divide-slate-100 text-sm">
            {o.lines.map((line) => (
              <li key={line.variantId} className="flex flex-wrap justify-between gap-3 py-3">
                <span>
                  <span className="font-semibold">{line.quantity} ×</span> {line.productName} <span className="text-slate-500">({line.variantName})</span>
                  <span className="block text-xs text-slate-400">{line.sku}</span>
                </span>
                <span className="text-end">
                  <Price money={line.lineTotal} className="font-medium" />
                  <span className="block text-xs text-slate-500">
                    <Price money={line.unitPrice} /> {line.unitPrice.amount < line.retailUnitPrice.amount && <>(<span className="line-through"><Price money={line.retailUnitPrice} /></span>)</>}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
            <div className="flex justify-between"><dt>{t("subtotal")}</dt><dd><Price money={o.subtotal} /></dd></div>
            {o.discount.amount > 0 && <div className="flex justify-between text-emerald-700"><dt>{t("discount")}</dt><dd>−<Price money={o.discount} /></dd></div>}
            <div className="flex justify-between"><dt>{t("deliveryFee")}</dt><dd><Price money={o.deliveryFee} /></dd></div>
            <div className="flex justify-between text-base font-semibold"><dt>{t("toCollect")}</dt><dd><Price money={o.total} /></dd></div>
          </dl>
          {o.note && <Alert tone="info" title={t("customerNote")}>{o.note}</Alert>}
        </Card>

        <div className="space-y-6">
          <Card title={t("customer")}>
            <DescriptionList
              items={[
                [tc("name"), o.contact.name],
                [tc("phone"), <a key="p" href={`tel:${o.contact.phone.replace(/\s/g, "")}`} className="text-brand-600 hover:underline">{o.contact.phone}</a>],
                ...(o.contact.email ? ([[tc("email"), o.contact.email]] as [string, string][]) : []),
                [t("pricing"), o.pricing === "WHOLESALE" ? t("trade") : t("retail")],
                [t("payment"), `${o.payment.method === "CASH_ON_DELIVERY" ? t("cod") : t("payAtPickup")} · ${o.payment.status === "PAID" ? t("paid") : t("unpaid")}`],
              ]}
            />
          </Card>
          <Card title={o.fulfilment.type === "DELIVERY" ? t("delivery") : t("pickup")}>
            <DescriptionList
              items={[
                [t("location"), o.fulfilment.location.name],
                ...(o.fulfilment.deliveryAddress
                  ? ([[t("address"), <span key="a">{o.fulfilment.deliveryAddress.address}, {o.fulfilment.deliveryAddress.city}{mapUrl && <> · <a href={mapUrl} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">{t("map")}</a></>}</span>]] as [string, React.ReactNode][])
                  : []),
              ]}
            />
          </Card>
          {o.creditNotes.length > 0 && (
            <Card title={t("creditNotes")}>
              <ul className="divide-y divide-slate-100 text-sm">
                {o.creditNotes.map((note) => (
                  <li key={note.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-medium">{note.number}</span>
                      <span className="block text-xs text-slate-500">{format.dateTime(new Date(note.issuedAt), { dateStyle: "short" })}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      −<Price money={note.total} />
                      <Button size="sm" variant="ghost" onClick={() => void download.run(note)}>{tc("download")}</Button>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {o.amendments.length > 0 && (
            <Card title={t("amendments")}>
              <ol className="space-y-3 text-sm">
                {o.amendments.map((amendment, i) => (
                  <li key={i}>
                    <p className="font-medium">
                      <Price money={amendment.totalBefore} /> <Arrow /> <Price money={amendment.totalAfter} />
                    </p>
                    <p className="text-xs text-slate-500">{format.dateTime(new Date(amendment.at), { dateStyle: "short", timeStyle: "short" })}</p>
                    <p className="text-slate-600">{amendment.reason}</p>
                    <ul className="text-xs text-slate-500">
                      {amendment.changes.map((change) => (
                        <li key={change.variantId}>{change.productName} ({change.variantName}): {change.from} <Arrow /> {change.to}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </Card>
          )}
          <Card title={t("history")}>
            <ol className="space-y-3 text-sm">
              {o.history.map((event, i) => (
                <li key={i}>
                  <p className="font-medium">{ts(event.to)} <span className="font-normal text-slate-500">· {t(`actor.${event.actor}`)}</span></p>
                  <p className="text-xs text-slate-500">{format.dateTime(new Date(event.at), { dateStyle: "short", timeStyle: "short" })}</p>
                  {event.note && <p className="text-slate-600">{event.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <Dialog
        open={dialog === "cancel" || dialog === "reject"}
        onClose={() => setDialog(null)}
        title={dialog === "reject" ? t("rejectTitle") : t("cancelTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>{tc("back")}</Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={cancel.pending || reject.pending}
              onClick={() => void (dialog === "reject" ? reject.run() : cancel.run())}
            >
              {dialog === "reject" ? t("reject") : t("cancel")}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">{dialog === "reject" ? t("rejectHint") : t("cancelHint")}</p>
        <TextArea label={t("reason")} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Dialog>

      <Dialog
        open={dialog === "amend" || dialog === "return"}
        onClose={() => setDialog(null)}
        title={dialog === "amend" ? t("amendTitle") : t("returnTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>{tc("back")}</Button>
            <Button
              disabled={reason.trim().length < 3 || !quantitiesValid || (changed.length === 0 && !(dialog === "return" && refundDelivery))}
              loading={amend.pending || giveBack.pending}
              onClick={() => void (dialog === "amend" ? amend.run(changed.map(({ variantId, quantity }) => ({ variantId, quantity }))) : giveBack.run(changed.map(({ variantId, quantity }) => ({ variantId, quantity }))))}
            >
              {dialog === "amend" ? t("amendSave") : t("returnSave")}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">{dialog === "amend" ? (canGrow ? t("amendHintOpen") : t("amendHintPrepared")) : t("returnHint")}</p>
        {(amend.error ?? giveBack.error) && <Alert tone="error">{amend.error ?? giveBack.error}</Alert>}
        <ul className="mb-4 space-y-3">
          {o.lines.map((line) => (
            <li key={line.variantId} className="grid grid-cols-[1fr_6rem] items-end gap-3">
              <span className="text-sm">
                {line.productName} <span className="text-slate-500">({line.variantName})</span>
                <span className="block text-xs text-slate-400">{dialog === "amend" ? t("ordered", { count: line.quantity }) : t("sold", { count: line.quantity })}</span>
              </span>
              <TextField
                label={dialog === "amend" ? t("newQuantity") : t("returned")}
                type="number"
                inputMode="numeric"
                min={0}
                max={dialog === "amend" && canGrow ? undefined : line.quantity}
                value={quantities[line.variantId] ?? ""}
                onChange={(e) => setQuantities({ ...quantities, [line.variantId]: e.target.value })}
              />
            </li>
          ))}
        </ul>
        {dialog === "return" && (
          <div className="mb-4 space-y-3">
            <Checkbox label={t("restock")} hint={t("restockHint")} checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            {o.deliveryFee.amount > 0 && <Checkbox label={t("refundDelivery")} checked={refundDelivery} onChange={(e) => setRefundDelivery(e.target.checked)} />}
          </div>
        )}
        <TextArea label={t("reason")} hint={t("reasonShown")} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Dialog>

      <Dialog
        open={dialog === "reassign"}
        onClose={() => setDialog(null)}
        title={t("reassign")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>{tc("back")}</Button>
            <Button disabled={!target} loading={reassign.pending} onClick={() => void reassign.run()}>{t("reassign")}</Button>
          </>
        }
      >
        <SelectField label={t("location")} value={target} onChange={(e) => setTarget(e.target.value)} hint={t("reassignHint")}>
          <option value="">—</option>
          {(locations.data ?? [])
            .filter((l) => l.id !== o.locationId && l.type === "POINT_OF_SALE" && l.status === "ACTIVE")
            .map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </SelectField>
      </Dialog>
    </div>
  );
}
