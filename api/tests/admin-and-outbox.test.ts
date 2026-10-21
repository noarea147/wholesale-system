import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, ownerWithBusiness, PASSWORD, registerUser, registerVerifiedUser, resetDatabase, uniqueEmail } from "./helpers.js";

const testApp = buildTestApp();
const { http, mailer, container } = testApp;

beforeEach(async () => {
  await resetDatabase();
  mailer.sent.length = 0;
  mailer.failNext = 0;
});
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function admin() {
  const user = await registerVerifiedUser(testApp);
  await db.user.update({ where: { id: user.userId }, data: { platformRole: "ADMIN" } });
  return { ...user, auth: bearer(user.accessToken) };
}

describe("platform admin", () => {
  it("is closed to everyone else", async () => {
    const user = await registerVerifiedUser(testApp);
    await http().get("/admin/stats").set(bearer(user.accessToken)).expect(403);
    await http().get("/admin/stats").expect(401);
  });

  it("suspending a business locks out its team and closes its shop; restoring reopens it", async () => {
    const root = await admin();
    const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
    const url = `/admin/businesses/${businessId}/status`;

    await http().patch(url).set(root.auth).send({ status: "SUSPENDED" }).expect(400); // reason required
    await http().patch(url).set(root.auth).send({ status: "SUSPENDED", reason: "Fraud reports" }).expect(204);
    await http().get(`/businesses/${businessId}`).set(bearer(owner.accessToken)).expect(404);
    await http().get(`/shops/${shopSlug}`).expect(404);

    await http().patch(url).set(root.auth).send({ status: "ACTIVE", reason: "Cleared" }).expect(204);
    await http().get(`/shops/${shopSlug}`).expect(200);

    const log = (await http().get(`/admin/audit-log?businessId=${businessId}`).set(root.auth).expect(200)).body.data;
    expect(log.map((e: { action: string; data: { reason?: string } }) => [e.action, e.data.reason])).toEqual([
      ["admin.business_restored", "Cleared"],
      ["admin.business_suspended", "Fraud reports"],
    ]);
  });

  it("suspending a user ends their sessions at once", async () => {
    const root = await admin();
    const user = await registerVerifiedUser(testApp);
    await http().patch(`/admin/users/${user.userId}/status`).set(root.auth).send({ status: "SUSPENDED", reason: "Spam" }).expect(204);

    await http().get("/users/me").set(bearer(user.accessToken)).expect(401);
    const login = await http().post("/auth/login").send({ email: user.email, password: PASSWORD }).expect(403);
    expect(login.body.error.code).toBe("ACCOUNT_SUSPENDED");
  });

  it("cannot suspend itself or another admin", async () => {
    const root = await admin();
    const other = await admin();
    const self = await http().patch(`/admin/users/${root.userId}/status`).set(root.auth).send({ status: "SUSPENDED", reason: "Oops" });
    expect(self.body.error.code).toBe("SELF_MODERATION");
    const peer = await http().patch(`/admin/users/${other.userId}/status`).set(root.auth).send({ status: "SUSPENDED", reason: "Coup" });
    expect(peer.body.error.code).toBe("TARGET_IS_ADMIN");
  });

  it("lists and searches businesses and users, and reports per-currency stats", async () => {
    const root = await admin();
    await ownerWithBusiness(testApp, "TND");
    await ownerWithBusiness(testApp, "EUR");

    const businesses = (await http().get("/admin/businesses?q=shop").set(root.auth).expect(200)).body.data;
    expect(businesses).toHaveLength(2);
    expect(businesses[0]).toMatchObject({ members: 1, orders: 0 });

    const users = (await http().get(`/admin/users?q=${encodeURIComponent(root.email)}`).set(root.auth).expect(200)).body.data;
    expect(users).toMatchObject([{ email: root.email, platformRole: "ADMIN" }]);
    expect(JSON.stringify(users)).not.toMatch(/password/i);

    const stats = (await http().get("/admin/stats").set(root.auth).expect(200)).body.data;
    expect(stats).toMatchObject({ activeBusinesses: 2, last30Days: { completedRevenue: [] } });
  });

  it("business audit logs are for owners only", async () => {
    const { owner, businessId } = await ownerWithBusiness(testApp);
    const manager = await registerVerifiedUser(testApp);
    await addMember(testApp, bearer(owner.accessToken), businessId, manager, "MANAGER");
    await http().get(`/businesses/${businessId}/audit-log`).set(bearer(manager.accessToken)).expect(403);
    await http().get(`/businesses/${businessId}/audit-log`).set(bearer(owner.accessToken)).expect(200);
  });

  it("audit entries cannot be altered", async () => {
    const { businessId, owner } = await ownerWithBusiness(testApp);
    await http().patch(`/businesses/${businessId}`).set(bearer(owner.accessToken)).send({ deliveryFee: 5000 }).expect(200);
    const entry = await db.auditEvent.findFirstOrThrow({ where: { businessId } });
    expect(entry).toMatchObject({ action: "business.updated", data: { changes: { deliveryFee: 5000 } } });
    await expect(db.auditEvent.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
  });
});

describe("email outbox", () => {
  it("an SMTP outage does not lose the email: the worker retries it", async () => {
    mailer.failNext = 1;
    const user = await registerUser(http);
    expect(mailer.sent).toHaveLength(0);

    const pending = await db.outboxEmail.findFirstOrThrow({ where: { to: user.email } });
    expect(pending).toMatchObject({ status: "PENDING", attempts: 1, lastError: "SMTP unavailable" });

    expect(await container.jobs.emails.deliverDue(new Date())).toBe(0); // backing off
    expect(await container.jobs.emails.deliverDue(new Date(Date.now() + 2 * 60_000))).toBe(1);
    expect(mailer.sent.map((m) => m.to)).toEqual([user.email]);
  });

  it("never keeps a usable link in the database once delivered", async () => {
    const user = await registerUser(http);
    const token = mailer.lastTokenFor(user.email);
    const row = await db.outboxEmail.findFirstOrThrow({ where: { to: user.email } });
    expect(row.status).toBe("SENT");
    expect(row.html + row.text).not.toContain(token);
  });

  it("gives up after 5 attempts and erases the content", async () => {
    mailer.failNext = 100;
    const user = await registerUser(http);
    let now = Date.now();
    for (let i = 0; i < 6; i++) {
      now += 60 * 60_000;
      await container.jobs.emails.deliverDue(new Date(now));
    }
    const row = await db.outboxEmail.findFirstOrThrow({ where: { to: user.email } });
    expect(row).toMatchObject({ status: "FAILED", attempts: 5 });
    expect(row.text).toMatch(/erased/);
  });

  it("guests are emailed when the shop moves their order forward", async () => {
    const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
    const auth = bearer(owner.accessToken);
    const base = `/businesses/${businessId}`;
    const pos = (
      await http()
        .post(`${base}/locations`)
        .set(auth)
        .send({ type: "POINT_OF_SALE", name: "Tunis", code: "TUN", addressLine: "Rue 1", city: "Tunis", country: "TN", latitude: 36.8, longitude: 10.18 })
        .expect(201)
    ).body.data;
    const product = (
      await http().post(`${base}/products`).set(auth).send({ name: "Oil", variants: [{ sku: "OIL", name: "1 L", price: 45_000 }] }).expect(201)
    ).body.data;
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
    const variantId = product.variants[0].id;
    await http().post(`${base}/locations/${pos.id}/stock/receipts`).set(auth).send({ lines: [{ variantId, quantity: 5 }] }).expect(204);

    const guestEmail = uniqueEmail("guest");
    const { order, accessToken } = (
      await http()
        .post(`/shops/${shopSlug}/checkout`)
        .set("Idempotency-Key", randomUUID())
        .send({
          contact: { name: "Sami", phone: "+216 20 000 000", email: guestEmail },
          lines: [{ variantId, quantity: 1 }],
          fulfilment: { type: "PICKUP", locationId: pos.id },
        })
        .expect(201)
    ).body.data;

    await http().post(`${base}/orders/${order.id}/confirm`).set(auth).send({}).expect(200);
    await http().post(`${base}/orders/${order.id}/cancel`).set(auth).send({ reason: "Out of the colour you chose" }).expect(200);

    const toGuest = mailer.sent.filter((m) => m.to === guestEmail);
    expect(toGuest.map((m) => m.subject)).toEqual([
      expect.stringMatching(/order #1 received/),
      expect.stringMatching(/order #1 has been confirmed/),
      expect.stringMatching(/order #1 has been cancelled/),
    ]);
    expect(toGuest[2]!.text).toContain("Out of the colour you chose");
    expect(toGuest[1]!.text).toContain(accessToken); // the tracking link works for guests
  });
});
