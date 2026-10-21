import type { Request } from "express";
import { rateLimit, type Store } from "express-rate-limit";
import { AppError } from "../lib/errors.js";

interface Options {
  windowMinutes: number;
  max: number;
  enabled: boolean;
  /** Default: the client IP. */
  key?: (req: Request) => string;
  /** Count only failed requests (status >= 400), e.g. wrong passwords. */
  failuresOnly?: boolean;
  /** Shared counters (PostgreSQL) instead of this process's memory. */
  store?: Store;
}

/** Keys a limiter by the email in the request body, so attacks spread over many IPs still add up per account. */
export function byEmail(prefix: string) {
  return (req: Request): string => {
    const email: unknown = req.body?.email;
    return `${prefix}:${typeof email === "string" ? email.trim().toLowerCase() : "missing"}`;
  };
}

/**
 * In memory by default (one API instance). Limits that protect accounts and money can share a
 * PostgreSQL store (RATE_LIMIT_STORE=postgres) so several API instances count together.
 */
export function createRateLimit({ windowMinutes, max, enabled, key, failuresOnly, store }: Options) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit: max,
    ...(key ? { keyGenerator: key } : {}),
    ...(store ? { store } : {}),
    skipSuccessfulRequests: failuresOnly ?? false,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => !enabled,
    handler: (_req, _res, next) => {
      next(new AppError(429, "RATE_LIMITED", "Too many requests, try again later"));
    },
  });
}
