"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { SelectField, TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { PageTitle } from "@/components/ui/page-title";
import { useApi, useSession } from "@/lib/api/client";
import { useAction } from "@/lib/use-action";

const CURRENCIES = ["TND", "EUR", "USD", "MAD", "DZD", "LYD", "XOF", "GBP"];
const TIME_ZONES = ["Africa/Tunis", "Africa/Algiers", "Africa/Casablanca", "Africa/Tripoli", "Africa/Cairo", "Africa/Dakar", "Europe/Paris", "Europe/London", "UTC"];

export default function NewBusinessPage() {
  const t = useTranslations("dashboard");
  const ta = useTranslations("account");
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const [form, setForm] = useState({ name: "", currency: "TND", timezone: "Africa/Tunis" });
  const create = useAction(() => api.businesses.create(form));
  const resend = useAction(() => api.auth.resendVerificationEmail());
  const [sent, setSent] = useState(false);

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-8">
      <PageTitle title={t("newBusiness")} />
      <PageHeader title={t("newBusiness")} description={t("newBusinessHint")} />
      {!user?.emailVerified ? (
        <Alert tone="warning" title={ta("unverifiedTitle")}>
          <p>{t("verifyToCreate")}</p>
          {sent ? (
            <p className="mt-2 font-medium">{ta("verificationSent")}</p>
          ) : (
            <Button className="mt-3" size="sm" variant="secondary" loading={resend.pending} onClick={async () => setSent((await resend.run()).ok)}>
              {ta("resend")}
            </Button>
          )}
        </Alert>
      ) : (
        <Card>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const result = await create.run();
              if (result.ok) {
                await queryClient.invalidateQueries({ queryKey: ["my-businesses"] });
                router.push(`/dashboard/${result.value.id}/locations?welcome=1`);
              }
            }}
          >
            {create.error && <Alert tone="error">{create.error}</Alert>}
            <TextField label={t("businessName")} required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={create.fields.name} hint={t("businessNameHint")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label={t("currency")} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} hint={t("currencyHint")}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </SelectField>
              <SelectField label={t("timezone")} value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                {TIME_ZONES.map((z) => <option key={z}>{z}</option>)}
              </SelectField>
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={create.pending}>{t("createBusiness")}</Button>
              <ButtonLink href="/dashboard" variant="ghost">{t("cancel")}</ButtonLink>
            </div>
          </form>
        </Card>
      )}
    </main>
  );
}
