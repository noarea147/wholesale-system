import { randomUUID } from "node:crypto";
import { asLocale, type Locale } from "../../lib/locale.js";
import type { TokenPurpose, User } from "@prisma/client";
import { AppError, ConflictError, ForbiddenError, UnauthorizedError } from "../../lib/errors.js";
import { generateToken, hashPassword, hashToken, needsRehash, verifyPassword } from "../../lib/crypto.js";
import type { Logger } from "../../lib/logger.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { MailMessage } from "../mail/mailer.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { emailChangedNotice, emailChangeMessage, passwordResetMessage, verifyEmailMessage } from "../mail/templates.js";
import type { SessionRepository } from "../sessions/session.repository.js";
import type { UserRepository } from "../users/user.repository.js";
import { toUserDto, type UserDto } from "../users/user.dto.js";
import type { AccessTokenService } from "./access-token.service.js";
import type { OneTimeTokenRepository } from "./one-time-token.repository.js";
import type { LoginInput, RegisterInput } from "./auth.schemas.js";

const EMAIL_VERIFICATION_TTL_HOURS = 24;
const PASSWORD_RESET_TTL_MINUTES = 30;
const EMAIL_CHANGE_TTL_MINUTES = 60;

export interface AuthRepos {
  users: UserRepository;
  sessions: SessionRepository;
  tokens: OneTimeTokenRepository;
  emails: EmailOutboxRepository;
}

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
  locale: Locale;
}

export interface IssuedSession {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

/**
 * How long an exchanged refresh token may be presented again. Covers a response lost on the
 * network (the client still holds the old token) and two browser tabs refreshing at once.
 * Short on purpose: a stolen token replayed later is still detected as reuse.
 */
const REFRESH_RETRY_GRACE_MS = 30_000;

function inRetryGrace(session: { rotatedAt: Date | null }): boolean {
  return session.rotatedAt !== null && Date.now() - session.rotatedAt.getTime() <= REFRESH_RETRY_GRACE_MS;
}

export interface AuthResult extends IssuedSession {
  user: UserDto;
}

interface Deps {
  repos: AuthRepos;
  transaction: TransactionRunner<AuthRepos>;
  accessTokens: AccessTokenService;
  emails: EmailDeliveryService;
  logger: Logger;
  appUrl: string;
  refreshTokenTtlDays: number;
}

export class AuthService {
  /** Hash used to spend the same time on unknown emails as on wrong passwords. */
  private dummyHash: Promise<string> | null = null;

  constructor(private readonly deps: Deps) {}

  // ─────────────── Sign up / sign in ───────────────

  async register(input: RegisterInput, meta: ClientMeta): Promise<AuthResult> {
    const { users, sessions } = this.deps.repos;

    if (await users.findByEmail(input.email)) {
      throw new ConflictError("An account with this email already exists", "EMAIL_TAKEN");
    }

    const user = await users.create({
      email: input.email,
      passwordHash: await hashPassword(input.password),
      fullName: input.fullName,
      phone: input.phone ?? null,
      locale: meta.locale,
    });

    const session = await this.issueSession(sessions, user.id, randomUUID(), meta);
    await this.sendEmailVerification(user);
    return { user: toUserDto(user), ...session };
  }

  async login(input: LoginInput, meta: ClientMeta): Promise<AuthResult> {
    const user = await this.deps.repos.users.findByEmail(input.email);

    if (!user) {
      await verifyPassword(await this.getDummyHash(), input.password);
      throw this.invalidCredentials();
    }
    if (!(await verifyPassword(user.passwordHash, input.password))) throw this.invalidCredentials();
    if (user.status !== "ACTIVE") throw new ForbiddenError("Account is suspended", "ACCOUNT_SUSPENDED");
    // Accounts migrated from the old system keep their password; its bcrypt hash is upgraded now.
    if (needsRehash(user.passwordHash)) {
      await this.deps.repos.users.updatePasswordHash(user.id, await hashPassword(input.password));
    }

    const session = await this.issueSession(this.deps.repos.sessions, user.id, randomUUID(), meta);
    return { user: toUserDto(user), ...session };
  }

  // ─────────────── Sessions ───────────────

