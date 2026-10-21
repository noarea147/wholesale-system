"use client";

import type { Referral } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { SelectField, TextField } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { MoneyField, parsePercent, percentInput } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { formatPercent, parseAmount } from "@/lib/money";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";

function Ledger({ referral, onClose }: { referral: Referral; onClose: () => void }) {
  const t = useTranslations("referrals");
  const tc = useTranslations("common");
  const ta = useTranslations("account");
  const format = useFormatter();
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  const entries = usePaged(["referral-entries", referral.id], (cursor) => manage.referrals.entries(referral.id, { cursor }));
  const [payout, setPayout] = useState({ amount: "", note: "" });
  const [local, setLocal] = useState<string>();
  const pay = useAction(async () => {
    await manage.referrals.payout(referral.id, { amount: parseAmount(payout.amount, business.currency)!, note: payout.note });
    setPayout({ amount: "", note: "" });
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["referrals", business.id] }), queryClient.invalidateQueries({ queryKey: ["referral-entries", referral.id] })]);
  });
  return (
    <Dialog open onClose={onClose} title={`${referral.partner.fullName} · ${referral.code}`} footer={<Button variant="ghost" onClick={onClose}>{tc("close")}</Button>}>
      <div className="space-y-5 text-sm">
        <div className="grid grid-cols-3 gap-3">
          <div><p className="text-slate-500">{ta("earned")}</p><Price money={referral.earned} className="font-semibold" /></div>
          <div><p className="text-slate-500">{t("paid")}</p><Price money={referral.paid} className="font-semibold" /></div>
          <div><p className="text-slate-500">{ta("toBePaid")}</p><Price money={referral.balance} className="font-semibold" /></div>
        </div>
        {referral.balance.amount > 0 && (
          <div className="space-y-3 rounded-lg border border-slate-200 p-3">
            <p className="font-medium">{t("recordPayout")}</p>
            {(local ?? pay.error) && <Alert tone="error">{local ?? pay.error}</Alert>}
            <div className="grid gap-3 sm:grid-cols-2">
              <MoneyField label={t("amount")} currency={business.currency} value={payout.amount} onChange={(e) => setPayout({ ...payout, amount: e.target.value })} />
              <TextField label={t("payoutNote")} placeholder={t("payoutNotePlaceholder")} value={payout.note} onChange={(e) => setPayout({ ...payout, note: e.target.value })} />
            </div>
            <Button size="sm" loading={pay.pending} disabled={!payout.amount || !payout.note.trim()} onClick={() => { if (!parseAmount(payout.amount, business.currency)) return setLocal(t("invalidAmount")); setLocal(undefined); void pay.run(); }}>{t("recordPayout")}</Button>
          </div>
        )}
        {entries.isLoading ? <Loading /> : entries.items.length === 0 ? <p className="text-slate-500">{ta("noCommission")}</p> : (
          <ul className="divide-y divide-slate-100">
            {entries.items.map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-2">
                <span>{e.type === "EARNED" ? ta("earnedEntry") : t("payoutEntry")}{e.note && <span className="text-slate-500"> · {e.note}</span>}<span className="block text-xs text-slate-400">{format.dateTime(new Date(e.at), { dateStyle: "medium" })}</span></span>
                <Price money={e.amount} className={e.type === "PAYOUT" ? "text-slate-500" : "text-emerald-700"} />
              </li>
            ))}
          </ul>
        )}
        <LoadMore query={entries} />
      </div>
    </Dialog>
  );
}

export default function ReferralsPage() {
  const t = useTranslations("referrals");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["referrals", business.id], queryFn: () => manage.referrals.list() });
  const locations = useQuery({ queryKey: ["locations", business.id], queryFn: () => manage.locations.list() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["referrals", business.id] });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ partnerEmail: "", commission: "5", code: "", locationId: "" });
  const [local, setLocal] = useState<string>();
  const [open, setOpen] = useState<Referral | null>(null);
  const create = useAction(async () => {
    await manage.referrals.create({ partnerEmail: form.partnerEmail, commissionBps: parsePercent(form.commission)!, ...(form.code.trim() ? { code: form.code.trim().toUpperCase() } : {}), locationId: form.locationId || null });
    setCreating(false);
    await refresh();
  });
  const toggle = useAction(async (r: Referral) => {
    await manage.referrals.update(r.id, { status: r.status === "ACTIVE" ? "DISABLED" : "ACTIVE" });
    await refresh();
  });
  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} actions={<Button onClick={() => setCreating(true)}>{t("new")}</Button>} />
      {toggle.error && <div className="mb-4"><Alert tone="error">{toggle.error}</Alert></div>}
      {list.isLoading ? <Loading /> : (list.data ?? []).length === 0 ? <EmptyState title={t("empty")}>{t("emptyHint")}</EmptyState> : (
        <Table head={[t("partner"), t("code"), t("commission"), t("balance"), tc("status"), ""]}>
          {list.data!.map((r) => (
            <tr key={r.id}>
              <Td className="font-medium">{r.partner.fullName}<span className="block text-xs font-normal text-slate-500">{r.partner.email}</span></Td>
              <Td><code>{r.code}</code></Td>
              <Td>{formatPercent(r.commissionBps, locale)}</Td>
              <Td><Price money={r.balance} /></Td>
              <Td><Badge tone={r.status === "ACTIVE" ? "success" : "neutral"}>{t(`status.${r.status}`)}</Badge></Td>
              <Td className="whitespace-nowrap">
                <Button size="sm" variant="ghost" onClick={() => setOpen(r)}>{t("ledger")}</Button>
                <Button size="sm" variant="ghost" onClick={() => void toggle.run(r)}>{r.status === "ACTIVE" ? t("disable") : t("enable")}</Button>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {open && <Ledger referral={list.data?.find((r) => r.id === open.id) ?? open} onClose={() => setOpen(null)} />}
      <Dialog open={creating} onClose={() => setCreating(false)} title={t("new")} footer={<><Button variant="ghost" onClick={() => setCreating(false)}>{tc("cancel")}</Button><Button loading={create.pending} onClick={() => { if (parsePercent(form.commission) === null) return setLocal(t("invalidPercent")); setLocal(undefined); void create.run(); }}>{tc("create")}</Button></>}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("newHint")}</p>
          {(local ?? create.error) && <Alert tone="error">{local ?? create.error}</Alert>}
          <TextField label={t("partnerEmail")} type="email" required value={form.partnerEmail} onChange={(e) => setForm({ ...form, partnerEmail: e.target.value })} error={create.fields.partnerEmail} hint={t("partnerEmailHint")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t("commissionPercent")} inputMode="decimal" value={form.commission} onChange={(e) => setForm({ ...form, commission: e.target.value })} placeholder={percentInput(500)} />
            <TextField label={`${t("code")} (${tc("optional")})`} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} error={create.fields.code} hint={t("codeHint")} />
          </div>
          <SelectField label={t("location")} value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })} hint={t("locationHint")}>
            <option value="">{t("anyLocation")}</option>
            {(locations.data ?? []).filter((l) => l.type === "POINT_OF_SALE").map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </SelectField>
        </div>
      </Dialog>
    </div>
  );
}
