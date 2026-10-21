"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/form";
import { useApi } from "@/lib/api/client";
import { useAction } from "@/lib/use-action";
import { PageTitle } from "@/components/ui/page-title";

function ResetForm() {
  const t = useTranslations("auth");
  const api = useApi();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const { run, pending, error, fields } = useAction(() => api.auth.resetPassword({ token, password }));

  if (!token) return <AuthCard title={t("resetTitle")}><Alert tone="error">{t("missingToken")}</Alert></AuthCard>;
  return (
    <AuthCard title={t("resetTitle")}>
      <PageTitle title={t("resetTitle")} />
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">{t("resetDone")}</Alert>
          <ButtonLink href="/login" className="w-full">
            {t("goToLogin")}
          </ButtonLink>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if ((await run()).ok) setDone(true);
          }}
        >
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label={t("newPassword")} type="password" autoComplete="new-password" minLength={10} required hint={t("passwordHint")} value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} />
          <Button type="submit" loading={pending} className="w-full">
            {t("resetSubmit")}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