  /**
   * Rotates the refresh token. Presenting an already-rotated token means it was
   * copied (or the client raced itself), so the whole login family is revoked.
   * Clients must therefore serialise refresh calls.
   */
  async refresh(refreshToken: string, meta: ClientMeta): Promise<IssuedSession> {
    const { sessions, users } = this.deps.repos;
    const session = await sessions.findByTokenHash(hashToken(refreshToken));

    if (!session) throw new UnauthorizedError("Refresh token is invalid", "REFRESH_INVALID");
    if (session.revokedAt && !inRetryGrace(session)) await this.handleTokenReuse(session.familyId, session.userId);
    if (session.expiresAt <= new Date()) throw new UnauthorizedError("Session expired", "REFRESH_EXPIRED");

    const user = await users.findById(session.userId);
    if (!user || user.status !== "ACTIVE") throw new UnauthorizedError("Session is no longer valid", "SESSION_INVALID");

    const issued = await this.deps.transaction(async (repos) => {
      if (await repos.sessions.rotateIfActive(session.id)) {
        return this.issueSession(repos.sessions, user.id, session.familyId, meta);
      }
      // Already exchanged. A retry moments later is a lost response or a second tab, not theft —
      // as long as the login itself is still alive (no logout, no security revocation since).
      const latest = await repos.sessions.findById(session.id);
      const retry = latest && inRetryGrace(latest) && (await repos.sessions.hasActiveInFamily(session.familyId));
      return retry ? this.issueSession(repos.sessions, user.id, session.familyId, meta) : null;
    });

    if (!issued) await this.handleTokenReuse(session.familyId, session.userId);
    return issued!;
  }

  async logout(refreshToken: string): Promise<void> {
    const session = await this.deps.repos.sessions.findByTokenHash(hashToken(refreshToken));
    if (session) await this.deps.repos.sessions.revokeIfActive(session.id);
  }

  async logoutEverywhere(userId: string): Promise<void> {
    await this.deps.repos.sessions.revokeAllForUser(userId);
  }

  // ─────────────── Email verification ───────────────

  async resendEmailVerification(userId: string): Promise<void> {
    const user = await this.deps.repos.users.findById(userId);
    if (!user || user.emailVerifiedAt) return;
    await this.sendEmailVerification(user);
  }

  async verifyEmail(token: string): Promise<void> {
    const consumed = await this.deps.repos.tokens.consume(hashToken(token), "EMAIL_VERIFICATION");
    if (!consumed) throw this.invalidLink();
    await this.deps.repos.users.markEmailVerified(consumed.userId, new Date());
  }

  // ─────────────── Passwords ───────────────

  /** Always succeeds from the caller's point of view, so it cannot reveal which emails exist. */
  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.deps.repos.users.findByEmail(email);
    if (!user || user.status !== "ACTIVE") return;

    const emailId = await this.createOneTimeToken(user.id, "PASSWORD_RESET", PASSWORD_RESET_TTL_MINUTES * 60_000, (token) =>
      passwordResetMessage(asLocale(user.locale), user.email, user.fullName, `${this.deps.appUrl}/reset-password?token=${token}`, PASSWORD_RESET_TTL_MINUTES),
    );
    // Not awaited: response time must not depend on whether the account exists.
    void this.deps.emails.deliverNow([emailId]);
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const passwordHash = await hashPassword(newPassword);

    const reset = await this.deps.transaction(async ({ tokens, users, sessions }) => {
      const consumed = await tokens.consume(hashToken(token), "PASSWORD_RESET");
      if (!consumed) return false;

      const user = await users.updatePasswordHash(consumed.userId, passwordHash);
      // Clicking the emailed link proves ownership of the address.
      if (!user.emailVerifiedAt) await users.markEmailVerified(user.id, new Date());
      await tokens.invalidateAll(user.id, "PASSWORD_RESET");
      await sessions.revokeAllForUser(user.id);
      return true;
    });

    if (!reset) throw this.invalidLink();
  }

  /** Step 1 of an email change: prove the password, then confirm from the new mailbox. */
  async requestEmailChange(userId: string, newEmail: string, password: string): Promise<void> {
    const user = await this.deps.repos.users.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (!(await verifyPassword(user.passwordHash, password))) {
      throw new AppError(400, "INVALID_CURRENT_PASSWORD", "Password is incorrect");
    }
    if (newEmail === user.email) throw new AppError(400, "SAME_EMAIL", "This is already your email address");
    if (await this.deps.repos.users.findByEmail(newEmail)) {
      throw new ConflictError("An account with this email already exists", "EMAIL_TAKEN");
    }

    const emailId = await this.createOneTimeToken(
      userId,
      "EMAIL_CHANGE",
      EMAIL_CHANGE_TTL_MINUTES * 60_000,
      (token) =>
        emailChangeMessage(asLocale(user.locale), newEmail, user.fullName, `${this.deps.appUrl}/confirm-email-change?token=${token}`, EMAIL_CHANGE_TTL_MINUTES),
      { newEmail },
    );
    await this.deps.emails.deliverNow([emailId]);
  }

