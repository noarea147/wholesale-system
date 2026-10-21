import type { CreateBusinessInput, ShopsQuery } from "./contracts";
import { Http } from "./http";
import { AdminApi } from "./resources/admin";
import { AuthApi } from "./resources/auth";
import { BusinessApi } from "./resources/business";
import { InvitationsApi, MeApi } from "./resources/me";
import { ShopApi } from "./resources/shop";
import type { Platform, TokenStore } from "./session";

export interface ClientOptions {
  /** e.g. "https://api.example.com" */
  baseUrl: string;
  /** "web" (default): refresh token in an httpOnly cookie. "mobile": in `tokenStore`. */
  platform?: Platform;
  /** Required for "mobile": secure storage for the refresh token (e.g. expo-secure-store). */
  tokenStore?: TokenStore;
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Sent with every request, e.g. { "Accept-Language": "fr" }. */
  headers?: Record<string, string>;
}

/**
 * One client per app (browser tab, phone). On the server (SSR), create one per request and use
 * only public calls: sessions belong to the browser.
 */
export function createClient(options: ClientOptions) {
  const http = new Http(
    {
      baseUrl: options.baseUrl,
      platform: options.platform ?? "web",
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
      headers: options.headers ?? {},
    },
    options.tokenStore ?? null,
  );

  return {
    /** Sign-in state: `restore()` at start-up, `signedIn`, `onChange(listener)`. */
    session: http.session,
    auth: new AuthApi(http),
    me: new MeApi(http),
    invitations: new InvitationsApi(http),
    /** A public shop by its slug. */
    shop: (slug: string) => new ShopApi(http, slug),
    /** The directory of active shops (name and slug), for discovery and sitemaps. */
    shops: (query?: ShopsQuery) => http.page("GET /shops", { query, auth: "none" }),
    /** The businesses the user belongs to, and creating one (requires a verified email). */
    businesses: {
      list: () => http.data("GET /businesses"),
      create: (input: CreateBusinessInput) => http.data("POST /businesses", { body: input }),
    },
    /** Managing a business the user belongs to. */
    business: (id: string) => new BusinessApi(http, id),
    admin: new AdminApi(http),
  };
}

export type Client = ReturnType<typeof createClient>;
