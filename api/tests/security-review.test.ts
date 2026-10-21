import { Writable } from "node:stream";
import { pino } from "pino";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, PASSWORD, registerUser, resetDatabase, uniqueEmail } from "./helpers.js";

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

describe("finding 1 — secrets never reach the access logs", () => {
  it("redacts tokens in logged URLs and logs no headers at all", async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildTestApp({ logger: pino({ level: "info" }, sink) });

    await app.http().get("/invitations/preview?token=SECRET-INVITE-TOKEN-1234567890").set("Authorization", "Bearer SECRET-BEARER");
    await app.http().get("/shops/x/orders/00000000-0000-4000-8000-000000000000/invoice.pdf?token=SECRET-ORDER-TOKEN-123456");

    const logged = lines.join("");
    expect(logged).toContain("/invitations/preview?token=[redacted]");
    expect(logged).not.toMatch(/SECRET-INVITE|SECRET-ORDER|SECRET-BEARER/);
  });
});

describe("finding 2 — brute force is limited per account, not just per IP", () => {
  it("blocks an account after 10 failed logins spread over 10 IPs, without affecting other accounts", async () => {
    const app = buildTestApp({ rateLimits: true });
    const victim = await registerUser(app.http);
    const bystander = await registerUser(app.http);

    for (let i = 0; i < 10; i++) {
      await app
        .http()
        .post("/auth/login")
        .set("X-Forwarded-For", `203.0.113.${i + 1}`)
        .send({ email: victim.email, password: "wrong-password" })
        .expect(401);
    }
    const blocked = await app
      .http()
      .post("/auth/login")
      .set("X-Forwarded-For", "198.51.100.77")
      .send({ email: victim.email.toUpperCase(), password: PASSWORD }); // even the right password, any IP, any casing
    expect(blocked.status).toBe(429);

    await app.http().post("/auth/login").set("X-Forwarded-For", "198.51.100.78").send({ email: bystander.email, password: PASSWORD }).expect(200);
  });

  it("successful logins never count against the account", async () => {
    const app = buildTestApp({ rateLimits: true });
    const user = await registerUser(app.http);
    for (let i = 0; i < 12; i++) {
      await app.http().post("/auth/login").set("X-Forwarded-For", `192.0.2.${i + 1}`).send({ email: user.email, password: PASSWORD }).expect(200);
    }
  });

  it("limits password-reset emails per address (no inbox flooding from many IPs)", async () => {
    const app = buildTestApp({ rateLimits: true });
    const target = uniqueEmail("target");
    for (let i = 0; i < 3; i++) {
      await app.http().post("/auth/password/forgot").set("X-Forwarded-For", `203.0.113.${50 + i}`).send({ email: target }).expect(202);
    }
    await app.http().post("/auth/password/forgot").set("X-Forwarded-For", "203.0.113.99").send({ email: target }).expect(429);
  });
});

describe("finding 3 — personal data is never cached", () => {
  it("marks API responses no-store; only the public catalogue opts into caching", async () => {
    const app = buildTestApp();
    const { owner, shopSlug } = await ownerWithBusiness(app);
    const me = await app.http().get("/users/me").set("Authorization", `Bearer ${owner.accessToken}`).expect(200);
    expect(me.headers["cache-control"]).toBe("no-store");
    const catalogue = await app.http().get(`/shops/${shopSlug}/products`).expect(200);
    expect(catalogue.headers["cache-control"]).toBe("public, max-age=60");
  });
});

describe("finding 4 — the client IP depends on the configured proxy depth", () => {
  it("with two proxies, the client IP is the one the outer proxy saw", async () => {
    const app = buildTestApp({ rateLimits: true, env: { TRUST_PROXY_HOPS: 2 } });
    // Same real client (203.0.113.5) behind CDN → load balancer: 21 attempts trip the per-IP limit (20).
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      const res = await app
        .http()
        .post("/auth/register")
        .set("X-Forwarded-For", `203.0.113.5, 10.0.0.${i + 1}`)
        .send({ email: "x", password: "y", fullName: "z" });
      statuses.push(res.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });
});
