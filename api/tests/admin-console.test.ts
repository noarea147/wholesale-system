import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, registerUser, registerVerifiedUser, resetDatabase } from "./helpers.js";
import { shopWithOrders } from "./shop-fixture.js";

/** The admin console: details, user support actions, platform-wide orders and emails. Read-only into businesses. */

const testApp = buildTestApp();
const { http, mailer } = testApp;
beforeEach(async () => {
  await resetDatabase();
  mailer.sent.length = 0;
});
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function admin() {
  const user = await registerVerifiedUser(testApp);
  await db.user.update({ where: { id: user.userId }, data: { platformRole: "ADMIN" } });
  return { ...user, auth: bearer(user.accessToken) };
}

describe("business and user details", () => {
  it("shows a business's people, places and activity", async () => {
    const root = await admin();
    const s = await shopWithOrders(testApp);
    const done = await s.order([{ variantId: s.oil, quantity: 2 }]);
    for (const step of ["confirm", "dispatch", "complete"]) await s.step(done.id, step);
    await s.order([{ variantId: s.filter, quantity: 1 }]);

    const detail = (await http().get(`/admin/businesses/${s.businessId}`).set(root.auth).expect(200)).body.data;
    expect(detail.members).toEqual([expect.objectContaining({ userId: s.owner.userId, role: "OWNER" })]);
    expect(detail.locations).toEqual([expect.objectContaining({ name: "Tunis", type: "POINT_OF_SALE" })]);
    expect(detail.counts).toMatchObject({ products: 2, activeProducts: 2, orders: 2, invoices: 1 });
    expect(detail.ordersByStatus).toEqual({ COMPLETED: 1, PENDING: 1 });
    expect(detail.last30Days).toEqual({ completedOrders: 1, completedRevenue: { amount: 97_000, currency: "TND" } });
    await http().get("/admin/businesses/00000000-0000-4000-8000-000000000000").set(root.auth).expect(404);
  });

  it("shows a user's memberships and sign-ins, never secrets", async () => {
    const root = await admin();
    const s = await shopWithOrders(testApp);
    const detail = (await http().get(`/admin/users/${s.owner.userId}`).set(root.auth).expect(200)).body.data;
    expect(detail.memberships).toEqual([expect.objectContaining({ role: "OWNER", business: expect.objectContaining({ id: s.businessId }) })]);
    expect(detail.activeSessions.length).toBeGreaterThan(0);
    expect(JSON.stringify(detail)).not.toMatch(/passwordHash|tokenHash|argon2/);
  });
});

describe("helping a user", () => {
  it("signs them out everywhere, verifies their email, sends a reset link — each audited with the reason", async () => {
    const root = await admin();
    const person = await registerUser(http);
    const url = `/admin/users/${person.userId}`;

    await http().post(`${url}/verify-email`).set(root.auth).send({}).expect(400); // a reason is required
    await http().post(`${url}/verify-email`).set(root.auth).send({ reason: "Confirmed by phone" }).expect(204);
    expect((await db.user.findUniqueOrThrow({ where: { id: person.userId } })).emailVerifiedAt).not.toBeNull();

    await http().post(`${url}/sign-out`).set(root.auth).send({ reason: "Lost phone" }).expect(204);
    await http().get("/users/me").set(bearer(person.accessToken)).expect(401);

    await http().post(`${url}/password-reset`).set(root.auth).send({ reason: "Cannot sign in" }).expect(204);
    await expect.poll(() => mailer.sent.find((m) => m.to === person.email && /reset-password\?token=/.test(m.text))).toBeTruthy();

    const log = (await http().get(`/admin/audit-log?targetId=${person.userId}`).set(root.auth).expect(200)).body.data;
    expect(log.map((e: { action: string; data: { reason: string } }) => [e.action, e.data.reason])).toEqual([
      ["admin.password_reset_sent", "Cannot sign in"],
      ["admin.user_signed_out", "Lost phone"],
      ["admin.user_email_verified", "Confirmed by phone"],
    ]);
    expect((await http().get("/admin/audit-log?action=admin.user_&limit=50").set(root.auth).expect(200)).body.data).toHaveLength(2);

    // A suspended account gets no reset link until restored.
    await http().patch(`${url}/status`).set(root.auth).send({ status: "SUSPENDED", reason: "Abuse" }).expect(204);
    expect((await http().post(`${url}/password-reset`).set(root.auth).send({ reason: "Again" }).expect(422)).body.error.code).toBe("USER_NOT_ACTIVE");
  });
});

