"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { VariantPicker, type PickedVariant } from "@/components/dashboard/variant-picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState, Loading } from "@/components/ui/feedback";
import { SelectField, TextField } from "@/components/ui/form";
import { Card, PageHeader, Table, Td } from "@/components/ui/layout";
import { Price } from "@/components/ui/money";
import { MoneyField } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { useErrorMessage } from "@/lib/errors";
import { amountInput, parseAmount } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { Arrow } from "@/components/ui/arrow";

interface TierRow {
  minQuantity: string;
  unitPrice: string;
}

export default function PriceListPage() {
  const t = useTranslations("priceLists");
  const tc = useTranslations("common");
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const { priceListId } = useParams<{ priceListId: string }>();
  const { business, manage, base } = useBusiness();
  const key = ["price-list", priceListId];
  const list = useQuery({ queryKey: key, queryFn: () => manage.priceLists.get(priceListId) });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: key }), queryClient.invalidateQueries({ queryKey: ["price-lists", business.id] })]);

  const [editing, setEditing] = useState<{ variant: PickedVariant; rows: TierRow[] } | null>(null);
  const [local, setLocal] = useState<string>();
  const saveTiers = useAction(async (variantId: string, tiers: { minQuantity: number; unitPrice: number }[]) => {
    await manage.priceLists.setTiers(priceListId, variantId, tiers);
    setEditing(null);
    await refresh();
  });
  const [settings, setSettings] = useState<{ name: string; minimum: string; status: "ACTIVE" | "ARCHIVED" } | null>(null);
  const saveSettings = useAction(async () => {
    await manage.priceLists.update(priceListId, {
      name: settings!.name,
      status: settings!.status,
      minOrderAmount: settings!.minimum.trim() ? parseAmount(settings!.minimum, business.currency)! : null,
    });
    setSettings(null);
    await refresh();
  });

  if (list.error) return <Alert tone="error">{describe(list.error)}</Alert>;
  if (!list.data) return <Loading />;
  const p = list.data;
  const submitTiers = () => {
    const rows = editing!.rows.filter((r) => r.minQuantity.trim() || r.unitPrice.trim());
    const tiers = rows.map((r) => ({ minQuantity: Number(r.minQuantity), unitPrice: parseAmount(r.unitPrice, business.currency) }));
    if (tiers.some((tier) => !Number.isInteger(tier.minQuantity) || tier.minQuantity < 1 || tier.unitPrice === null)) return setLocal(t("invalidTiers"));
    setLocal(undefined);
    void saveTiers.run(editing!.variant.variantId, tiers as { minQuantity: number; unitPrice: number }[]);
  };

  return (
    <div className="space-y-6">
      <PageTitle title={p.name} />
      <Link href={`${base}/price-lists`} className="text-sm text-slate-500 hover:text-slate-800"><Arrow back /> {t("title")}</Link>
      <PageHeader
        title={p.name}
        description={p.minOrderAmount !== null ? <>{t("minimum")} <Price money={{ amount: p.minOrderAmount, currency: business.currency }} /></> : t("noMinimum")}
        actions={<Button variant="secondary" onClick={() => setSettings({ name: p.name, status: p.status, minimum: p.minOrderAmount === null ? "" : amountInput(p.minOrderAmount, business.currency) })}>{t("settings")}</Button>}
      />
      {saveTiers.error && <Alert tone="error">{saveTiers.error}</Alert>}
      <Card title={t("prices")}>
        <p className="mb-4 text-sm text-slate-500">{t("pricesHint")}</p>
        <div className="mb-4 max-w-md">
          <VariantPicker onPick={(variant) => setEditing({ variant, rows: [{ minQuantity: "1", unitPrice: "" }] })} exclude={p.entries.map((e) => e.variantId)} />
        </div>
        {p.entries.length === 0 ? (
          <EmptyState title={t("noEntries")} />
        ) : (
          <Table head={[t("item"), t("retail"), t("breaks"), ""]}>
            {p.entries.map((entry) => (
              <tr key={entry.variantId}>
                <Td>{entry.variantName} <span className="block text-xs text-slate-400">{entry.sku}</span></Td>
                <Td><Price money={entry.retailPrice} /></Td>
                <Td>
                  {entry.tiers.map((tier) => (
                    <span key={tier.minQuantity} className="me-3 inline-block whitespace-nowrap">{t("fromQty", { quantity: tier.minQuantity })} <Price money={tier.unitPrice} className="font-medium" /></span>
                  ))}
                </Td>
                <Td className="whitespace-nowrap">
                  <Button size="sm" variant="ghost" onClick={() => setEditing({ variant: { variantId: entry.variantId, label: entry.variantName, sku: entry.sku }, rows: entry.tiers.map((tier) => ({ minQuantity: String(tier.minQuantity), unitPrice: amountInput(tier.unitPrice.amount, business.currency) })) })}>{tc("edit")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => void saveTiers.run(entry.variantId, [])}>{t("removeItem")}</Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.variant.label}` : ""}
        footer={<><Button variant="ghost" onClick={() => setEditing(null)}>{tc("cancel")}</Button><Button loading={saveTiers.pending} onClick={submitTiers}>{tc("save")}</Button></>}
      >
        {editing && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">{t("tiersHint")}</p>
            {local && <Alert tone="error">{local}</Alert>}
            {editing.rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[8rem_1fr_auto] items-end gap-2">
                <TextField label={t("fromQuantity")} type="number" min={1} value={row.minQuantity} onChange={(e) => setEditing({ ...editing, rows: editing.rows.map((r, j) => (j === i ? { ...r, minQuantity: e.target.value } : r)) })} />
                <MoneyField label={t("unitPrice")} currency={business.currency} value={row.unitPrice} onChange={(e) => setEditing({ ...editing, rows: editing.rows.map((r, j) => (j === i ? { ...r, unitPrice: e.target.value } : r)) })} />
                <Button variant="ghost" onClick={() => setEditing({ ...editing, rows: editing.rows.filter((_, j) => j !== i) })} aria-label={t("removeBreak")}>✕</Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" onClick={() => setEditing({ ...editing, rows: [...editing.rows, { minQuantity: "", unitPrice: "" }] })}>{t("addBreak")}</Button>
          </div>
        )}
      </Dialog>

      <Dialog
        open={settings !== null}
        onClose={() => setSettings(null)}
        title={t("settings")}
        footer={<><Button variant="ghost" onClick={() => setSettings(null)}>{tc("cancel")}</Button><Button loading={saveSettings.pending} onClick={() => void saveSettings.run()}>{tc("save")}</Button></>}
      >
        {settings && (
          <div className="space-y-4">
            {saveSettings.error && <Alert tone="error">{saveSettings.error}</Alert>}
            <TextField label={t("name")} value={settings.name} onChange={(e) => setSettings({ ...settings, name: e.target.value })} />
            <MoneyField label={t("minimumOrder")} currency={business.currency} value={settings.minimum} onChange={(e) => setSettings({ ...settings, minimum: e.target.value })} hint={t("minimumHint")} />
            <SelectField label={tc("status")} value={settings.status} onChange={(e) => setSettings({ ...settings, status: e.target.value as "ACTIVE" | "ARCHIVED" })} hint={t("archiveHint")}>
              <option value="ACTIVE">{t("status.ACTIVE")}</option>
              <option value="ARCHIVED">{t("status.ARCHIVED")}</option>
            </SelectField>
          </div>
        )}
      </Dialog>
    </div>
  );
}
