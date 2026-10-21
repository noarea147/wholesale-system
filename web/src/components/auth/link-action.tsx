"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { useErrorMessage } from "@/lib/errors";
import { once } from "@/lib/once";
import { Alert, Loading } from "../ui/feedback";
import { AuthCard } from "./auth-card";

/** A page that consumes an emailed link (`?token=`) as soon as it opens. */
export function LinkAction({
  title,
  token,
  action,
  working,
  done,
}: {
  title: string;
  token: string | null;
  action: (token: string) => Promise<unknown>;
  working: string;
  done: ReactNode;
}) {
  const t = useTranslations("auth");
  const describe = useErrorMessage();
  const [state, setState] = useState<{ status: "working" | "done" } | { status: "failed"; message: string }>({ status: "working" });

  useEffect(() => {
    if (!token) return;
    once(`${title}:${token}`, () => action(token)).then(
      () => setState({ status: "done" }),
      (error: unknown) => setState({ status: "failed", message: describe(error) }),
    );
  }, [token, title, action, describe]);

  return (
    <AuthCard title={title}>
      {!token ? (
        <Alert tone="error">{t("missingToken")}</Alert>
      ) : state.status === "working" ? (
        <Loading label={working} />
      ) : state.status === "failed" ? (
        <Alert tone="error">{state.message}</Alert>
      ) : (
        done
      )}
    </AuthCard>
  );
}
