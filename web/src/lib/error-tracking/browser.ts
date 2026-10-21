"use client";

import * as Sentry from "@sentry/browser";
import { scrubEvent } from "./scrub";

let started = false;

/**
 * Browser errors to Sentry, when a DSN is configured. Automatic integrations are off except
 * uncaught errors and unhandled rejections: no session replay, no tracing, no IP address.
 */
export function startErrorTracking(dsn: string, environment: string): void {
  if (started || !dsn) return;
  started = true;
  Sentry.init({
    dsn,
    environment,
    defaultIntegrations: false,
    integrations: [Sentry.globalHandlersIntegration(), Sentry.linkedErrorsIntegration(), Sentry.dedupeIntegration()],
    sendDefaultPii: false,
    beforeSend: (event) => scrubEvent(event),
  });
}

export function reportError(error: unknown, digest?: string): void {
  if (!started) return;
  Sentry.captureException(error, digest ? { tags: { digest } } : undefined);
}
