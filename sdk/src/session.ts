import type { RefreshedSession } from "./contracts";
import { readApiError } from "./errors";

/**
 * "web": the refresh token lives in an httpOnly cookie the browser sends to /auth (JavaScript never sees it).
 * "mobile": the API returns the refresh token and the app keeps it in secure storage (TokenStore).
 */
export type Platform = "web" | "mobile";

/** Secure storage for the mobile refresh token, e.g. expo-secure-store. */
export interface TokenStore {
  get(): Promise<string | null>;
  set(refreshToken: string | null): Promise<void>;
}

export type SessionState = "signedIn" | "signedOut";

interface IssuedTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken?: string;
}

/** Refresh a little early, so no request leaves with a token about to expire. */
const EXPIRY_MARGIN_MS = 30_000;
const REFRESH_LOCK = "commerce-sdk-session-refresh";

/**
 * Holds the short-lived access token in memory and renews it with the refresh token.
 *
 * Refreshes are serialised: one at a time in this tab, and — through the Web Locks API — one at a
 * time across browser tabs, which share the refresh cookie. Transient failures (offline, 5xx) never
 * sign the user out; only the API refusing the refresh token does.
 */
export class Session {
  private access: { token: string; expiresAt: number } | null = null;
  private state: SessionState = "signedOut";
  private refreshing: Promise<string | null> | null = null;
  private readonly listeners = new Set<(state: SessionState) => void>();

  constructor(
    private readonly platform: Platform,
    private readonly store: TokenStore | null,
    /** POST /auth/refresh without authentication. */
    private readonly exchange: (refreshToken: string | undefined) => Promise<Response>,
  ) {
    if (platform === "mobile" && !store) throw new Error("A mobile client needs a TokenStore for the refresh token");
  }

  get signedIn(): boolean {
    return this.state === "signedIn";
  }

  /** Notified on sign-in and sign-out (including a session that expired or was revoked). */
  onChange(listener: (state: SessionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Call once when the app starts: resumes the session from the cookie (web) or the token store (mobile). */
  async restore(): Promise<boolean> {
    return (await this.refresh()) !== null;
  }

  /** A valid access token, renewed when needed; null when signed out. */
  async accessToken(): Promise<string | null> {
    if (this.access && this.access.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return this.access.token;
    return this.signedIn ? this.refresh() : null;
  }

  /** The API refused `rejected` (401): renew once — unless a concurrent request already did. */
  async renewAfterRejection(rejected: string): Promise<string | null> {
    if (this.access && this.access.token !== rejected) return this.access.token;
    this.access = null;
    return this.signedIn ? this.refresh() : null;
  }

  /** Stores the tokens of a login, registration or refresh. */
  async start(tokens: IssuedTokens): Promise<void> {
    if (this.platform === "mobile") {
      if (!tokens.refreshToken) throw new Error("The API sent no refresh token (missing X-Client-Type: mobile?)");
      await this.store!.set(tokens.refreshToken);
    }
    this.access = { token: tokens.accessToken, expiresAt: Date.now() + tokens.accessTokenExpiresIn * 1000 };
    this.setState("signedIn");
  }

  /** Forgets everything locally. (Logging out on the server is AuthApi.logout.) */
  async end(): Promise<void> {
    this.access = null;
    await this.store?.set(null);
    this.setState("signedOut");
  }

  /** Mobile: the refresh token, sent on logout so the API can revoke it. Web: the cookie does that. */
  async storedRefreshToken(): Promise<string | undefined> {
    return (await this.store?.get()) ?? undefined;
  }

  private refresh(): Promise<string | null> {
    this.refreshing ??= withRefreshLock(() => this.renew()).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async renew(): Promise<string | null> {
    const refreshToken = await this.storedRefreshToken();
    if (this.platform === "mobile" && !refreshToken) {
      await this.end();
      return null;
    }
    const response = await this.exchange(refreshToken); // a NetworkError leaves the session as it is
    if (response.status === 401 || response.status === 403) {
      await this.end();
      return null;
    }
    if (!response.ok) throw await readApiError(response);
    const { data } = (await response.json()) as { data: RefreshedSession };
    await this.start(data);
    return data.accessToken;
  }

  private setState(state: SessionState) {
    if (state === this.state) return;
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}

interface LockManager {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

/** Web Locks serialise refreshes across tabs (they share the cookie); elsewhere this tab's single flight suffices. */
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks;
  return locks ? locks.request(REFRESH_LOCK, task) : task();
}
