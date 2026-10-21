import { NextResponse, type NextRequest } from "next/server";

/**
 * A strict Content-Security-Policy with a fresh nonce per request: only scripts Next.js renders
 * with that nonce run, so injected markup cannot execute JavaScript.
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== "production";
  const api = new URL(process.env.PUBLIC_API_URL || process.env.API_URL || "http://localhost:4100");
  const socket = `${api.protocol === "https:" ? "wss" : "ws"}://${api.host}`;
  const uploads = (process.env.MEDIA_UPLOAD_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  const errorTracker = sentryOrigin(process.env.SENTRY_DSN);

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src 'self' ${api.origin} ${socket} ${uploads.join(" ")}${errorTracker ? ` ${errorTracker}` : ""}${dev ? " ws:" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

/** Where the browser sends error reports: the DSN's origin (https://o1.ingest.sentry.io), or none. */
function sentryOrigin(dsn: string | undefined): string | null {
  if (!dsn) return null;
  try {
    return new URL(dsn).origin;
  } catch {
    return null;
  }
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|icon.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
