"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { SelectField, TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { MoneyField } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { parseAmount } from "@/lib/money";
import { useAction } from "@/lib/use-action";

interface Row {
  name: string;
  sku: string;
  price: string;
}

export default function NewProductPage() {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { business, manage, base } = useBusiness();
  const router = useRouter();
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ["categories", business.id], queryFn: () => manage.categories.list() });
  const [form, setForm] = useState({ name: "", description: "", categoryId: "" });
  const [rows, setRows] = useState<Row[]>([{ name: "", sku: "", price: "" }]);
  const [local, setLocal] = useState<string | null>(null);
  const create = useAction(() =>
    manage.products.create({
      name: form.name,
      description: form.description,
      categoryId: form.categoryId || null,
      variants: rows.map((r) => ({ name: r.name, sku: r.sku, price: parseAmount(r.price, business.currency)! })),
    }),
  );
  const setRow = (i: number, key: keyof Row, value: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));

  return (
    <div className="max-w-3xl">
      <PageTitle title={t("new")} />
      <PageHeader title={t("new")} description={t("newHint")} />
      <form
        className="space-y-6"
        onSubmit={async (event) => {
          event.preventDefault();
          if (rows.some((r) => parseAmount(r.price, business.currency) === null)) return setLocal(t("invalidPrice"));
          setLocal(null);
          const result = await create.run();
          if (result.ok) {
            await queryClient.invalidateQueries({ queryKey: ["products", business.id] });
            router.push(`${base}/products/${result.value.id}`);
          }
        }}
      >
        {(local ?? create.error) && <Alert tone="error">{local ?? create.error}</Alert>}
        <Card title={t("details")}>
          <div className="space-y-4">
            <TextField label={t("name")} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={create.fields.name} />
            <TextArea label={t("description")} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} error={create.fields.description} />
            <SelectField label={t("category")} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">{tc("none")}</option>
              {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
          </div>
        </Card>
        <Card title={t("options")} actions={<Button size="sm" variant="secondary" onClick={() => setRows([...rows, { name: "", sku: "", price: "" }])}>{t("addOption")}</Button>}>
          <p className="mb-4 text-sm text-slate-500">{t("optionsHint")}</p>
          <div className="space-y-4">
            {rows.map((row, i) => (
              <div key={i} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
                <TextField label={t("optionName")} placeholder="1 L" required value={row.name} onChange={(e) => setRow(i, "name", e.target.value)} error={create.fields[`variants.${i}.name`]} />
                <TextField label={t("sku")} required value={row.sku} onChange={(e) => setRow(i, "sku", e.target.value)} error={create.fields[`variants.${i}.sku`]} />
                <MoneyField label={t("price")} currency={business.currency} required value={row.price} onChange={(e) => setRow(i, "price", e.target.value)} />
                {rows.length > 1 && <Button variant="ghost" size="sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>{t("removeOption")}</Button>}
              </div>
            ))}
          </div>
        </Card>
        <Button type="submit" loading={create.pending}>{t("createDraft")}</Button>
      </form>
    </div>
  );
}
