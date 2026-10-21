import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, PASSWORD, registerUser, resetDatabase } from "./helpers.js";

/** Two API instances behind one load balancer must count sensitive attempts together. */

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

async function failLogins(app: ReturnType<typeof buildTestApp>, email: string, times: number, ipBase: number) {
  for (let i = 0; i < times; i++) {
    await app.http().post("/auth/login").set("X-Forwarded-For", `203.0.113.${ipBase + i}`).send({ email, password: "wrong-password" }).expect(401);
  }
}

describe("shared rate limits (RATE_LIMIT_STORE=postgres)", () => {
  it("add up failed logins across instances", async () => {
    const one = buildTestApp({ rateLimits: true, env: { RATE_LIMIT_STORE: "postgres" } });
    const two = buildTestApp({ rateLimits: true, env: { RATE_LIMIT_STORE: "postgres" } });
    const victim = await registerUser(one.http);

    await failLogins(one, victim.email, 5, 1);
    await failLogins(two, victim.email, 5, 50);
    const blocked = await one.http().post("/auth/login").set("X-Forwarded-For", "198.51.100.7").send({ email: victim.email, password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(await db.rateLimit.count()).toBeGreaterThan(0);
  });

  it("(for contrast) separate memories let an attacker double their attempts", async () => {
    const one = buildTestApp({ rateLimits: true, env: { RATE_LIMIT_STORE: "memory" } });
    const two = buildTestApp({ rateLimits: true, env: { RATE_LIMIT_STORE: "memory" } });
    const victim = await registerUser(one.http);
    await failLogins(one, victim.email, 5, 1);
    await failLogins(two, victim.email, 5, 50);
    await one.http().post("/auth/login").set("X-Forwarded-For", "198.51.100.7").send({ email: victim.email, password: PASSWORD }).expect(200);
  });

  it("successful logins are not counted, and old windows are swept", async () => {
    const app = buildTestApp({ rateLimits: true, env: { RATE_LIMIT_STORE: "postgres" } });
    const user = await registerUser(app.http);
    for (let i = 0; i < 12; i++) await app.http().post("/auth/login").set("X-Forwarded-For", `198.51.100.${i + 1}`).send({ email: user.email, password: PASSWORD }).expect(200);
    await db.$executeRaw`UPDATE rate_limits SET reset_at = reset_at - interval '1 day'`;
    expect(await app.container.jobs.rateLimits.cleanup()).toBeGreaterThan(0);
  });
});
