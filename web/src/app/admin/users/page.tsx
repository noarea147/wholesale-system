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

function Users() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const format = useFormatter();
  const api = useApi();
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const status = (params.get("status") ?? "") as "" | "ACTIVE" | "SUSPENDED" | "DELETED";
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/admin/users?${next}`);
  };
  const list = usePaged(["admin-users", q, status], (cursor) => api.admin.users.list({ cursor, limit: 50, ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) }));
  return (
    <div>
      <PageTitle title={t("nav.users")} />
      <PageHeader
        title={t("nav.users")}
        actions={
          <select aria-label={tc("status")} value={status} onChange={(e) => setFilter("status", e.target.value)} className={compactInputClass}>
            <option value="">{tc("all")}</option>
            {(["ACTIVE", "SUSPENDED", "DELETED"] as const).map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
        }
      />
      <input type="search" defaultValue={q} placeholder={t("searchUsers")} aria-label={t("searchUsers")} onChange={(e) => setFilter("q", e.target.value)} className={`${inputClass} mb-4 max-w-md`} />
      {list.isLoading ? <Loading /> : list.items.length === 0 ? <EmptyState title={t("noResults")} /> : (
        <Table head={[tc("name"), tc("email"), t("businessesColumn"), t("created"), tc("status")]}>
          {list.items.map((u) => (
            <tr key={u.id}>
              <Td>
                <Link href={`/admin/users/${u.id}`} className="font-medium text-brand-700 hover:underline">{u.fullName}</Link>{" "}
                {u.platformRole === "ADMIN" && <Badge tone="brand">{t("adminBadge")}</Badge>}
              </Td>
              <Td className="text-slate-600">{u.email}{!u.emailVerified && <span className="block text-xs text-amber-700">{t("unverified")}</span>}</Td>
              <Td className="tabular-nums">{u.businesses}</Td>
              <Td className="text-slate-500">{format.dateTime(new Date(u.createdAt), { dateStyle: "medium" })}</Td>
              <Td><Badge tone={u.status === "ACTIVE" ? "success" : "danger"}>{t(`status.${u.status}`)}</Badge></Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore query={list} />
    </div>
  );
}

export default function AdminUsersPage() {
  return <Suspense><Users /></Suspense>;
}
