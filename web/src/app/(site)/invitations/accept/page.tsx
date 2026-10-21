"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, Loading } from "@/components/ui/feedback";
import { useApi, useSession } from "@/lib/api/client";
import { useErrorMessage } from "@/lib/errors";
import { withNext } from "@/lib/navigation";
import { useAction } from "@/lib/use-action";

function Accept() {
  const t = useTranslations("invitation");
  const tr = useTranslations("roles");
  const api = useApi();
  const router = useRouter();
  const describe = useErrorMessage();
  const { status, user } = useSession();
  const token = useSearchParams().get("token") ?? "";
  const here = `${usePathname()}?token=${encodeURIComponent(token)}`;
  const preview = useQuery({ queryKey: ["invitation", token], queryFn: () => api.invitations.preview(token), enabled: Boolean(token) });
  const accept = useAction(() => api.invitations.accept(token));

  if (!token || preview.isError) {
    return <AuthCard title={t("title")}><Alert tone="error">{preview.error ? describe(preview.error) : t("invalid")}</Alert></AuthCard>;
  }
  if (!preview.data || status === "loading") return <AuthCard title={t("title")}><Loading /></AuthCard>;

  const invitation = preview.data;
  const sameEmail = user?.email.toLowerCase() === invitation.email.toLowerCase();
  return (
    <AuthCard title={t("title")} subtitle={t("subtitle", { business: invitation.businessName, role: tr(invitation.role) })}>
      <div className="space-y-4">
        {accept.error && <Alert tone="error">{accept.error}</Alert>}
        {status === "signedOut" ? (
          <>
            <p className="text-sm text-slate-600">{t("signInFirst", { email: invitation.email })}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <ButtonLink href={withNext("/login", here)} variant="secondary">
                {t("signIn")}
              </ButtonLink>
              <ButtonLink href={withNext("/register", here)}>{t("register")}</ButtonLink>
            </div>
          </>
        ) : !sameEmail ? (
          <Alert tone="warning">{t("otherEmail", { invited: invitation.email, current: user?.email ?? "" })}</Alert>
        ) : (
          <Button
            className="w-full"
            loading={accept.pending}
            onClick={async () => {
              const result = await accept.run();
              if (result.ok) router.push(`/dashboard/${result.value.id}`);
            }}
          >
            {t("accept", { business: invitation.businessName })}
          </Button>
        )}
      </div>
    </AuthCard>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense>
      <Accept />
    </Suspense>
  );
}
