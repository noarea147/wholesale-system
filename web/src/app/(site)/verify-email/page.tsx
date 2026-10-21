"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { LinkAction } from "@/components/auth/link-action";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { useApi, useSession } from "@/lib/api/client";

function Verify() {
  const t = useTranslations("auth");
  const api = useApi();
  const { reload, status } = useSession();
  const [verified, setVerified] = useState(false);
  const action = useCallback(async (token: string) => {
    await api.auth.verifyEmail(token);
    setVerified(true);
  }, [api]);
  // The page may open before the session is restored: refresh the profile once both are done,
  // whichever finishes first, so "verify your email" disappears everywhere.
  useEffect(() => {
    if (verified && status === "signedIn") void reload();
  }, [verified, status, reload]);
  return (
    <LinkAction
      title={t("verifyTitle")}
      token={useSearchParams().get("token")}
      action={action}
      working={t("verifying")}
      done={
        <div className="space-y-4">
          <Alert tone="success">{t("verified")}</Alert>
          <ButtonLink href="/account" className="w-full">
            {t("goToAccount")}
          </ButtonLink>
        </div>
      }
    />
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
