import * as Sentry from "@sentry/node";
import type { Env } from "../config/env.js";

export interface ErrorContext {
  process: "api" | "worker";
  requestId?: string;
  method?: string;
  path?: string;
  userId?: string;
}

/**
 * Where unexpected failures go (500s, crashed worker ticks, unhandled rejections).
 * Expected errors (validation, 404, business rules) are not incidents and are never reported.
 */
export interface ErrorReporter {
  capture(error: unknown, context: ErrorContext): void;
  /** Waits for pending reports before the process exits. */
  flush(timeoutMs: number): Promise<void>;
}

export class NoopErrorReporter implements ErrorReporter {
  capture(): void {}
  async flush(): Promise<void> {}
}

const SECRET_IN_TEXT = /([?&](?:token|access_token|refresh_token|signature|api_key)=)[^&\s"]+/gi;

/** Removes credentials from anything that could reach the error tracker. */
export function scrubText(text: string): string {
  return text.replace(SECRET_IN_TEXT, "$1[redacted]");
}

export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    if (event.request.headers) {
      for (const name of Object.keys(event.request.headers)) {
        if (/^(authorization|cookie|x-order-token)$/i.test(name)) event.request.headers[name] = "[redacted]";
      }
    }
    if (event.request.url) event.request.url = scrubText(event.request.url);
    if (typeof event.request.query_string === "string") event.request.query_string = scrubText(event.request.query_string);
  }
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = scrubText(exception.value);
  }
  if (event.tags?.path && typeof event.tags.path === "string") event.tags.path = scrubText(event.tags.path);
  return event;
}

/**
 * Sentry with automatic integrations OFF: nothing is patched globally, nothing is collected
 * implicitly (no bodies, cookies or IPs). The app reports explicitly, with only the context
 * it chooses: request ID, route, user ID.
 */
export class SentryErrorReporter implements ErrorReporter {
  constructor(options: { dsn: string; environment: string; release?: string; transport?: Sentry.NodeOptions["transport"] }) {
    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      release: options.release,
      defaultIntegrations: false,
      integrations: [],
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: (event) => scrubEvent(event),
      ...(options.transport ? { transport: options.transport } : {}),
    });
  }

  capture(error: unknown, context: ErrorContext): void {
    Sentry.withScope((scope) => {
      scope.setTag("process", context.process);
      if (context.requestId) scope.setTag("requestId", context.requestId);
      if (context.method) scope.setTag("method", context.method);
      if (context.path) scope.setTag("path", scrubText(context.path));
      if (context.userId) scope.setUser({ id: context.userId });
      Sentry.captureException(error);
    });
  }

  async flush(timeoutMs: number): Promise<void> {
    await Sentry.flush(timeoutMs);
  }
}

export function createErrorReporter(env: Env): ErrorReporter {
  if (!env.SENTRY_DSN) return new NoopErrorReporter();
  return new SentryErrorReporter({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV, release: env.RELEASE });
}
