"use client";

import type { CatalogImportResult } from "@commerce/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { CsvImportDialog } from "@/components/dashboard/csv-import-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Badge, EmptyState, Loading } from "@/components/ui/feedback";
import { inputClass } from "@/components/ui/form";
import { PageHeader, Table, Td } from "@/components/ui/layout";
import { LoadMore } from "@/components/ui/load-more";
import { Price } from "@/components/ui/money";
import { PageTitle } from "@/components/ui/page-title";
import { saveFile } from "@/lib/download";
import { useErrorMessage } from "@/lib/errors";
import { usePaged } from "@/lib/use-paged";
import { useAction } from "@/lib/use-action";

const STATUS_TONE = { ACTIVE: "success", DRAFT: "warning", ARCHIVED: "neutral" } as const;

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("catalog");
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  return (
    <CsvImportDialog<CatalogImportResult>
      open={open}
      onClose={onClose}
      title={t("importTitle")}
      hint={t("importHint")}
      send={(csv, dryRun) => manage.catalogCsv.import(csv, { dryRun })}
      onImported={() => queryClient.invalidateQueries({ queryKey: ["products", business.id] })}
      summary={(result) =>
        t("importSummary", {
          productsCreated: result.products.created,
          productsUpdated: result.products.updated,
          variantsCreated: result.variants.created,
          variantsUpdated: result.variants.updated,
        })
      }
    />
  );
}

export default function ProductsPage() {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const describe = useErrorMessage();
  const { business, manage, base, can } = useBusiness();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | "ACTIVE" | "DRAFT" | "ARCHIVED">("");
  const [categoryId, setCategoryId] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const categories = useQuery({ queryKey: ["categories", business.id], queryFn: () => manage.categories.list() });
  const products = usePaged(["products", business.id, q, status, categoryId], (cursor) =>
    manage.products.list({ cursor, limit: 50, ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}), ...(categoryId ? { categoryId } : {}) }),
  );
  const exportCsv = useAction(async () => saveFile(await manage.catalogCsv.export(), `${business.slug}-catalog.csv`));

  return (
    <div>
      <PageTitle title={t("title")} />
      <PageHeader
        title={t("title")}
        actions={
          <>
            <ButtonLink href={`${base}/products/categories`} variant="secondary">{t("categories")}</ButtonLink>
            <ButtonLink href={`${base}/products/vehicles`} variant="secondary">{t("vehicles")}</ButtonLink>
            <Button variant="secondary" loading={exportCsv.pending} onClick={() => void exportCsv.run()}>{t("export")}</Button>
            {can("MANAGER") && <Button variant="secondary" onClick={() => setImportOpen(true)}>{t("import")}</Button>}
            {can("MANAGER") && <ButtonLink href={`${base}/products/new`}>{t("new")}</ButtonLink>}
          </>
        }
      />
      {exportCsv.error && <div className="mb-4"><Alert tone="error">{exportCsv.error}</Alert></div>}
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <input type="search" placeholder={t("search")} aria-label={tc("search")} value={q} onChange={(e) => setQ(e.target.value)} className={inputClass} />
        <select aria-label={tc("status")} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={inputClass}>
          <option value="">{t("allStatuses")}</option>
          <option value="ACTIVE">{t("status.ACTIVE")}</option>
          <option value="DRAFT">{t("status.DRAFT")}</option>
          <option value="ARCHIVED">{t("status.ARCHIVED")}</option>
        </select>
        <select aria-label={t("category")} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
          <option value="">{t("allCategories")}</option>
          {(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {products.error ? (
        <Alert tone="error">{describe(products.error)}</Alert>
      ) : products.isLoading ? (
        <Loading />
      ) : products.items.length === 0 ? (
        <EmptyState title={t("empty")} action={can("MANAGER") && <ButtonLink href={`${base}/products/new`}>{t("new")}</ButtonLink>}>{t("emptyHint")}</EmptyState>
      ) : (
        <Table head={["", t("product"), t("options"), t("price"), tc("status")]}>
          {products.items.map((p) => {
            const prices = p.variants.map((v) => v.price.amount);
            return (
              <tr key={p.id} className="hover:bg-slate-50">
                <Td className="w-14">
                  <div className="size-10 overflow-hidden rounded bg-slate-100">{p.images[0] && <img src={p.images[0].thumbnailUrl} alt="" className="size-full object-cover" />}</div>
                </Td>
                <Td><Link href={`${base}/products/${p.id}`} className="font-medium text-slate-900 hover:underline">{p.name}</Link></Td>
                <Td className="text-slate-600">{p.variants.map((v) => v.name).join(", ")}</Td>
                <Td className="whitespace-nowrap">
                  {prices.length > 0 && (
                    <>
                      <Price money={{ amount: Math.min(...prices), currency: business.currency }} />
                      {Math.max(...prices) !== Math.min(...prices) && <> – <Price money={{ amount: Math.max(...prices), currency: business.currency }} /></>}
                    </>
                  )}
                </Td>
                <Td><Badge tone={STATUS_TONE[p.status]}>{t(`status.${p.status}`)}</Badge></Td>
              </tr>
            );
          })}
        </Table>
      )}
      <LoadMore query={products} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