describe("platform-wide orders and emails", () => {
  it("finds any order by number, customer or status, and opens it read-only", async () => {
    const root = await admin();
    const s = await shopWithOrders(testApp);
    const placed = await s.order([{ variantId: s.oil, quantity: 1 }]);

    const byName = (await http().get("/admin/orders?q=amira").set(root.auth).expect(200)).body.data;
    expect(byName).toEqual([expect.objectContaining({ id: placed.id, customer: "Amira", status: "PENDING", business: expect.objectContaining({ id: s.businessId }) })]);
    const number = (await db.order.findUniqueOrThrow({ where: { id: placed.id } })).number;
    expect((await http().get(`/admin/orders?q=${number}&businessId=${s.businessId}`).set(root.auth).expect(200)).body.data).toHaveLength(1);
    expect((await http().get("/admin/orders?status=COMPLETED").set(root.auth).expect(200)).body.data).toEqual([]);

    const detail = (await http().get(`/admin/orders/${placed.id}`).set(root.auth).expect(200)).body.data;
    expect(detail).toMatchObject({ id: placed.id, business: { id: s.businessId }, lines: [expect.objectContaining({ sku: "OIL" })] });
  });

  it("shows the email queue and retries a waiting email", async () => {
    const root = await admin();
    mailer.failNext = 1;
    const person = await registerUser(http); // verification email fails once → waits for a retry
    const waiting = (await http().get(`/admin/emails?status=PENDING&q=${encodeURIComponent(person.email)}`).set(root.auth).expect(200)).body.data;
    expect(waiting).toEqual([expect.objectContaining({ to: person.email, status: "PENDING", attempts: 1, lastError: expect.any(String) })]);
    await http().post(`/admin/emails/${waiting[0].id}/retry`).set(root.auth).expect(204);

    const sent = (await http().get("/admin/emails?status=SENT").set(root.auth).expect(200)).body.data;
    expect(sent.length).toBeGreaterThan(0);
    expect((await http().post(`/admin/emails/${sent[0].id}/retry`).set(root.auth).expect(422)).body.error.code).toBe("EMAIL_NOT_WAITING");
  });

  it("figures: new people and businesses this week, what needs attention now", async () => {
    const root = await admin();
    await shopWithOrders(testApp);
    const stats = (await http().get("/admin/stats").set(root.auth).expect(200)).body.data;
    expect(stats.last7Days).toMatchObject({ newUsers: 2, newBusinesses: 1 });
    expect(stats.now).toEqual({ escalatedOrders: 0, waitingEmails: expect.any(Number) });
    expect(stats.suspendedBusinesses).toBe(0);
  });

  it("is admin-only", async () => {
    const s = await shopWithOrders(testApp);
    const user = await registerVerifiedUser(testApp);
    for (const path of [`/admin/businesses/${s.businessId}`, `/admin/users/${user.userId}`, "/admin/orders", "/admin/emails"]) {
      await http().get(path).set(bearer(user.accessToken)).expect(403);
    }
  });
});

