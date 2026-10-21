"use client";

import { useCallback, useState } from "react";
import { fieldErrors, useErrorMessage } from "./errors";

/**
 * Runs a form submission: pending flag, a message for the person, and per-field errors
 * from the API's validation answer. Resolves to { ok: true, value } or { ok: false } (never throws).
 */
export function useAction<Args extends unknown[], Result>(action: (...args: Args) => Promise<Result>) {
  const describe = useErrorMessage();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const run = useCallback(
    async (...args: Args): Promise<{ ok: true; value: Result } | { ok: false }> => {
      setPending(true);
      setError(null);
      setFields({});
      try {
        return { ok: true, value: await action(...args) };
      } catch (caught) {
        setError(describe(caught));
        setFields(fieldErrors(caught));
        return { ok: false };
      } finally {
        setPending(false);
      }
    },
    [action, describe],
  );

  return { run, pending, error, fields, setError };
}
