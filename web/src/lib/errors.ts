"use client";

import { isApiError, NetworkError } from "@commerce/sdk";
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import type en from "../../messages/en.json";

type ErrorCode = keyof (typeof en)["errors"];

/** Field → message, from a VALIDATION_ERROR answer (paths like "lines.0.quantity"). */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error, "VALIDATION_ERROR") || !Array.isArray(error.details)) return {};
  const fields: Record<string, string> = {};
  for (const detail of error.details as { path?: string; message?: string }[]) {
    if (detail.path && detail.message && !fields[detail.path]) fields[detail.path] = detail.message;
  }
  return fields;
}

/** A sentence for the person in front of the screen, in their language. */
export function useErrorMessage() {
  const t = useTranslations("errors");
  return useCallback(
    (error: unknown): string => {
      if (error instanceof NetworkError) return t("NETWORK");
      if (isApiError(error)) {
        const code = error.code as ErrorCode; // only used after t.has() confirmed a translation exists
        if (t.has(code)) return t(code);
        if (error.status >= 500) return t("INTERNAL_ERROR");
        return error.message;
      }
      return t("INTERNAL_ERROR");
    },
    [t],
  );
}
