"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { MoneyField } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { parseAmount } from "@/lib/money";
import { useAction } from "@/lib/use-action";

export default function PriceListsPage() {
  const t = useTranslations("priceLists");
  const tc = useTranslations("common");
  const { business, manage, base } = useBusiness();
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["price-lists", business.id], queryFn: () => manage.priceLists.list() });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", minimum: "" });
  const [local, setLocal] = useState<string>();
  const create = useAction(async () => {
    const created = await manage.priceLists.create({ name: form.name, minOrderAmount: form.minimum.trim() ? parseAmount(form.minimum, business.currency)! : null });
    await queryClient.invalidateQueries({ queryKey: ["price-lists", business.id] });
    router.push(`${base}/price-lists/${created.id}`);
  });
  return (
    <div className="max-w-3xl">
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={t("subtitle")} actions={<Button onClick={() => setCreating(true)}>{t("new")}</Button>} />
      {list.isLoading ? (
        <Loading />
      ) : (list.data ?? []).length === 0 ? (
        <EmptyState title={t("empty")}>{t("emptyHint")}</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {list.data!.map((p) => (
            <li key={p.id}>
              <Link href={`${base}/price-lists/${p.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-slate-50">
                <span className="font-medium">{p.name}</span>
                <span className="flex items-center gap-3 text-sm text-slate-500">
                  {p.minOrderAmount !== null && <>{t("minimum")} <Price money={{ amount: p.minOrderAmount, currency: business.currency }} /></>}
                  <Badge tone={p.status === "ACTIVE" ? "success" : "neutral"}>{t(`status.${p.status}`)}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title={t("new")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>{tc("cancel")}</Button>
            <Button
              loading={create.pending}
              onClick={() => {
                if (form.minimum.trim() && parseAmount(form.minimum, business.currency) === null) return setLocal(t("invalidAmount"));
                setLocal(undefined);
                void create.run();
              }}
            >
              {tc("create")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {create.error && <Alert tone="error">{create.error}</Alert>}
          <TextField label={t("name")} placeholder={t("namePlaceholder")} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={create.fields.name} />
          <MoneyField label={`${t("minimumOrder")} (${tc("optional")})`} currency={business.currency} value={form.minimum} onChange={(e) => setForm({ ...form, minimum: e.target.value })} error={local} hint={t("minimumHint")} />
        </div>
      </Dialog>
    </div>
  );
}
