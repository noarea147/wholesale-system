"use client";

import type { Promotion } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { Checkbox, SelectField, TextField } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { MoneyField, parsePercent } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { formatPercent, parseAmount } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

/** A date input ("2026-11-01") as the start of that day in the browser's time zone, sent with its offset. */
function dayStart(value: string): string | null {
  return value ? new Date(`${value}T00:00:00`).toISOString() : null;
}
function dayEnd(value: string): string | null {
  return value ? new Date(`${value}T23:59:59`).toISOString() : null;
}

export default function PromotionsPage() {
  const t = useTranslations("promotions");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale();
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["promotions", business.id], queryFn: () => manage.promotions.list() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["promotions", business.id] });
  const empty = { code: "", kind: "PERCENT" as "PERCENT" | "FIXED_AMOUNT", value: "", minSubtotal: "", startsAt: "", endsAt: "", maxRedemptions: "", oncePerCustomer: true };
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(empty);
  const [local, setLocal] = useState<string>();
  const create = useAction(async () => {
    await manage.promotions.create({
      code: form.code,
      kind: form.kind,
      value: form.kind === "PERCENT" ? parsePercent(form.value)! : parseAmount(form.value, business.currency)!,
      minSubtotal: form.minSubtotal.trim() ? parseAmount(form.minSubtotal, business.currency)! : null,
      startsAt: dayStart(form.startsAt),
      endsAt: dayEnd(form.endsAt),
      maxRedemptions: form.maxRedemptions.trim() ? Number(form.maxRedemptions) : null,
      oncePerCustomer: form.oncePerCustomer,
    });
    setCreating(false);
    setForm(empty);
    await refresh();
  });
  const toggle = useAction(async (p: Promotion) => {
    await manage.promotions.update(p.id, { status: p.status === "ACTIVE" ? "DISABLED" : "ACTIVE" });
    await refresh();
  });
  const submit = () => {
    const value = form.kind === "PERCENT" ? parsePercent(form.value) : parseAmount(form.value, business.currency);
    if (!value) return setLocal(t("invalidValue"));
    if (form.minSubtotal.trim() && parseAmount(form.minSubtotal, business.currency) === null) return setLocal(t("invalidValue"));
    setLocal(undefined);
    void create.run();
  };

  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} actions={<Button onClick={() => setCreating(true)}>{t("new")}</Button>} />
      {toggle.error && <div className="mb-4"><Alert tone="error">{toggle.error}</Alert></div>}
      {list.isLoading ? (
        <Loading />
      ) : (list.data ?? []).length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <Table head={[t("code"), t("discount"), t("conditions"), t("uses"), tc("status"), ""]}>
          {list.data!.map((p) => (
            <tr key={p.id}>
              <Td><code className="font-semibold">{p.code}</code></Td>
              <Td>{p.value.percentBps !== undefined ? formatPercent(p.value.percentBps, locale) : <Price money={p.value.amount!} />}</Td>
              <Td className="text-slate-600">
                {p.minSubtotal && <span className="block">{t("from")} <Price money={p.minSubtotal} /></span>}
                {(p.startsAt || p.endsAt) && (
                  <span className="block">
                    {p.startsAt ? format.dateTime(new Date(p.startsAt), { dateStyle: "short" }) : "…"} <Arrow /> {p.endsAt ? format.dateTime(new Date(p.endsAt), { dateStyle: "short" }) : "…"}
                  </span>
                )}
                {p.oncePerCustomer && <span className="block">{t("oncePerCustomer")}</span>}
              </Td>
              <Td className="tabular-nums">{p.redemptions}{p.maxRedemptions !== null && ` / ${p.maxRedemptions}`}</Td>
              <Td><Badge tone={p.status === "ACTIVE" ? "success" : "neutral"}>{t(`status.${p.status}`)}</Badge></Td>
              <Td><Button size="sm" variant="ghost" onClick={() => void toggle.run(p)}>{p.status === "ACTIVE" ? t("disable") : t("enable")}</Button></Td>
            </tr>
          ))}
        </Table>
      )}
      <Dialog open={creating} onClose={() => setCreating(false)} title={t("new")} footer={<><Button variant="ghost" onClick={() => setCreating(false)}>{tc("cancel")}</Button><Button loading={create.pending} onClick={submit}>{tc("create")}</Button></>}>
        <div className="space-y-4">
          {(local ?? create.error) && <Alert tone="error">{local ?? create.error}</Alert>}
          <TextField label={t("code")} required placeholder="WELCOME10" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} error={create.fields.code} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={t("kind")} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })}>
              <option value="PERCENT">{t("kinds.PERCENT")}</option>
              <option value="FIXED_AMOUNT">{t("kinds.FIXED_AMOUNT")}</option>
            </SelectField>
            {form.kind === "PERCENT" ? (
              <TextField label={t("percent")} inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            ) : (
              <MoneyField label={t("amount")} currency={business.currency} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            )}
            <MoneyField label={`${t("minSubtotal")} (${tc("optional")})`} currency={business.currency} value={form.minSubtotal} onChange={(e) => setForm({ ...form, minSubtotal: e.target.value })} />
            <TextField label={`${t("maxRedemptions")} (${tc("optional")})`} type="number" min={1} value={form.maxRedemptions} onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })} />
            <TextField label={`${t("startsAt")} (${tc("optional")})`} type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
            <TextField label={`${t("endsAt")} (${tc("optional")})`} type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} error={create.fields.endsAt} />
          </div>
          <Checkbox label={t("oncePerCustomer")} hint={t("oncePerCustomerHint")} checked={form.oncePerCustomer} onChange={(e) => setForm({ ...form, oncePerCustomer: e.target.checked })} />
        </div>
      </Dialog>
    </div>
  );
}
