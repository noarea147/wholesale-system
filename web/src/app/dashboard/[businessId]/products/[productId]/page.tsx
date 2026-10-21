"use client";

import type { Product } from "@commerce/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, Loading } from "@/components/ui/feedback";
import { SelectField, TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader, Table, Td } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { MoneyField, parsePercent, percentInput } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";
import { amountInput, parseAmount } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

type Variant = Product["variants"][number];
const STATUS_TONE = { ACTIVE: "success", DRAFT: "warning", ARCHIVED: "neutral" } as const;

function DetailsForm({ product, onSaved }: { product: Product; onSaved: (p: Product) => void }) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { business, manage, can } = useBusiness();
  const categories = useQuery({ queryKey: ["categories", business.id], queryFn: () => manage.categories.list() });
  const [form, setForm] = useState({
    name: product.name,
    slug: product.slug,
    description: product.description,
    categoryId: product.categoryId ?? "",
    vat: product.vatRateBps === null ? "" : percentInput(product.vatRateBps),
  });
  const [saved, setSaved] = useState(false);
  const [vatError, setVatError] = useState<string>();
  const save = useAction(async () =>
    onSaved(
      await manage.products.update(product.id, {
        name: form.name,
        slug: form.slug,
        description: form.description,
        categoryId: form.categoryId || null,
        vatRateBps: form.vat.trim() ? parsePercent(form.vat)! : null,
      }),
    ),
  );
  const readOnly = !can("MANAGER");
  return (
    <Card title={t("details")}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (form.vat.trim() && parsePercent(form.vat) === null) return setVatError(t("invalidPercent"));
          setVatError(undefined);
          setSaved((await save.run()).ok);
        }}
      >
        {save.error && <Alert tone="error">{save.error}</Alert>}
        {saved && <Alert tone="success">{tc("saved")}</Alert>}
        <fieldset disabled={readOnly} className="space-y-4">
          <TextField label={t("name")} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={save.fields.name} />
          <TextField label={t("slug")} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} error={save.fields.slug} hint={`/shops/${business.slug}/products/${form.slug}`} />
          <TextArea label={t("description")} rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} error={save.fields.description} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={t("category")} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">{tc("none")}</option>
              {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
            <TextField label={t("vatOverride")} inputMode="decimal" placeholder={percentInput(business.invoicing.vatRateBps)} value={form.vat} onChange={(e) => setForm({ ...form, vat: e.target.value })} error={vatError} hint={t("vatOverrideHint")} />
          </div>
          {!readOnly && <Button type="submit" loading={save.pending}>{tc("save")}</Button>}
        </fieldset>
      </form>
    </Card>
  );
}

