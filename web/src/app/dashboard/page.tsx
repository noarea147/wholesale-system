"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useApi } from "@/lib/api/client";

export default function MyBusinessesPage() {
  const t = useTranslations("dashboard");
  const tr = useTranslations("roles");
  const api = useApi();
  const list = useQuery({ queryKey: ["my-businesses"], queryFn: () => api.businesses.list() });

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8">
      <PageTitle title={t("myBusinesses")} />
      <PageHeader title={t("myBusinesses")} actions={<ButtonLink href="/dashboard/new">{t("newBusiness")}</ButtonLink>} />
      {list.isLoading ? (
        <Loading />
      ) : (list.data ?? []).length === 0 ? (
        <EmptyState title={t("noBusiness")} action={<ButtonLink href="/dashboard/new">{t("newBusiness")}</ButtonLink>}>
          {t("noBusinessHint")}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {list.data!.map((b) => (
            <li key={b.id}>
              <Link href={`/dashboard/${b.id}/orders`} className="block rounded-xl border border-slate-200 bg-white p-5 hover:shadow-md">
                <p className="font-semibold text-slate-900">{b.name}</p>
                <p className="mt-1 text-sm text-slate-500">/shops/{b.slug} · {b.currency}</p>
                <div className="mt-3 flex gap-2">
                  {b.myRole && <Badge>{tr(b.myRole)}</Badge>}
                  {b.status === "SUSPENDED" && <Badge tone="danger">{t("suspended")}</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
