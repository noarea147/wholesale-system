"use client";

import type { Category } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { SelectField, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

export default function CategoriesPage() {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { business, manage, base, can } = useBusiness();
  const queryClient = useQueryClient();
  const key = ["categories", business.id];
  const list = useQuery({ queryKey: key, queryFn: () => manage.categories.list() });
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [form, setForm] = useState({ name: "", parentId: "", position: "0" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const save = useAction(async () => {
    const body = { name: form.name, parentId: form.parentId || null, position: Number(form.position) || 0 };
    if (editing === "new") await manage.categories.create(body);
    else if (editing) await manage.categories.update(editing.id, body);
    setEditing(null);
    await refresh();
  });
  const remove = useAction(async (id: string) => {
    await manage.categories.delete(id);
    await refresh();
  });
  const open = (category: Category | "new") => {
    setForm(category === "new" ? { name: "", parentId: "", position: "0" } : { name: category.name, parentId: category.parentId ?? "", position: String(category.position) });
    setEditing(category);
  };

  const categories = list.data ?? [];
  const roots = categories.filter((c) => !c.parentId);
  const children = (id: string) => categories.filter((c) => c.parentId === id);
  const row = (c: Category, child = false) => (
    <li key={c.id} className={`flex items-center justify-between gap-3 py-2 ${child ? "ps-6" : ""}`}>
      <span className={child ? "text-slate-600" : "font-medium"}>{child ? "↳ " : ""}{c.name}</span>
      {can("MANAGER") && (
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => open(c)}>{tc("edit")}</Button>
          <Button size="sm" variant="ghost" onClick={() => confirm(t("deleteCategoryConfirm", { name: c.name })) && void remove.run(c.id)}>{tc("delete")}</Button>
        </span>
      )}
    </li>
  );

  return (
    <div className="max-w-2xl">
      <PageTitle title={t("categories")} />
      <Link href={`${base}/products`} className="text-sm text-slate-500 hover:text-slate-800"><Arrow back /> {t("title")}</Link>
      <PageHeader title={t("categories")} description={t("categoriesHint")} actions={can("MANAGER") && <Button onClick={() => open("new")}>{t("newCategory")}</Button>} />
      {remove.error && <div className="mb-4"><Alert tone="error">{remove.error}</Alert></div>}
      {list.isLoading ? (
        <Loading />
      ) : categories.length === 0 ? (
        <EmptyState title={t("noCategories")} />
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100">{roots.flatMap((root) => [row(root), ...children(root.id).map((c) => row(c, true))])}</ul>
        </Card>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? t("newCategory") : t("editCategory")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>{tc("cancel")}</Button>
            <Button loading={save.pending} onClick={() => void save.run()}>{tc("save")}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {save.error && <Alert tone="error">{save.error}</Alert>}
          <TextField label={t("name")} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={save.fields.name} />
          <SelectField label={t("parentCategory")} value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
            <option value="">{t("topLevel")}</option>
            {roots.filter((c) => editing === "new" || c.id !== editing?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <TextField label={t("position")} type="number" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} hint={t("positionHint")} />
        </div>
      </Dialog>
    </div>
  );
}
