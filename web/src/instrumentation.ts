import type { Instrumentation } from "next";

/**
 * Server-side errors (rendering, route handlers) to Sentry when SENTRY_DSN is set. Explicit
 * reporting only: no automatic instrumentation, no request bodies, cookies or headers.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/node");
  const { scrubEvent } = await import("./lib/error-tracking/scrub");
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || "production",
    defaultIntegrations: false,
    sendDefaultPii: false,
    beforeSend: (event) => scrubEvent(event),
  });
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/node");
  const { scrubText } = await import("./lib/error-tracking/scrub");
  Sentry.captureException(error, {
    tags: { process: "web", method: request.method, route: context.routePath, kind: context.routeType },
    extra: { path: scrubText(request.path) },
  });
};