describe("support access", () => {
  it("an admin works in any business with owner rights, every change in their own name", async () => {
    const root = await admin();
    const s = await shopWithOrders(testApp);
    const base = `/businesses/${s.businessId}`;

    const business = (await http().get(base).set(root.auth).expect(200)).body.data;
    expect(business).toMatchObject({ myRole: "OWNER", supportAccess: true });
    expect((await http().get(base).set(s.auth).expect(200)).body.data.supportAccess).toBeUndefined();

    await http().patch(base).set(root.auth).send({ deliveryFee: 8_000 }).expect(200);
    const placed = await s.order([{ variantId: s.oil, quantity: 1 }]);
    await http().post(`${base}/orders/${placed.id}/confirm`).set(root.auth).send({}).expect(200);
    await http().get(`${base}/locations/${s.location.id}/stock`).set(root.auth).expect(200); // every location

    // Team management works too (roles are not re-read from a membership the admin does not have).
    const staff = await registerVerifiedUser(testApp);
    await http().post(`${base}/invitations`).set(root.auth).send({ email: staff.email, role: "MANAGER" }).expect(201);

    const updated = await db.auditEvent.findFirstOrThrow({ where: { businessId: s.businessId, action: "business.updated" }, orderBy: { createdAt: "desc" } });
    expect(updated.actorUserId).toBe(root.userId);
    expect(await db.membership.count({ where: { businessId: s.businessId, userId: root.userId } })).toBe(0); // never added as a member
  });

  it("reaches suspended businesses; ends the moment the admin loses the role; never for anyone else", async () => {
    const root = await admin();
    const s = await shopWithOrders(testApp);
    const base = `/businesses/${s.businessId}`;
    await http().patch(`/admin/businesses/${s.businessId}/status`).set(root.auth).send({ status: "SUSPENDED", reason: "Investigation" }).expect(204);
    await http().get(base).set(s.auth).expect(404); // the team is locked out
    await http().get(base).set(root.auth).expect(200); // support is not

    const stranger = await registerVerifiedUser(testApp);
    await http().get(base).set(bearer(stranger.accessToken)).expect(404);

    await db.user.update({ where: { id: root.userId }, data: { platformRole: "USER" } });
    await http().get(base).set(root.auth).expect(404);
  });
});

describe("admin rights", () => {
  it("are granted and removed with a reason; never your own, never the last admin", async () => {
    const root = await admin();
    const person = await registerVerifiedUser(testApp);
    const url = `/admin/users/${person.userId}/platform-role`;

    await http().patch(url).set(root.auth).send({ platformRole: "ADMIN" }).expect(400); // reason required
    await http().patch(url).set(root.auth).send({ platformRole: "ADMIN", reason: "New support colleague" }).expect(204);
    await http().get("/admin/stats").set(bearer(person.accessToken)).expect(200); // applies on the next request

    expect((await http().patch(`/admin/users/${root.userId}/platform-role`).set(root.auth).send({ platformRole: "USER", reason: "Stepping down" }).expect(422)).body.error.code).toBe("SELF_MODERATION");
    await http().patch(url).set(root.auth).send({ platformRole: "USER", reason: "Left the team" }).expect(204);
    await http().get("/admin/stats").set(bearer(person.accessToken)).expect(403);

    const log = (await http().get(`/admin/audit-log?targetId=${person.userId}`).set(root.auth).expect(200)).body.data;
    expect(log.map((e: { action: string }) => e.action)).toEqual(["admin.role_revoked", "admin.role_granted"]);

    const suspended = await registerVerifiedUser(testApp);
    await http().patch(`/admin/users/${suspended.userId}/status`).set(root.auth).send({ status: "SUSPENDED", reason: "Abuse" }).expect(204);
    expect((await http().patch(`/admin/users/${suspended.userId}/platform-role`).set(root.auth).send({ platformRole: "ADMIN", reason: "Oops" }).expect(422)).body.error.code).toBe("USER_NOT_ACTIVE");
  });

  it("two admins removing each other at the same time leave one admin", async () => {
    const a = await admin();
    const b = await admin();
    const results = await Promise.all([
      http().patch(`/admin/users/${b.userId}/platform-role`).set(a.auth).send({ platformRole: "USER", reason: "Race" }),
      http().patch(`/admin/users/${a.userId}/platform-role`).set(b.auth).send({ platformRole: "USER", reason: "Race" }),
    ]);
    expect(await db.user.count({ where: { platformRole: "ADMIN" } })).toBe(1);
    // One wins; the other is refused: LAST_ADMIN under the lock (422), or no longer an admin at all (403).
    const [winner, loser] = results.map((r) => r.status).sort();
    expect(winner).toBe(204);
    expect([403, 422]).toContain(loser);
  });
});
