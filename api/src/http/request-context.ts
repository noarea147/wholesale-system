import type { Locale } from "../lib/locale.js";
import type { Request } from "express";
import { UnauthorizedError } from "../lib/errors.js";
import type { AuthContext, MembershipContext } from "./types.js";

/** Returns the authenticated caller; only call behind the `authenticate` middleware. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

/** Returns the caller's membership; only call behind `requireBusinessRole`. */
export function getMembership(req: Request): MembershipContext {
  if (!req.membership) throw new UnauthorizedError();
  return req.membership;
}

export function getClientMeta(req: Request): { ip: string | null; userAgent: string | null; locale: Locale } {
  return { ip: req.ip ?? null, userAgent: req.get("user-agent")?.slice(0, 512) ?? null, locale: req.locale };
}
