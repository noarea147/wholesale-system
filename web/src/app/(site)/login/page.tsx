"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/form";
import { useApi } from "@/lib/api/client";
import { safeNext, withNext } from "@/lib/navigation";
import { useAction } from "@/lib/use-action";
import { PageTitle } from "@/components/ui/page-title";

function LoginForm() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const api = useApi();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { run, pending, error, fields } = useAction(() => api.auth.login({ email, password }));

  return (
    <>
    <PageTitle title={t("loginTitle")} />
    <AuthCard
      title={t("loginTitle")}
      subtitle={t("loginSubtitle")}
      footer={
        <>
          {t("noAccount")}{" "}
          <Link href={withNext("/register", next)} className="font-medium text-brand-600 hover:underline">
            {t("createOne")}
          </Link>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          if ((await run()).ok) router.replace(next);
        }}
      >
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label={tc("email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
        <TextField label={t("password")} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} />
        <div className="text-end text-sm">
          <Link href="/forgot-password" className="text-brand-600 hover:underline">
            {t("forgot")}
          </Link>
        </div>
        <Button type="submit" loading={pending} className="w-full">
          {t("loginTitle")}
        </Button>
      </form>
    </AuthCard>
    </>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
