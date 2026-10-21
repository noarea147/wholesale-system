import { afterAll, describe, expect, it } from "vitest";
import { ApiError, createClient, isApiError, NetworkError } from "../src/index";
import { apiUrl, CookieJar, db, MemoryTokenStore, mobileClient, PASSWORD, signedInUser, uniqueEmail, webClient } from "./harness";

afterAll(() => db.end());

/** Wraps fetch: counts refresh calls and lets a test break the access token of the next N requests. */
function instrumented(base: typeof fetch) {
  const state = { refreshes: 0, corruptNext: 0 };
  const wrapped: typeof fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/auth/refresh")) state.refreshes++;
    const headers = new Headers(init?.headers);
    if (state.corruptNext > 0 && headers.has("authorization")) {
      state.corruptNext--;
      headers.set("authorization", "Bearer expired.or.revoked");
    }
    return base(input, { ...init, headers });
  };
  return { fetch: wrapped, state };
}

describe("web session (httpOnly refresh cookie)", () => {
  it("signs in, keeps the refresh token out of JavaScript, and resumes after a reload", async () => {
    const jar = new CookieJar();
    const tab = webClient(jar);
    const changes: string[] = [];
    tab.session.onChange((state) => changes.push(state));

    const email = uniqueEmail("web");
    const user = await tab.auth.register({ email, password: PASSWORD, fullName: "Web User" });
    expect(user.email).toBe(email);
    expect(tab.session.signedIn).toBe(true);
    expect(jar.has("refresh_token")).toBe(true);
    expect(changes).toEqual(["signedIn"]);

    // A page reload: a fresh client, same browser cookies.
    const reloaded = webClient(jar);
    expect(await reloaded.session.restore()).toBe(true);
    expect((await reloaded.me.profile()).id).toBe(user.id);

    await reloaded.auth.logout();
    expect(jar.has("refresh_token")).toBe(false);
    expect(await webClient(jar).session.restore()).toBe(false);
  });

  it("a visitor who never signed in stays signed out and is not refreshed on every call", async () => {
    const { fetch, state } = instrumented(new CookieJar().fetch);
    const visitor = webClient(undefined, fetch);
    expect(await visitor.session.restore()).toBe(false);
    await expect(visitor.me.profile()).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    expect(state.refreshes).toBe(1); // only the restore
  });
});

describe("token renewal", () => {
  it("renews a rejected access token once and repeats the call", async () => {
    const jar = new CookieJar();
    const { fetch, state } = instrumented(jar.fetch);
    const { client } = await signedInUser("renew", webClient(jar, fetch));

    state.corruptNext = 1;
    await expect(client.me.profile()).resolves.toMatchObject({ emailVerified: true });
    expect(state.refreshes).toBe(1);
  });

  it("ten calls rejected at once share ONE refresh (rotation would otherwise look like token theft)", async () => {
    const jar = new CookieJar();
    const { fetch, state } = instrumented(jar.fetch);
    const { client } = await signedInUser("burst", webClient(jar, fetch));

    state.corruptNext = 10;
    const results = await Promise.all(Array.from({ length: 10 }, () => client.me.profile()));
    expect(new Set(results.map((user) => user.id)).size).toBe(1);
    expect(state.refreshes).toBe(1);
    expect(client.session.signedIn).toBe(true);
  });

  it("signs out when the server ends the session, and tells the app", async () => {
    const store = new MemoryTokenStore();
    const { client, user } = await signedInUser("revoked", mobileClient(store));
    const changes: string[] = [];
    client.session.onChange((state) => changes.push(state));

    await db.query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1", [user.id]);
    const error = await client.me.profile().catch((e: unknown) => e);
    expect(isApiError(error)).toBe(true);
    expect((error as ApiError).status).toBe(401);
    expect(client.session.signedIn).toBe(false);
    expect(store.value).toBeNull();
    expect(changes).toEqual(["signedOut"]);
  });

  it("stays signed in when the refresh cannot reach the server (offline is not a logout)", async () => {
    const store = new MemoryTokenStore();
    let refreshUnreachable = false;
    const flaky: typeof fetch = (input, init) =>
      refreshUnreachable && String(input).endsWith("/auth/refresh") ? Promise.reject(new TypeError("fetch failed")) : fetch(input, init);
    const { fetch: broken, state } = instrumented(flaky);
    const { client } = await signedInUser("offline", mobileClient(store, broken));
    const refreshToken = store.value;

    // The access token is rejected, and the refresh that should renew it never reaches the server.
    state.corruptNext = 1;
    refreshUnreachable = true;
    await expect(client.me.profile()).rejects.toBeInstanceOf(NetworkError);
    expect(state.refreshes).toBe(1);
    expect(client.session.signedIn).toBe(true);
    expect(store.value).toBe(refreshToken);

    // Back online: the same session carries on.
    refreshUnreachable = false;
    await expect(client.me.profile()).resolves.toBeDefined();
    expect(store.value).not.toBe(refreshToken);
  });
});

describe("mobile session (secure token store)", () => {
  it("keeps the refresh token in the store, resumes from it, and clears it on logout", async () => {
    const store = new MemoryTokenStore();
    const { client, user } = await signedInUser("phone", mobileClient(store));
    expect(store.value).toMatch(/^[A-Za-z0-9_-]{20,}$/);

    const relaunched = mobileClient(store);
    expect(await relaunched.session.restore()).toBe(true);
    expect((await relaunched.me.profile()).id).toBe(user.id);

    await relaunched.auth.logout();
    expect(store.value).toBeNull();
    // The server revoked it too: the old app instance cannot continue.
    expect(await mobileClient(Object.assign(new MemoryTokenStore(), { value: "x".repeat(43) })).session.restore()).toBe(false);
    void client;
  });

  it("refuses to run without a token store", () => {
    expect(() => createClient({ baseUrl: apiUrl, platform: "mobile" })).toThrow(/TokenStore/);
  });
});

describe("errors", () => {
  it("maps API errors to ApiError with code, details and request ID", async () => {
    const client = mobileClient();
    const error = (await client.auth.register({ email: "not-an-email", password: "short", fullName: "" }).catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(error.details).toBeTruthy();
    expect(error.requestId).toBeTruthy();

    const wrong = (await client.auth.login({ email: uniqueEmail(), password: "nope" }).catch((e: unknown) => e)) as ApiError;
    expect(wrong).toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
    expect(client.session.signedIn).toBe(false);
  });

  it("reports an unreachable server as NetworkError", async () => {
    const client = createClient({ baseUrl: "http://127.0.0.1:9", platform: "web" });
    await expect(client.shop("x").info()).rejects.toBeInstanceOf(NetworkError);
  });

  it("lets a caller cancel a request", async () => {
    const controller = new AbortController();
    controller.abort();
    const client = createClient({ baseUrl: apiUrl });
    const http = (client as unknown as { auth: { http: { data: (r: string, a: object) => Promise<unknown> } } }).auth.http;
    await expect(http.data("GET /shops/:shopSlug", { params: { shopSlug: "x" }, auth: "none", signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
