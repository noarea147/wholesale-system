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

function RegisterForm() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const api = useApi();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "" });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  const { run, pending, error, fields } = useAction(() =>
    api.auth.register({ fullName: form.fullName, email: form.email, password: form.password, ...(form.phone ? { phone: form.phone } : {}) }),
  );

  return (
    <>
    <PageTitle title={t("registerTitle")} />
    <AuthCard
      title={t("registerTitle")}
      subtitle={t("registerSubtitle")}
      footer={
        <>
          {t("haveAccount")}{" "}
          <Link href={withNext("/login", next)} className="font-medium text-brand-600 hover:underline">
            {t("goToLogin")}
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
        <TextField label={t("fullName")} autoComplete="name" required value={form.fullName} onChange={set("fullName")} error={fields.fullName} />
        <TextField label={tc("email")} type="email" autoComplete="email" required value={form.email} onChange={set("email")} error={fields.email} />
        <TextField label={`${t("phone")} (${tc("optional")})`} type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} error={fields.phone} />
        <TextField label={t("password")} type="password" autoComplete="new-password" required minLength={10} hint={t("passwordHint")} value={form.password} onChange={set("password")} error={fields.password} />
        <Button type="submit" loading={pending} className="w-full">
          {t("registerTitle")}
        </Button>
      </form>
    </AuthCard>
    </>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
