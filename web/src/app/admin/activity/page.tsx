"use client";

import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuditTable } from "@/components/admin/audit-table";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";

const UUID = /^[0-9a-f-]{36}$/i;

function Activity() {
  const t = useTranslations("admin");
  const router = useRouter();
  const params = useSearchParams();
  const action = params.get("action") ?? "";
  const pick = (key: string) => (UUID.test(params.get(key) ?? "") ? params.get(key)! : undefined);
  const filters = {
    ...(/^[a-z_.]+$/.test(action) ? { action } : {}),
    ...(pick("businessId") ? { businessId: pick("businessId") } : {}),
    ...(pick("actorUserId") ? { actorUserId: pick("actorUserId") } : {}),
    ...(pick("targetId") ? { targetId: pick("targetId") } : {}),
  };
  return (
    <div>
      <PageTitle title={t("nav.activity")} />
      <PageHeader title={t("nav.activity")} description={t("activityHint")} />
      <input
        type="search"
        defaultValue={action}
        placeholder={t("filterAction")}
        aria-label={t("filterAction")}
        onChange={(e) => {
          const next = new URLSearchParams(params);
          const value = e.target.value.trim().toLowerCase();
          if (value) next.set("action", value);
          else next.delete("action");
          router.replace(`/admin/activity?${next}`);
        }}
        className={`${inputClass} mb-4 max-w-md`}
      />
      <AuditTable filters={filters} />
    </div>
  );
}

export default function AdminActivityPage() {
  return <Suspense><Activity /></Suspense>;
}
