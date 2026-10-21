"use client";

import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { compactInputClass, inputClass } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";
import { usePaged } from "@/lib/use-paged";

function Businesses() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const format = useFormatter();
  const api = useApi();
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const status = (params.get("status") ?? "") as "" | "ACTIVE" | "SUSPENDED";
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/admin/businesses?${next}`);
  };
  const list = usePaged(["admin-businesses", q, status], (cursor) => api.admin.businesses.list({ cursor, limit: 50, ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) }));
  return (
    <div>
      <PageTitle title={t("nav.businesses")} />
      <PageHeader
        title={t("nav.businesses")}
        actions={
          <select aria-label={tc("status")} value={status} onChange={(e) => setFilter("status", e.target.value)} className={compactInputClass}>
            <option value="">{tc("all")}</option>
            <option value="ACTIVE">{t("status.ACTIVE")}</option>
            <option value="SUSPENDED">{t("status.SUSPENDED")}</option>
          </select>
        }
      />
      <input type="search" defaultValue={q} placeholder={t("searchBusinesses")} aria-label={t("searchBusinesses")} onChange={(e) => setFilter("q", e.target.value)} className={`${inputClass} mb-4 max-w-md`} />
      {list.isLoading ? <Loading /> : list.items.length === 0 ? <EmptyState title={t("noResults")} /> : (
        <Table head={[tc("name"), t("members"), t("ordersColumn"), t("created"), tc("status")]}>
          {list.items.map((b) => (
            <tr key={b.id}>
              <Td><Link href={`/admin/businesses/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.name}</Link><span className="block text-xs text-slate-500">/shops/{b.slug}</span></Td>
              <Td className="tabular-nums">{b.members}</Td>
              <Td className="tabular-nums">{b.orders}</Td>
              <Td className="text-slate-500">{format.dateTime(new Date(b.createdAt), { dateStyle: "medium" })}</Td>
              <Td><Badge tone={b.status === "ACTIVE" ? "success" : "danger"}>{t(`status.${b.status}`)}</Badge></Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={list} />
    </div>
  );
}

export default function AdminBusinessesPage() {
  return <Suspense><Businesses /></Suspense>;
}
