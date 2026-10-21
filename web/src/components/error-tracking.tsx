"use client";

import { useEffect } from "react";
import { startErrorTracking } from "@/lib/error-tracking/browser";

/** Starts browser error tracking once, with the DSN the server read at runtime (none: off). */
export function ErrorTracking({ dsn, environment }: { dsn: string; environment: string }) {
  useEffect(() => startErrorTracking(dsn, environment), [dsn, environment]);
  return null;
}
