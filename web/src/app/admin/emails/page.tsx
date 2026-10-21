"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { compactInputClass, inputClass } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";

const TONE = { PENDING: "warning", SENT: "success", FAILED: "danger" } as const;

function Emails() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const format = useFormatter();
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const status = (["PENDING", "SENT", "FAILED"].includes(params.get("status") ?? "") ? params.get("status") : "") as "" | "PENDING" | "SENT" | "FAILED";
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/admin/emails?${next}`);
  };
  const list = usePaged(["admin-emails", q, status], (cursor) => api.admin.emails.list({ cursor, limit: 50, ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) }));
  const retry = useAction(async (id: string) => {
    await api.admin.emails.retry(id);
    await queryClient.invalidateQueries({ queryKey: ["admin-emails"] });
  });
  return (
    <div>
      <PageTitle title={t("nav.emails")} />
      <PageHeader
        title={t("nav.emails")}
        description={t("emailsHint")}
        actions={
          <select aria-label={tc("status")} value={status} onChange={(e) => setFilter("status", e.target.value)} className={compactInputClass}>
            <option value="">{tc("all")}</option>
            {(["PENDING", "SENT", "FAILED"] as const).map((s) => <option key={s} value={s}>{t(`emailStatus.${s}`)}</option>)}
          </select>
        }
      />
      <input type="search" defaultValue={q} placeholder={t("searchEmails")} aria-label={t("searchEmails")} onChange={(e) => setFilter("q", e.target.value)} className={`${inputClass} mb-4 max-w-md`} />
      {retry.error && <div className="mb-4"><Alert tone="error">{retry.error}</Alert></div>}
      {list.isLoading ? <Loading /> : list.items.length === 0 ? <EmptyState title={t("noResults")} /> : (
        <Table head={[t("recipient"), t("subject"), tc("status"), t("attempts"), tc("date"), ""]}>
          {list.items.map((m) => (
            <tr key={m.id}>
              <Td className="text-slate-700">{m.to}</Td>
              <Td className="max-w-sm">{m.subject}{m.lastError && <span className="block text-xs text-red-700">{m.lastError}</span>}</Td>
              <Td><Badge tone={TONE[m.status]}>{t(`emailStatus.${m.status}`)}</Badge></Td>
              <Td className="tabular-nums">{m.attempts}</Td>
              <Td className="whitespace-nowrap text-slate-500">{format.dateTime(new Date(m.sentAt ?? m.createdAt), { dateStyle: "short", timeStyle: "short" })}</Td>
              <Td>{m.status === "PENDING" && <Button size="sm" variant="ghost" loading={retry.pending} onClick={() => void retry.run(m.id)}>{t("retryNow")}</Button>}</Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={list} />
    </div>
  );
}

export default function AdminEmailsPage() {
  return <Suspense><Emails /></Suspense>;
}