  /** Step 2: the link from the new mailbox. Signs out everywhere and tells the old address. */
  async confirmEmailChange(token: string): Promise<void> {
    const noticeId = await this.deps.transaction(async ({ tokens, users, sessions, emails }) => {
      const consumed = await tokens.consume(hashToken(token), "EMAIL_CHANGE");
      const newEmail = (consumed?.payload as { newEmail?: string } | null)?.newEmail;
      if (!consumed || !newEmail) throw this.invalidLink();
      if (await users.findByEmail(newEmail)) throw new ConflictError("An account with this email already exists", "EMAIL_TAKEN");

      const before = await users.findById(consumed.userId);
      if (!before) throw this.invalidLink();
      await users.changeEmail(consumed.userId, newEmail, new Date());
      await sessions.revokeAllForUser(consumed.userId);
      return emails.enqueue(emailChangedNotice(asLocale(before.locale), before.email, before.fullName, newEmail));
    });
    await this.deps.emails.deliverNow([noticeId]);
  }

  async changePassword(userId: string, sessionId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.deps.repos.users.findById(userId);
    if (!user) throw new UnauthorizedError();
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new AppError(400, "INVALID_CURRENT_PASSWORD", "Current password is incorrect");
    }

    const passwordHash = await hashPassword(newPassword);
    await this.deps.transaction(async ({ users, sessions }) => {
      await users.updatePasswordHash(userId, passwordHash);
      await sessions.revokeAllForUser(userId, { exceptSessionId: sessionId });
    });
  }

  // ─────────────── Internals ───────────────

  private async issueSession(
    sessions: SessionRepository,
    userId: string,
    familyId: string,
    meta: ClientMeta,
  ): Promise<IssuedSession> {
    const refreshToken = generateToken();
    const refreshTokenExpiresAt = new Date(Date.now() + this.deps.refreshTokenTtlDays * 86_400_000);

    const session = await sessions.create({
      userId,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });

    const accessToken = await this.deps.accessTokens.sign({ userId, sessionId: session.id });
    return {
      accessToken,
      accessTokenExpiresIn: this.deps.accessTokens.ttlSeconds,
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  private async handleTokenReuse(familyId: string, userId: string): Promise<never> {
    await this.deps.repos.sessions.revokeFamily(familyId);
    this.deps.logger.warn({ userId, familyId }, "Refresh token reuse detected; session family revoked");
    throw new UnauthorizedError("Refresh token was already used", "REFRESH_REUSED");
  }

  private async sendEmailVerification(user: User): Promise<void> {
    const emailId = await this.createOneTimeToken(user.id, "EMAIL_VERIFICATION", EMAIL_VERIFICATION_TTL_HOURS * 3_600_000, (token) =>
      verifyEmailMessage(asLocale(user.locale), user.email, user.fullName, `${this.deps.appUrl}/verify-email?token=${token}`, EMAIL_VERIFICATION_TTL_HOURS),
    );
    await this.deps.emails.deliverNow([emailId]);
  }

  /**
   * Issues a fresh single-use token (invalidating older ones for the same purpose) and queues
   * the email carrying it, in one transaction: there is never a token without its email.
   * Returns the outbox ID; the caller delivers it after commit.
   */
  private createOneTimeToken(
    userId: string,
    purpose: TokenPurpose,
    ttlMs: number,
    compose: (token: string) => MailMessage,
    payload?: Record<string, string>,
  ): Promise<string> {
    const token = generateToken();
    return this.deps.transaction(async ({ tokens, emails }) => {
      await tokens.invalidateAll(userId, purpose);
      await tokens.create({ userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttlMs), payload });
      return emails.enqueue(compose(token));
    });
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword(generateToken());
    return this.dummyHash;
  }

  private invalidCredentials(): UnauthorizedError {
    return new UnauthorizedError("Email or password is incorrect", "INVALID_CREDENTIALS");
  }

  private invalidLink(): AppError {
    return new AppError(400, "LINK_INVALID", "This link is invalid or has expired");
  }
}
