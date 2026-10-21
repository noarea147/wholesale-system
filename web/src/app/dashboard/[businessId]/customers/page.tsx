"use client";

import type { TradeApplication } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { inputClass, compactInputClass, SelectField, TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";

function usePriceLists() {
  const { business, manage } = useBusiness();
  return useQuery({ queryKey: ["price-lists", business.id], queryFn: () => manage.priceLists.list() });
}

function CustomersTab() {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  const { business, manage, base } = useBusiness();
  const queryClient = useQueryClient();
  const priceLists = usePriceLists();
  const customers = usePaged(["customers", business.id], (cursor) => manage.customers.list({ cursor, limit: 50 }));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["customers", business.id] });
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: "", priceListId: "" });
  const add = useAction(async () => {
    await manage.customers.add({ email: form.email, priceListId: form.priceListId || null });
    setAdding(false);
    setForm({ email: "", priceListId: "" });
    await refresh();
  });
  const update = useAction(async (id: string, body: Parameters<typeof manage.customers.update>[1]) => {
    await manage.customers.update(id, body);
    await refresh();
  });
  const remove = useAction(async (id: string) => {
    await manage.customers.remove(id);
    await refresh();
  });
  const active = (priceLists.data ?? []).filter((p) => p.status === "ACTIVE");

  return (
    <>
      <div className="mb-4 flex flex-wrap justify-between gap-3">
        <p className="text-sm text-slate-500">{t("hint")}</p>
        <Button onClick={() => setAdding(true)}>{t("add")}</Button>
      </div>
      {(update.error ?? remove.error) && <div className="mb-4"><Alert tone="error">{update.error ?? remove.error}</Alert></div>}
      {active.length === 0 && !priceLists.isLoading && (
        <div className="mb-4"><Alert tone="info">{t("noPriceLists")} <ButtonLink size="sm" variant="secondary" href={`${base}/price-lists`} className="ms-2">{t("createPriceList")}</ButtonLink></Alert></div>
      )}
      {customers.isLoading ? (
        <Loading />
      ) : customers.items.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <Table head={[tc("name"), tc("email"), t("priceList"), tc("status"), ""]}>
          {customers.items.map((c) => (
            <tr key={c.id}>
              <Td className="font-medium">{c.user.fullName}</Td>
              <Td className="text-slate-600">{c.user.email}{c.user.phone && <span className="block text-xs">{c.user.phone}</span>}</Td>
              <Td>
                <select aria-label={t("priceList")} value={c.priceList?.id ?? ""} onChange={(e) => void update.run(c.id, { priceListId: e.target.value || null })} className={compactInputClass}>
                  <option value="">{t("retail")}</option>
                  {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Td>
              <Td><Badge tone={c.status === "ACTIVE" ? "success" : "danger"}>{t(`status.${c.status}`)}</Badge></Td>
              <Td className="whitespace-nowrap">
                <Button size="sm" variant="ghost" onClick={() => void update.run(c.id, { status: c.status === "ACTIVE" ? "BLOCKED" : "ACTIVE" })}>{c.status === "ACTIVE" ? t("block") : t("unblock")}</Button>
                <Button size="sm" variant="ghost" onClick={() => confirm(t("removeConfirm", { name: c.user.fullName })) && void remove.run(c.id)}>{t("remove")}</Button>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={customers} />
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t("add")}
        footer={<><Button variant="ghost" onClick={() => setAdding(false)}>{tc("cancel")}</Button><Button loading={add.pending} onClick={() => void add.run()}>{t("add")}</Button></>}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("addHint")}</p>
          {add.error && <Alert tone="error">{add.error}</Alert>}
          <TextField label={tc("email")} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={add.fields.email} />
          <SelectField label={t("priceList")} value={form.priceListId} onChange={(e) => setForm({ ...form, priceListId: e.target.value })}>
            <option value="">{t("retail")}</option>
            {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectField>
        </div>
      </Dialog>
    </>
  );
}

function ApplicationsTab() {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  const tt = useTranslations("trade");
  const format = useFormatter();
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  const priceLists = usePriceLists();
  const [status, setStatus] = useState<TradeApplication["status"]>("PENDING");
  const applications = usePaged(["trade-applications", business.id, status], (cursor) => manage.tradeApplications.list({ cursor, status }));
  const [deciding, setDeciding] = useState<{ application: TradeApplication; approve: boolean } | null>(null);
  const [form, setForm] = useState({ priceListId: "", text: "" });
  const decide = useAction(async () => {
    const { application, approve } = deciding!;
    if (approve) await manage.tradeApplications.approve(application.id, { priceListId: form.priceListId, ...(form.text ? { note: form.text } : {}) });
    else await manage.tradeApplications.reject(application.id, form.text);
    setDeciding(null);
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["trade-applications", business.id] }), queryClient.invalidateQueries({ queryKey: ["customers", business.id] })]);
  });
  const active = (priceLists.data ?? []).filter((p) => p.status === "ACTIVE");
  return (
    <>
      <div className="mb-4 flex gap-1">
        {(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={s === status} onClick={() => setStatus(s)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm aria-pressed:bg-slate-900 aria-pressed:text-white">
            {tt(`status.${s}`)}
          </button>
        ))}
      </div>
      {applications.isLoading ? (
        <Loading />
      ) : applications.items.length === 0 ? (
        <EmptyState title={t("noApplications")} />
      ) : (
        <ul className="space-y-3">
          {applications.items.map((a) => (
            <li key={a.id}>
              <Card>
                <div className="flex flex-wrap justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-semibold">{a.companyName}</p>
                    <p className="text-slate-600">{a.applicant.fullName} · {a.applicant.email} · {a.phone}</p>
                    {a.taxId && <p className="text-slate-500">{tt("taxId")}: {a.taxId}</p>}
                    {a.message && <p className="mt-2 whitespace-pre-line">{a.message}</p>}
                    <p className="mt-2 text-xs text-slate-400">{format.dateTime(new Date(a.createdAt), { dateStyle: "medium" })}</p>
                    {a.decisionNote && <p className="mt-1 text-slate-500">{a.decisionNote}</p>}
                  </div>
                  {a.status === "PENDING" && (
                    <div className="flex gap-2 self-start">
                      <Button size="sm" onClick={() => { setForm({ priceListId: active[0]?.id ?? "", text: "" }); setDeciding({ application: a, approve: true }); }}>{t("approve")}</Button>
                      <Button size="sm" variant="secondary" onClick={() => { setForm({ priceListId: "", text: "" }); setDeciding({ application: a, approve: false }); }}>{t("decline")}</Button>
                    </div>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={applications} />
      <Dialog
        open={deciding !== null}
        onClose={() => setDeciding(null)}
        title={deciding?.approve ? t("approveTitle", { company: deciding.application.companyName }) : t("declineTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeciding(null)}>{tc("cancel")}</Button>
            <Button
              variant={deciding?.approve ? "primary" : "danger"}
              disabled={deciding?.approve ? !form.priceListId : form.text.trim().length < 3}
              loading={decide.pending}
              onClick={() => void decide.run()}
            >
              {deciding?.approve ? t("approve") : t("decline")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {decide.error && <Alert tone="error">{decide.error}</Alert>}
          {deciding?.approve && (
            <SelectField label={t("priceList")} value={form.priceListId} onChange={(e) => setForm({ ...form, priceListId: e.target.value })} hint={active.length === 0 ? t("noPriceLists") : undefined}>
              {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </SelectField>
          )}
          <TextArea label={deciding?.approve ? `${t("messageToApplicant")} (${tc("optional")})` : t("reasonToApplicant")} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
        </div>
      </Dialog>
    </>
  );
}

function Customers() {
  const t = useTranslations("customers");
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "applications" ? "applications" : "customers";
  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} />
      <nav className="mb-6 flex gap-1 border-b border-slate-200">
        {(["customers", "applications"] as const).map((key) => (
          <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => router.replace(key === "customers" ? "?" : "?tab=applications")} className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-500 aria-[current=page]:border-brand-600 aria-[current=page]:text-brand-700">
            {t(`tabs.${key}`)}
          </button>
        ))}
      </nav>
      {tab === "customers" ? <CustomersTab /> : <ApplicationsTab />}
    </div>
  );
}

export default function CustomersPage() {
  return (
    <Suspense>
      <Customers />
    </Suspense>
  );
}
