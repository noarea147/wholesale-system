"use client";

import type { TransferSummary } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { LinesEditor, useLines } from "@/components/dashboard/variant-picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { inputClass, compactInputClass, SelectField, TextField } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

const TONE = { IN_TRANSIT: "warning", RECEIVED: "success", CANCELLED: "neutral" } as const;

export default function TransfersPage() {
  const t = useTranslations("stock");
  const tc = useTranslations("common");
  const format = useFormatter();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const { business, manage, can } = useBusiness();
  const [status, setStatus] = useState<TransferSummary["status"] | "">("IN_TRANSIT");
  const transfers = usePaged(["transfers", business.id, status], (cursor) => manage.transfers.list({ cursor, limit: 30, ...(status ? { status } : {}) }));
  const locations = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list() });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["transfers", business.id] }), queryClient.invalidateQueries({ queryKey: ["stock", business.id] })]);

  const [creating, setCreating] = useState(false);
  const [route, setRoute] = useState({ from: "", to: "", note: "" });
  const lines = useLines();
  const create = useAction(async () => {
    await manage.transfers.create({ fromLocationId: route.from, toLocationId: route.to, lines: lines.payload(), ...(route.note ? { note: route.note } : {}) });
    lines.clear();
    setCreating(false);
    await refresh();
  });
  const act = useAction(async (id: string, action: "receive" | "cancel") => {
    await manage.transfers[action](id);
    await refresh();
  });

  return (
    <div>
      <PageTitle title={t("transfersTab")} />
      <PageHeader
        title={t("transfersTab")}
        description={t("transfersHint")}
        actions={
          <>
            <select aria-label={tc("status")} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={compactInputClass}>
              <option value="">{tc("all")}</option>
              {(["IN_TRANSIT", "RECEIVED", "CANCELLED"] as const).map((s) => <option key={s} value={s}>{t(`transferStatus.${s}`)}</option>)}
            </select>
            {can("MANAGER") && <Button onClick={() => setCreating(true)}>{t("newTransfer")}</Button>}
          </>
        }
      />
      {act.error && <div className="mb-4"><Alert tone="error">{act.error}</Alert></div>}
      {transfers.error ? (
        <Alert tone="error">{describe(transfers.error)}</Alert>
      ) : transfers.isLoading ? (
        <Loading />
      ) : transfers.items.length === 0 ? (
        <EmptyState title={t("noTransfers")} />
      ) : (
        <ul className="space-y-3">
          {transfers.items.map((tr) => (
            <li key={tr.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-medium">{tr.from.name} <Arrow /> {tr.to.name} <Badge tone={TONE[tr.status]}>{t(`transferStatus.${tr.status}`)}</Badge></p>
                <span className="text-sm text-slate-500">{format.dateTime(new Date(tr.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
              </div>
              <ul className="mt-2 text-sm text-slate-600">
                {tr.lines.map((l) => <li key={l.variant.id}>{l.quantity} × {l.variant.name} <span className="text-slate-400">({l.variant.sku})</span></li>)}
              </ul>
              {tr.note && <p className="mt-2 text-sm text-slate-500">{tr.note}</p>}
              {tr.status === "IN_TRANSIT" && (
                <div className="mt-3 flex gap-2">
                  <Button size="sm" loading={act.pending} onClick={() => void act.run(tr.id, "receive")}>{t("markReceived")}</Button>
                  {can("MANAGER") && <Button size="sm" variant="ghost" onClick={() => confirm(t("cancelTransferConfirm")) && void act.run(tr.id, "cancel")}>{t("cancelTransfer")}</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={transfers} />
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title={t("newTransfer")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>{tc("cancel")}</Button>
            <Button disabled={!route.from || !route.to || route.from === route.to || !lines.valid()} loading={create.pending} onClick={() => void create.run()}>{t("send")}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("newTransferHint")}</p>
          {create.error && <Alert tone="error">{create.error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={t("from")} value={route.from} onChange={(e) => setRoute({ ...route, from: e.target.value })}>
              <option value="">—</option>
              {(locations.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </SelectField>
            <SelectField label={t("to")} value={route.to} onChange={(e) => setRoute({ ...route, to: e.target.value })}>
              <option value="">—</option>
              {(locations.data ?? []).filter((l) => l.id !== route.from).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </SelectField>
          </div>
          <LinesEditor lines={lines} />
          <TextField label={`${t("note")} (${tc("optional")})`} value={route.note} onChange={(e) => setRoute({ ...route, note: e.target.value })} />
        </div>
      </Dialog>
    </div>
  );
}
