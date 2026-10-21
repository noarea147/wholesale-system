"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { reportError } from "@/lib/error-tracking/browser";

/** Something broke while showing a page: say so plainly, offer a retry, keep the reference for support. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errorPage");
  useEffect(() => {
    console.error(error);
    reportError(error, error.digest);
  }, [error]);
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-4 text-center">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-sm text-slate-500">{t("body")}</p>
      {error.digest && <p className="mt-2 text-xs text-slate-400">{t("reference", { id: error.digest })}</p>}
      <div className="mt-6 flex gap-2">
        <Button onClick={reset}>{t("retry")}</Button>
        <ButtonLink href="/" variant="secondary">{t("home")}</ButtonLink>
      </div>
    </main>
  );
}
