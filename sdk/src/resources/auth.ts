import type { ChangeEmailInput, ChangePasswordInput, LoginInput, RegisterInput, ResetPasswordInput, User } from "../contracts";
import type { Http } from "../http";

/** Sign-up, sign-in and account security. Sign-in/out update `client.session`. */
export class AuthApi {
  constructor(private readonly http: Http) {}

  async register(input: RegisterInput): Promise<User> {
    const session = await this.http.data("POST /auth/register", { body: input, auth: "none" });
    await this.http.session.start(session);
    return session.user;
  }

  async login(input: LoginInput): Promise<User> {
    const session = await this.http.data("POST /auth/login", { body: input, auth: "none" });
    await this.http.session.start(session);
    return session.user;
  }

  /** Ends this login on the server. The local session is cleared even when the server cannot be reached. */
  async logout(): Promise<void> {
    try {
      const refreshToken = await this.http.session.storedRefreshToken();
      await this.http.none("POST /auth/logout", { body: refreshToken ? { refreshToken } : {}, auth: "none" });
    } finally {
      await this.http.session.end();
    }
  }

  /** Signs out every device of this account (e.g. after losing a phone). */
  async logoutEverywhere(): Promise<void> {
    try {
      await this.http.none("POST /auth/logout-all");
    } finally {
      await this.http.session.end();
    }
  }

  async resendVerificationEmail(): Promise<void> {
    await this.http.data("POST /auth/email/verification");
  }

  /** `token` comes from the link in the verification email. */
  async verifyEmail(token: string): Promise<void> {
    await this.http.data("POST /auth/email/verify", { body: { token }, auth: "none" });
  }

  /** Sends a confirmation link to the new address; nothing changes until it is used. */
  async requestEmailChange(input: ChangeEmailInput): Promise<void> {
    await this.http.data("POST /auth/email/change", { body: input });
  }

  /** Confirms the new address. Every session of the account ends: the user signs in again. */
  async confirmEmailChange(token: string): Promise<void> {
    await this.http.data("POST /auth/email/change/confirm", { body: { token }, auth: "none" });
    await this.http.session.end();
  }

  /** Always succeeds: whether the email has an account is never revealed. */
  async forgotPassword(email: string): Promise<void> {
    await this.http.data("POST /auth/password/forgot", { body: { email }, auth: "none" });
  }

  /** Sets a new password from the emailed link. Every session of the account ends. */
  async resetPassword(input: ResetPasswordInput): Promise<void> {
    await this.http.data("POST /auth/password/reset", { body: input, auth: "none" });
  }

  /** Keeps this session; signs out the account's other sessions. */
  async changePassword(input: ChangePasswordInput): Promise<void> {
    await this.http.data("POST /auth/password/change", { body: input });
  }
}