function VariantDialog({ product, variant, onClose, onSaved }: { product: Product; variant: Variant | "new" | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { business, manage } = useBusiness();
  const existing = variant && variant !== "new" ? variant : null;
  const [form, setForm] = useState(() => ({
    name: existing?.name ?? "",
    sku: existing?.sku ?? "",
    price: existing ? amountInput(existing.price.amount, business.currency) : "",
    compareAtPrice: existing?.compareAtPrice ? amountInput(existing.compareAtPrice.amount, business.currency) : "",
    minOrderQuantity: String(existing?.minOrderQuantity ?? 1),
    reorderLevel: existing?.reorderLevel === null || existing?.reorderLevel === undefined ? "" : String(existing.reorderLevel),
    status: existing?.status ?? "ACTIVE",
  }));
  const [local, setLocal] = useState<string | null>(null);
  const save = useAction(async () => {
    const body = {
      name: form.name,
      sku: form.sku,
      price: parseAmount(form.price, business.currency)!,
      compareAtPrice: form.compareAtPrice.trim() ? parseAmount(form.compareAtPrice, business.currency)! : null,
      minOrderQuantity: Number(form.minOrderQuantity),
      reorderLevel: form.reorderLevel.trim() ? Number(form.reorderLevel) : null,
    };
    if (existing) await manage.products.updateVariant(product.id, existing.id, { ...body, status: form.status });
    else await manage.products.addVariant(product.id, body);
    onSaved();
  });
  return (
    <Dialog
      open={variant !== null}
      onClose={onClose}
      title={existing ? t("editOption", { name: existing.name }) : t("addOption")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tc("cancel")}</Button>
          <Button
            loading={save.pending}
            onClick={async () => {
              const bad = parseAmount(form.price, business.currency) === null || (form.compareAtPrice.trim() && parseAmount(form.compareAtPrice, business.currency) === null);
              if (bad) return setLocal(t("invalidPrice"));
              setLocal(null);
              await save.run();
            }}
          >
            {tc("save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {(local ?? save.error) && <Alert tone="error">{local ?? save.error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("optionName")} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={save.fields.name} />
          <TextField label={t("sku")} required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} error={save.fields.sku} />
          <MoneyField label={t("price")} currency={business.currency} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          <MoneyField label={t("compareAt")} currency={business.currency} value={form.compareAtPrice} onChange={(e) => setForm({ ...form, compareAtPrice: e.target.value })} hint={t("compareAtHint")} />
          <TextField label={t("minQuantity")} type="number" min={1} value={form.minOrderQuantity} onChange={(e) => setForm({ ...form, minOrderQuantity: e.target.value })} error={save.fields.minOrderQuantity} />
          <TextField
            label={`${t("reorderLevel")} (${tc("optional")})`}
            type="number"
            min={0}
            value={form.reorderLevel}
            onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })}
            error={save.fields.reorderLevel}
            hint={t("reorderLevelHint")}
          />
          {existing && (
            <SelectField label={tc("status")} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "ACTIVE" | "ARCHIVED" })}>
              <option value="ACTIVE">{t("variantStatus.ACTIVE")}</option>
              <option value="ARCHIVED">{t("variantStatus.ARCHIVED")}</option>
            </SelectField>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Images({ product, onChanged }: { product: Product; onChanged: (p: Product) => void }) {
  const t = useTranslations("catalog");
  const { manage, can } = useBusiness();
  const fileInput = useRef<HTMLInputElement>(null);
  const images = product.images.map((i) => ({ uploadId: i.uploadId, alt: i.alt }));
  const setImages = useAction(async (next: { uploadId: string; alt?: string }[]) => onChanged(await manage.products.setImages(product.id, next)));
  const upload = useAction(async (files: File[]) => {
    const added = [];
    for (const file of files) added.push(await manage.uploadImage(file, file.type));
    onChanged(await manage.products.setImages(product.id, [...images, ...added.map((u) => ({ uploadId: u.id, alt: product.name }))]));
  });
  const move = (from: number, to: number) => {
    const next = [...images];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    void setImages.run(next);
  };
  const editable = can("MANAGER");
  return (
    <Card
      title={t("images")}
      actions={
        editable && (
          <>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void upload.run(files); }} />
            <Button size="sm" variant="secondary" loading={upload.pending} onClick={() => fileInput.current?.click()}>{t("addImages")}</Button>
          </>
        )
      }
    >
      {(upload.error ?? setImages.error) && <div className="mb-4"><Alert tone="error">{upload.error ?? setImages.error}</Alert></div>}
      {product.images.length === 0 ? (
        <p className="text-sm text-slate-500">{t("noImages")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {product.images.map((image, i) => (
            <li key={image.uploadId} className="overflow-hidden rounded-lg border border-slate-200">
              <img src={image.thumbnailUrl} alt={image.alt} className="aspect-square w-full object-cover" />
              {editable && (
                <div className="flex justify-between gap-1 p-1">
                  <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={t("moveLeft")}><Arrow back /></Button>
                  <Button size="sm" variant="ghost" onClick={() => void setImages.run(images.filter((_, j) => j !== i))}>{t("removeImage")}</Button>
                  <Button size="sm" variant="ghost" disabled={i === product.images.length - 1} onClick={() => move(i, i + 1)} aria-label={t("moveRight")}><Arrow /></Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && <p className="mt-3 text-xs text-slate-500">{t("imagesHint")}</p>}
    </Card>
  );
}

export default function ProductEditorPage() {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const describe = useErrorMessage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { productId } = useParams<{ productId: string }>();
  const { business, manage, base, can } = useBusiness();
  const key = ["product", business.id, productId];
  const product = useQuery({ queryKey: key, queryFn: () => manage.products.get(productId) });
  const [editing, setEditing] = useState<Variant | "new" | null>(null);
  const stock = useQueries({
    queries: (product.data?.variants ?? []).map((v) => ({ queryKey: ["variant-stock", business.id, v.id], queryFn: () => manage.stock.ofVariant(v.id) })),
  });
  const update = (p: Product) => {
    queryClient.setQueryData(key, p);
    void queryClient.invalidateQueries({ queryKey: ["products", business.id] });
  };
  const setStatus = useAction(async (status: Product["status"]) => update(await manage.products.update(productId, { status })));
  const remove = useAction(async () => {
    await manage.products.delete(productId);
    await queryClient.invalidateQueries({ queryKey: ["products", business.id] });
    router.push(`${base}/products`);
  });

  if (product.error) return <Alert tone="error">{describe(product.error)}</Alert>;
  if (!product.data) return <Loading />;
  const p = product.data;
  const manager = can("MANAGER");
  return (
    <div className="space-y-6">
      <PageTitle title={p.name} />
      <Link href={`${base}/products`} className="text-sm text-slate-500 hover:text-slate-800"><Arrow back /> {t("title")}</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{p.name} <Badge tone={STATUS_TONE[p.status]}>{t(`status.${p.status}`)}</Badge></span>}
        actions={
          manager && (
            <>
              {p.status !== "ACTIVE" && <Button loading={setStatus.pending} onClick={() => void setStatus.run("ACTIVE")}>{t("publish")}</Button>}
              {p.status === "ACTIVE" && <Button variant="secondary" loading={setStatus.pending} onClick={() => void setStatus.run("DRAFT")}>{t("unpublish")}</Button>}
              {p.status !== "ARCHIVED" && <Button variant="ghost" onClick={() => void setStatus.run("ARCHIVED")}>{t("archive")}</Button>}
              {p.status === "DRAFT" && <Button variant="danger" loading={remove.pending} onClick={() => confirm(t("deleteConfirm")) && void remove.run()}>{tc("delete")}</Button>}
              {p.status === "ACTIVE" && <a href={`/shops/${business.slug}/products/${p.slug}`} target="_blank" rel="noreferrer" className="self-center text-sm text-brand-600 hover:underline">{t("viewInShop")} ↗</a>}
            </>
          )
        }
      />
      {(setStatus.error ?? remove.error) && <Alert tone="error">{setStatus.error ?? remove.error}</Alert>}
      <div className="grid gap-6 xl:grid-cols-2">
        <DetailsForm key={p.updatedAt} product={p} onSaved={update} />
        <div className="space-y-6">
          <Images product={p} onChanged={update} />
        </div>
      </div>
      <Card title={t("options")} actions={manager && <Button size="sm" variant="secondary" onClick={() => setEditing("new")}>{t("addOption")}</Button>}>
        <Table head={[t("optionName"), t("sku"), t("price"), t("minQuantity"), t("available"), tc("status"), ""]}>
          {p.variants.map((v, i) => {
            const s = stock[i]?.data;
            return (
              <tr key={v.id}>
                <Td className="font-medium">{v.name}</Td>
                <Td className="text-slate-600">{v.sku}</Td>
                <Td className="whitespace-nowrap">
                  <Price money={v.price} />
                  {v.compareAtPrice && <span className="ms-2 text-slate-400 line-through"><Price money={v.compareAtPrice} /></span>}
                </Td>
                <Td>{v.minOrderQuantity}</Td>
                <Td>
                  {s ? (
                    <span title={s.locations.map((l) => `${l.location.name}: ${l.available}`).join("\n")}>{s.total.available}</span>
                  ) : "…"}
                </Td>
                <Td><Badge tone={v.status === "ACTIVE" ? "success" : "neutral"}>{t(`variantStatus.${v.status}`)}</Badge></Td>
                <Td>{manager && <Button size="sm" variant="ghost" onClick={() => setEditing(v)}>{tc("edit")}</Button>}</Td>
              </tr>
            );
          })}
        </Table>
        <p className="mt-3 text-xs text-slate-500">
          {t("stockHint")} <Link href={`${base}/stock`} className="text-brand-600 hover:underline">{t("manageStock")}</Link>
        </p>
      </Card>
      {editing !== null && (
        <VariantDialog
          product={p}
          variant={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await queryClient.invalidateQueries({ queryKey: key });
          }}
        />
      )}
    </div>
  );
}
