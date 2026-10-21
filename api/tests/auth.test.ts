import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PASSWORD, buildTestApp, db, registerUser, resetDatabase, uniqueEmail } from "./helpers.js";

const testApp = buildTestApp();
const { http, mailer } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const mobile = { "X-Client-Type": "mobile" };

describe("register", () => {
  it("creates an account, returns a safe user shape, and emails a verification link", async () => {
    const email = uniqueEmail();
    const res = await http()
      .post("/auth/register")
      .set(mobile)
      .send({ email: `  ${email.toUpperCase()} `, password: PASSWORD, fullName: "Amira" })
      .expect(201);

    expect(res.body.data.user).toMatchObject({ email, fullName: "Amira", emailVerified: false, platformRole: "USER" });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash/);
    expect(res.body.data.accessToken).toBeTypeOf("string");
    expect(res.body.data.refreshToken).toBeTypeOf("string");
    expect(mailer.lastTokenFor(email)).toBeTypeOf("string");
  });

  it("rejects a duplicate email", async () => {
    const { email } = await registerUser(http);
    const res = await http().post("/auth/register").send({ email, password: PASSWORD, fullName: "X" }).expect(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("rejects unknown fields such as a self-assigned role", async () => {
    const res = await http()
      .post("/auth/register")
      .send({ email: uniqueEmail(), password: PASSWORD, fullName: "X", platformRole: "ADMIN" })
      .expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("enforces the password policy", async () => {
    await http().post("/auth/register").send({ email: uniqueEmail(), password: "short", fullName: "X" }).expect(400);
  });
});

describe("login", () => {
  it("returns the same error for an unknown email and a wrong password", async () => {
    const { email } = await registerUser(http);
    const wrongPassword = await http().post("/auth/login").send({ email, password: "nope-nope-nope" }).expect(401);
    const unknownEmail = await http()
      .post("/auth/login")
      .send({ email: uniqueEmail(), password: PASSWORD })
      .expect(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it("sets an httpOnly refresh cookie for web clients and keeps the token out of the body", async () => {
    const { email } = await registerUser(http);
    const res = await http().post("/auth/login").send({ email, password: PASSWORD }).expect(200);

    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/refresh_token=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/auth/);
    expect(res.body.data.refreshToken).toBeUndefined();
  });

  it("refuses suspended accounts", async () => {
    const { email, userId } = await registerUser(http);
    await db.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    const res = await http().post("/auth/login").send({ email, password: PASSWORD }).expect(403);
    expect(res.body.error.code).toBe("ACCOUNT_SUSPENDED");
  });
});

describe("access tokens", () => {
  it("authorises requests and rejects missing or tampered tokens", async () => {
    const { accessToken } = await registerUser(http);
    await http().get("/users/me").set("Authorization", `Bearer ${accessToken}`).expect(200);
    await http().get("/users/me").expect(401);
    await http().get("/users/me").set("Authorization", `Bearer ${accessToken}x`).expect(401);
  });

  it("stops working immediately when the user is suspended", async () => {
    const { accessToken, userId } = await registerUser(http);
    await db.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    await http().get("/users/me").set("Authorization", `Bearer ${accessToken}`).expect(403);
  });
});

describe("refresh rotation", () => {
  it("issues a new pair and invalidates the old refresh token", async () => {
    const { refreshToken } = await registerUser(http);

    const first = await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(200);
    const rotated = first.body.data.refreshToken as string;
    expect(rotated).not.toBe(refreshToken);

    await http().post("/auth/refresh").set(mobile).send({ refreshToken: rotated }).expect(200);
  });

  /** Moves the exchange of this refresh token back in time, past the retry grace window. */
  async function ageRotation(refreshToken: string, seconds: number) {
    const { createHash } = await import("node:crypto");
    const tokenHash = createHash("sha256").update(refreshToken).digest("hex");
    const past = new Date(Date.now() - seconds * 1000);
    const { count } = await db.session.updateMany({ where: { tokenHash }, data: { revokedAt: past, rotatedAt: past } });
    expect(count).toBe(1);
  }

  it("revokes the whole session family when an old token is replayed", async () => {
    const { refreshToken, accessToken } = await registerUser(http);
    const rotated = (await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(200)).body.data;
    await ageRotation(refreshToken, 31);

    const replay = await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(401);
    expect(replay.body.error.code).toBe("REFRESH_REUSED");

    // The attacker's copy and the legitimate rotated token are both dead now.
    await http().post("/auth/refresh").set(mobile).send({ refreshToken: rotated.refreshToken }).expect(401);
    await http().get("/users/me").set("Authorization", `Bearer ${rotated.accessToken}`).expect(401);
    await http().get("/users/me").set("Authorization", `Bearer ${accessToken}`).expect(401);
  });

  it("lets a just-exchanged token be retried (lost response, second tab) without signing anyone out", async () => {
    const { refreshToken } = await registerUser(http);
    const first = (await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(200)).body.data;
    // The response above never reached the phone: it retries with the token it still has.
    const retry = (await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(200)).body.data;

    expect(retry.refreshToken).not.toBe(first.refreshToken);
    for (const session of [first, retry]) {
      await http().get("/users/me").set("Authorization", `Bearer ${session.accessToken}`).expect(200);
      await http().post("/auth/refresh").set(mobile).send({ refreshToken: session.refreshToken }).expect(200);
    }
  });

  it("concurrent refreshes with one token all succeed", async () => {
    const { refreshToken } = await registerUser(http);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => http().post("/auth/refresh").set(mobile).send({ refreshToken })),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
  });

  it("gives no retry grace after logout or a password change", async () => {
    const afterLogout = await registerUser(http);
    const rotated = (await http().post("/auth/refresh").set(mobile).send({ refreshToken: afterLogout.refreshToken }).expect(200)).body.data;
    await http().post("/auth/logout").set(mobile).send({ refreshToken: rotated.refreshToken }).expect(204);
    const revived = await http().post("/auth/refresh").set(mobile).send({ refreshToken: afterLogout.refreshToken }).expect(401);
    expect(revived.body.error.code).toBe("REFRESH_REUSED");

    // A thief holding the previous token must not survive the victim's password change.
    const victim = await registerUser(http);
    const current = (await http().post("/auth/refresh").set(mobile).send({ refreshToken: victim.refreshToken }).expect(200)).body.data;
    await http()
      .post("/auth/password/change")
      .set("Authorization", `Bearer ${current.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: "a-brand-new-password" })
      .expect(200);
    const thief = await http().post("/auth/refresh").set(mobile).send({ refreshToken: victim.refreshToken }).expect(401);
    expect(thief.body.error.code).toBe("REFRESH_REUSED"); // detected as theft: the whole login is revoked
  });

  it("works through the cookie for web clients", async () => {
    const { email } = await registerUser(http);
    const agent = (await import("supertest")).default.agent(testApp.app);
    await agent.post("/auth/login").send({ email, password: PASSWORD }).expect(200);
    const res = await agent.post("/auth/refresh").expect(200);
    expect(res.body.data.accessToken).toBeTypeOf("string");
  });
});

describe("logout", () => {
  it("revokes the session so its access token stops working", async () => {
    const { refreshToken, accessToken } = await registerUser(http);
    await http().post("/auth/logout").send({ refreshToken }).expect(204);
    await http().get("/users/me").set("Authorization", `Bearer ${accessToken}`).expect(401);
    await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(401);
  });

  it("logout-all ends every session", async () => {
    const { email, accessToken } = await registerUser(http);
    const other = await http().post("/auth/login").set(mobile).send({ email, password: PASSWORD }).expect(200);
    await http().post("/auth/logout-all").set("Authorization", `Bearer ${accessToken}`).expect(204);
    await http().get("/users/me").set("Authorization", `Bearer ${other.body.data.accessToken}`).expect(401);
  });
});

describe("email verification", () => {
  it("verifies once; the link cannot be reused", async () => {
    const { email, accessToken } = await registerUser(http);
    const token = mailer.lastTokenFor(email);

    await http().post("/auth/email/verify").send({ token }).expect(200);
    const me = await http().get("/users/me").set("Authorization", `Bearer ${accessToken}`).expect(200);
    expect(me.body.data.emailVerified).toBe(true);

    const reuse = await http().post("/auth/email/verify").send({ token }).expect(400);
    expect(reuse.body.error.code).toBe("LINK_INVALID");
  });

  it("only the latest link works after a resend", async () => {
    const { email, accessToken } = await registerUser(http);
    const oldToken = mailer.lastTokenFor(email);
    await http().post("/auth/email/verification").set("Authorization", `Bearer ${accessToken}`).expect(202);
    const newToken = mailer.lastTokenFor(email);

    await http().post("/auth/email/verify").send({ token: oldToken }).expect(400);
    await http().post("/auth/email/verify").send({ token: newToken }).expect(200);
  });

  it("stores only a hash of the token", async () => {
    const { email } = await registerUser(http);
    const token = mailer.lastTokenFor(email);
    const stored = await db.oneTimeToken.findFirst({ where: { user: { email } } });
    expect(stored?.tokenHash).not.toBe(token);
    expect(stored?.tokenHash).toHaveLength(64);
  });
});

describe("password reset", () => {
  it("answers identically whether or not the account exists", async () => {
    const { email } = await registerUser(http);
    const known = await http().post("/auth/password/forgot").send({ email }).expect(202);
    const unknown = await http().post("/auth/password/forgot").send({ email: uniqueEmail() }).expect(202);
    expect(known.body).toEqual(unknown.body);
  });

  it("resets the password once, revokes all sessions, and verifies the email", async () => {
    const { email, accessToken, refreshToken } = await registerUser(http);
    await http().post("/auth/password/forgot").send({ email }).expect(202);
    await new Promise((resolve) => setTimeout(resolve, 20)); // email is sent without awaiting
    const token = mailer.lastTokenFor(email);

    await http().post("/auth/password/reset").send({ token, password: "a-brand-new-password" }).expect(200);
    await http().post("/auth/password/reset").send({ token, password: "another-new-password" }).expect(400);

    await http().get("/users/me").set("Authorization", `Bearer ${accessToken}`).expect(401);
    await http().post("/auth/refresh").set(mobile).send({ refreshToken }).expect(401);
    await http().post("/auth/login").send({ email, password: PASSWORD }).expect(401);
    const login = await http().post("/auth/login").send({ email, password: "a-brand-new-password" }).expect(200);
    expect(login.body.data.user.emailVerified).toBe(true);
  });

  it("rejects expired links", async () => {
    const { email } = await registerUser(http);
    await http().post("/auth/password/forgot").send({ email }).expect(202);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const token = mailer.lastTokenFor(email);
    await db.oneTimeToken.updateMany({ where: { purpose: "PASSWORD_RESET" }, data: { expiresAt: new Date(0) } });

    await http().post("/auth/password/reset").send({ token, password: "a-brand-new-password" }).expect(400);
  });
});

describe("change password", () => {
  it("requires the current password and signs out other sessions only", async () => {
    const { email, accessToken } = await registerUser(http);
    const other = await http().post("/auth/login").set(mobile).send({ email, password: PASSWORD }).expect(200);
    const auth = { Authorization: `Bearer ${accessToken}` };

    const wrong = await http()
      .post("/auth/password/change")
      .set(auth)
      .send({ currentPassword: "wrong-password", newPassword: "a-brand-new-password" })
      .expect(400);
    expect(wrong.body.error.code).toBe("INVALID_CURRENT_PASSWORD");

    await http()
      .post("/auth/password/change")
      .set(auth)
      .send({ currentPassword: PASSWORD, newPassword: "a-brand-new-password" })
      .expect(200);

    await http().get("/users/me").set(auth).expect(200);
    await http().get("/users/me").set("Authorization", `Bearer ${other.body.data.accessToken}`).expect(401);
  });
});

describe("rate limiting", () => {
  it("throttles credential endpoints", async () => {
    const limited = buildTestApp({ rateLimits: true });
    const attempts = Array.from({ length: 21 }, () =>
      limited.http().post("/auth/login").send({ email: uniqueEmail(), password: "whatever-password" }),
    );
    const statuses = (await Promise.all(attempts)).map((res) => res.status);
    expect(statuses).toContain(429);
  });
});
