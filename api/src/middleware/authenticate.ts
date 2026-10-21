import type { RequestHandler } from "express";
import type { PlatformRole } from "@prisma/client";
import { ForbiddenError, UnauthorizedError } from "../lib/errors.js";
import type { AccessTokenService } from "../modules/auth/access-token.service.js";
import type { UserRepository } from "../modules/users/user.repository.js";
import type { SessionRepository } from "../modules/sessions/session.repository.js";
import { getAuth } from "../http/request-context.js";
import type { AuthContext } from "../http/types.js";

interface Deps {
  accessTokens: AccessTokenService;
  users: UserRepository;
  sessions: SessionRepository;
}

/**
 * Verifies the bearer token, then re-checks the user and session in the database
 * so a suspension or logout takes effect immediately instead of when the token expires.
 */
export function createAuthenticate(deps: Deps): RequestHandler {
  return async (req, _res, next) => {
    const token = readBearer(req.get("authorization"));
    if (!token) throw new UnauthorizedError();
    req.auth = await resolveAuth(deps, token);
    next();
  };
}

/**
 * For public endpoints that personalise when signed in (e.g. wholesale prices).
 * No token → anonymous. A token that is present but invalid → 401, so the client
 * refreshes instead of silently seeing anonymous (retail) data.
 */
export function createOptionalAuthenticate(deps: Deps): RequestHandler {
  return async (req, _res, next) => {
    const token = readBearer(req.get("authorization"));
    if (token) req.auth = await resolveAuth(deps, token);
    next();
  };
}

/** The same checks as the HTTP guard, for non-HTTP transports (the realtime socket). */
export function createTokenResolver(deps: Deps): (token: string) => Promise<AuthContext> {
  return (token) => resolveAuth(deps, token);
}

function readBearer(header: string | undefined): string | null {
  return header?.startsWith("Bearer ") ? header.slice(7).trim() || null : null;
}

async function resolveAuth({ accessTokens, users, sessions }: Deps, token: string): Promise<AuthContext> {
  const claims = await accessTokens.verify(token);

  const [user, sessionActive] = await Promise.all([
    users.findById(claims.userId),
    sessions.isActive(claims.sessionId),
  ]);
  if (!user || !sessionActive) throw new UnauthorizedError("Session is no longer valid", "SESSION_INVALID");
  if (user.status !== "ACTIVE") throw new ForbiddenError("Account is suspended", "ACCOUNT_SUSPENDED");

  return {
    userId: user.id,
    sessionId: claims.sessionId,
    platformRole: user.platformRole, // from the DB, not the token
    emailVerified: user.emailVerifiedAt !== null,
  };
}

export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (!getAuth(req).emailVerified) {
    throw new ForbiddenError("Verify your email address first", "EMAIL_NOT_VERIFIED");
  }
  next();
};

export function requirePlatformRole(role: PlatformRole): RequestHandler {
  return (req, _res, next) => {
    if (getAuth(req).platformRole !== role) throw new ForbiddenError();
    next();
  };
}
