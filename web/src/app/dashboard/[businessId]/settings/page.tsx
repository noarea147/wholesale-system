"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useBusiness } from "@/components/dashboard/business-context";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, SelectField, TextArea, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { MoneyField, parsePercent, percentInput } from "@/components/ui/money-field";
import { PageTitle } from "@/components/ui/page-title";
import { amountInput, parseAmount } from "@/lib/money";
import { useAction } from "@/lib/use-action";

export default function SettingsPage() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { business, manage } = useBusiness();
  const queryClient = useQueryClient();
  const currency = business.currency;
  const [form, setForm] = useState({
    name: business.name,
    deliveryEnabled: business.checkout.deliveryEnabled,
    pickupEnabled: business.checkout.pickupEnabled,
    deliveryFee: amountInput(business.checkout.deliveryFee.amount, currency),
    freeDeliveryThreshold: business.checkout.freeDeliveryThreshold ? amountInput(business.checkout.freeDeliveryThreshold.amount, currency) : "",
    timezone: business.dispatch.timezone,
    orderConfirmationMinutes: String(business.dispatch.orderConfirmationMinutes),
    legalName: business.invoicing.legalName ?? "",
    taxId: business.invoicing.taxId ?? "",
    legalAddress: business.invoicing.legalAddress ?? "",
    vatRate: percentInput(business.invoicing.vatRateBps),
    locale: business.invoicing.locale,
  });
  const [local, setLocal] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm({ ...form, [key]: event.target.type === "checkbox" ? (event.target as HTMLInputElement).checked : event.target.value });

  const save = useAction(async () => {
    const updated = await manage.update({
      name: form.name,
      deliveryEnabled: form.deliveryEnabled,
      pickupEnabled: form.pickupEnabled,
      deliveryFee: parseAmount(form.deliveryFee, currency)!,
      freeDeliveryThreshold: form.freeDeliveryThreshold.trim() ? parseAmount(form.freeDeliveryThreshold, currency)! : null,
      timezone: form.timezone,
      orderConfirmationMinutes: Number(form.orderConfirmationMinutes),
      legalName: form.legalName.trim() || null,
      taxId: form.taxId.trim() || null,
      legalAddress: form.legalAddress.trim() || null,
      vatRateBps: parsePercent(form.vatRate)!,
      locale: form.locale,
    });
    queryClient.setQueryData(["business", business.id], { ...updated, myRole: business.myRole });
  });

  const errors = { ...save.fields, ...local };
  return (
    <div className="max-w-3xl">
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} />
      <form
        className="space-y-6"
        onSubmit={async (event) => {
          event.preventDefault();
          const problems: Record<string, string> = {};
          if (parseAmount(form.deliveryFee, currency) === null) problems.deliveryFee = t("invalidAmount");
          if (form.freeDeliveryThreshold.trim() && parseAmount(form.freeDeliveryThreshold, currency) === null) problems.freeDeliveryThreshold = t("invalidAmount");
          if (parsePercent(form.vatRate) === null) problems.vatRateBps = t("invalidPercent");
          setLocal(problems);
          setSaved(false);
          if (Object.keys(problems).length === 0) setSaved((await save.run()).ok);
        }}
      >
        {save.error && <Alert tone="error">{save.error}</Alert>}
        {saved && <Alert tone="success">{tc("saved")}</Alert>}
        <Card title={t("general")}>
          <TextField label={t("name")} required value={form.name} onChange={set("name")} error={errors.name} hint={t("slugHint", { slug: business.slug })} />
        </Card>
        <Card title={t("checkout")}>
          <div className="space-y-4">
            <Checkbox label={t("deliveryEnabled")} checked={form.deliveryEnabled} onChange={set("deliveryEnabled")} />
            <Checkbox label={t("pickupEnabled")} checked={form.pickupEnabled} onChange={set("pickupEnabled")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <MoneyField label={t("deliveryFee")} currency={currency} value={form.deliveryFee} onChange={set("deliveryFee")} error={errors.deliveryFee} />
              <MoneyField label={t("freeDeliveryThreshold")} currency={currency} value={form.freeDeliveryThreshold} onChange={set("freeDeliveryThreshold")} error={errors.freeDeliveryThreshold} hint={t("freeDeliveryHint")} />
            </div>
          </div>
        </Card>
        <Card title={t("dispatch")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t("confirmMinutes")} type="number" min={1} max={1440} value={form.orderConfirmationMinutes} onChange={set("orderConfirmationMinutes")} error={errors.orderConfirmationMinutes} hint={t("confirmMinutesHint")} />
            <TextField label={t("timezone")} value={form.timezone} onChange={set("timezone")} error={errors.timezone} hint={t("timezoneHint")} />
          </div>
        </Card>
        <Card title={t("invoicing")}>
          <div className="space-y-4">
            <p className="text-sm text-slate-500">{t("invoicingHint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t("legalName")} value={form.legalName} onChange={set("legalName")} error={errors.legalName} />
              <TextField label={t("taxId")} value={form.taxId} onChange={set("taxId")} error={errors.taxId} />
            </div>
            <TextArea label={t("legalAddress")} value={form.legalAddress} onChange={set("legalAddress")} error={errors.legalAddress} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t("vatRate")} inputMode="decimal" value={form.vatRate} onChange={set("vatRate")} error={errors.vatRateBps} hint={t("vatRateHint")} className="max-w-32" />
              <SelectField label={t("documentLanguage")} value={form.locale} onChange={set("locale")} error={errors.locale} hint={t("documentLanguageHint")}>
                <option value="fr">Français</option>
                <option value="en">English</option>
              </SelectField>
            </div>
          </div>
        </Card>
        <Button type="submit" loading={save.pending}>{tc("save")}</Button>
      </form>
    </div>
  );
}
