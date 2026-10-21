"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/form";
import { useApi } from "@/lib/api/client";
import { useAction } from "@/lib/use-action";
import { PageTitle } from "@/components/ui/page-title";

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const api = useApi();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { run, pending, error, fields } = useAction(() => api.auth.forgotPassword(email));

  return (
    <AuthCard title={t("forgotTitle")} subtitle={t("forgotSubtitle")}>
      <PageTitle title={t("forgotTitle")} />
      {sent ? (
        <Alert tone="success">{t("forgotSent")}</Alert>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if ((await run()).ok) setSent(true);
          }}
        >
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label={tc("email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
          <Button type="submit" loading={pending} className="w-full">
            {t("sendLink")}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
