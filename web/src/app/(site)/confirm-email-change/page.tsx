"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";
import { LinkAction } from "@/components/auth/link-action";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { useApi } from "@/lib/api/client";

function Confirm() {
  const t = useTranslations("auth");
  const api = useApi();
  const action = useCallback((token: string) => api.auth.confirmEmailChange(token), [api]);
  return (
    <LinkAction
      title={t("changeTitle")}
      token={useSearchParams().get("token")}
      action={action}
      working={t("changing")}
      done={
        <div className="space-y-4">
          <Alert tone="success">{t("changed")}</Alert>
          <ButtonLink href="/login" className="w-full">
            {t("goToLogin")}
          </ButtonLink>
        </div>
      }
    />
  );
}

export default function ConfirmEmailChangePage() {
  return (
    <Suspense>
      <Confirm />
    </Suspense>
  );
}
