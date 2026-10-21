import type { CookieOptions, Request, Response } from "express";
import { UnauthorizedError } from "../../lib/errors.js";
import { getAuth, getClientMeta } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { AuthService, IssuedSession } from "./auth.service.js";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshBodySchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.schemas.js";
import { changeEmailSchema } from "../users/user.schemas.js";

export const REFRESH_COOKIE = "refresh_token";

/**
 * Web clients receive the refresh token as an httpOnly cookie that JavaScript cannot read.
 * Native apps (header `X-Client-Type: mobile`) receive it in the body and store it securely.
 */
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookie: { secure: boolean },
  ) {}

  register = async (req: Request, res: Response) => {
    const input = parse(registerSchema, req.body);
    const { user, ...session } = await this.auth.register(input, getClientMeta(req));
    this.sendSession(req, res, 201, session, { user });
  };

  login = async (req: Request, res: Response) => {
    const input = parse(loginSchema, req.body);
    const { user, ...session } = await this.auth.login(input, getClientMeta(req));
    this.sendSession(req, res, 200, session, { user });
  };

  refresh = async (req: Request, res: Response) => {
    const token = this.readRefreshToken(req);
    if (!token) throw new UnauthorizedError("Refresh token missing", "REFRESH_INVALID");
    try {
      const session = await this.auth.refresh(token, getClientMeta(req));
      this.sendSession(req, res, 200, session, {});
    } catch (error) {
      this.clearCookie(res);
      throw error;
    }
  };

  logout = async (req: Request, res: Response) => {
    const token = this.readRefreshToken(req);
    if (token) await this.auth.logout(token);
    this.clearCookie(res);
    res.status(204).end();
  };

  logoutEverywhere = async (req: Request, res: Response) => {
    await this.auth.logoutEverywhere(getAuth(req).userId);
    this.clearCookie(res);
    res.status(204).end();
  };

  resendVerification = async (req: Request, res: Response) => {
    await this.auth.resendEmailVerification(getAuth(req).userId);
    res.status(202).json({ data: { sent: true } });
  };

  verifyEmail = async (req: Request, res: Response) => {
    const { token } = parse(verifyEmailSchema, req.body);
    await this.auth.verifyEmail(token);
    res.json({ data: { verified: true } });
  };

  requestEmailChange = async (req: Request, res: Response) => {
    const { newEmail, password } = parse(changeEmailSchema, req.body);
    await this.auth.requestEmailChange(getAuth(req).userId, newEmail, password);
    res.status(202).json({ data: { sent: true } });
  };

  confirmEmailChange = async (req: Request, res: Response) => {
    const { token } = parse(verifyEmailSchema, req.body);
    await this.auth.confirmEmailChange(token);
    this.clearCookie(res);
    res.json({ data: { changed: true } });
  };

  forgotPassword = async (req: Request, res: Response) => {
    const { email } = parse(forgotPasswordSchema, req.body);
    await this.auth.requestPasswordReset(email);
    res.status(202).json({ data: { message: "If an account exists for this email, a reset link has been sent" } });
  };

  resetPassword = async (req: Request, res: Response) => {
    const { token, password } = parse(resetPasswordSchema, req.body);
    await this.auth.resetPassword(token, password);
    res.json({ data: { reset: true } });
  };

  changePassword = async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);
    const { userId, sessionId } = getAuth(req);
    await this.auth.changePassword(userId, sessionId, currentPassword, newPassword);
    res.json({ data: { changed: true } });
  };

  // ─────────────── Transport helpers ───────────────

  private isMobile(req: Request): boolean {
    return req.get("x-client-type") === "mobile";
  }

  private readRefreshToken(req: Request): string | undefined {
    const fromCookie: unknown = req.cookies?.[REFRESH_COOKIE];
    if (typeof fromCookie === "string" && fromCookie) return fromCookie;
    return parse(refreshBodySchema, req.body ?? {}).refreshToken;
  }

  private sendSession(req: Request, res: Response, status: number, session: IssuedSession, extra: object) {
    const body = { ...extra, accessToken: session.accessToken, accessTokenExpiresIn: session.accessTokenExpiresIn };

    if (this.isMobile(req)) {
      res.status(status).json({ data: { ...body, refreshToken: session.refreshToken } });
      return;
    }
    res.cookie(REFRESH_COOKIE, session.refreshToken, { ...this.cookieOptions(), expires: session.refreshTokenExpiresAt });
    res.status(status).json({ data: body });
  }

  private clearCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, secure: this.cookie.secure, sameSite: "strict", path: "/auth" };
  }
}
