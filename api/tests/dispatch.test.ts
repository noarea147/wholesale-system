import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, registerVerifiedUser, resetDatabase, addMember } from "./helpers.js";

const testApp = buildTestApp();
const { http, container } = testApp;
const dispatch = container.jobs.dispatch;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const CUSTOMER = { latitude: 36.84, longitude: 10.2 }; // Tunis
const deliverTo = { type: "DELIVERY", address: "12 Rue de Marseille", city: "Tunis", ...CUSTOMER };
const contact = { name: "Amira", phone: "+216 20 123 456" };

/**
 * Business (confirm within 5 minutes) with three locations, nearest first from the customer:
 * Tunis POS, Sousse POS (≈115 km), Warehouse (no coordinates → ranked last). Staff at Tunis and Sousse.
 */
async function setup() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;

  const location = async (body: object) =>
    (await http().post(`${base}/locations`).set(auth).send({ addressLine: "Rue 1", country: "TN", ...body }).expect(201)).body.data;
  const tunis = await location({ type: "POINT_OF_SALE", name: "Tunis", code: "TUN", city: "Tunis", latitude: 36.8065, longitude: 10.1815 });
  const sousse = await location({ type: "POINT_OF_SALE", name: "Sousse", code: "SOU", city: "Sousse", latitude: 35.8256, longitude: 10.6084 });
  const warehouse = await location({ type: "WAREHOUSE", name: "Warehouse", code: "WH", city: "Ben Arous" });

  const product = (
    await http()
      .post(`${base}/products`)
      .set(auth)
      .send({ name: "Engine Oil", variants: [{ sku: "OIL-1L", name: "1 L", price: 45_000 }] })
      .expect(201)
  ).body.data;
  await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
  const variantId = product.variants[0].id as string;
  for (const loc of [tunis, sousse, warehouse]) {
    await http().post(`${base}/locations/${loc.id}/stock/receipts`).set(auth).send({ lines: [{ variantId, quantity: 10 }] }).expect(204);
  }

  const staffAt = async (locationId: string) => {
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, auth, businessId, staff, "STAFF");
    await http().put(`${base}/locations/${locationId}/members`).set(auth).send({ userIds: [staff.userId] }).expect(200);
    return { ...staff, auth: bearer(staff.accessToken) };
  };
  const tunisStaff = await staffAt(tunis.id);
  const sousseStaff = await staffAt(sousse.id);

  return { owner, auth, base, businessId, shopSlug, tunis, sousse, warehouse, variantId, tunisStaff, sousseStaff };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function order(s: Setup, fulfilment: object = deliverTo, quantity = 2) {
  const res = await http()
    .post(`/shops/${s.shopSlug}/checkout`)
    .set("Idempotency-Key", randomUUID())
    .send({ contact, lines: [{ variantId: s.variantId, quantity }], fulfilment })
    .expect(201);
  return res.body.data.order.id as string;
}

const reservedAt = async (locationId: string, variantId: string) =>
  (await db.stockLevel.findUnique({ where: { locationId_variantId: { locationId, variantId } } }))?.reserved ?? 0;

const notificationsOf = (userId: string) =>
  db.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }).then((rows) => rows.map((n) => n.type));

describe("assignment at checkout", () => {
  it("sets a deadline and notifies only the people of that location", async () => {
    const s = await setup();
    const before = Date.now();
    const orderId = await order(s);

    const saved = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(saved.locationId).toBe(s.tunis.id);
    expect(saved.triedLocationIds).toEqual([s.tunis.id]);
    const deadline = saved.confirmDeadline!.getTime();
    expect(deadline).toBeGreaterThanOrEqual(before + 5 * 60_000 - 1000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 5 * 60_000 + 1000);

    expect(await notificationsOf(s.owner.userId)).toEqual(["ORDER_ASSIGNED"]);
    expect(await notificationsOf(s.tunisStaff.userId)).toEqual(["ORDER_ASSIGNED"]);
    expect(await notificationsOf(s.sousseStaff.userId)).toEqual([]);
  });

  it("uses the business's own confirmation time", async () => {
    const s = await setup();
    await http().patch(s.base).set(s.auth).send({ orderConfirmationMinutes: 30 }).expect(200);
    const saved = await db.order.findUniqueOrThrow({ where: { id: await order(s) } });
    expect(saved.confirmDeadline!.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
  });

  it("validates the setting", async () => {
    const s = await setup();
    await http().patch(s.base).set(s.auth).send({ orderConfirmationMinutes: 0 }).expect(400);
    await http().patch(s.base).set(s.auth).send({ orderConfirmationMinutes: 1.5 }).expect(400);
    await http().patch(s.base).set(s.auth).send({ timezone: "Mars/Olympus" }).expect(400);
    await http().patch(s.base).set(s.auth).send({ timezone: "Africa/Tunis" }).expect(200);
  });
});

describe("timeouts", () => {
  it("nothing happens before the deadline", async () => {
    const s = await setup();
    await order(s);
    expect(await dispatch.processDue(minutesFromNow(4))).toBe(0);
  });

  it("tries each location once, nearest first, then escalates — never loops", async () => {
    const s = await setup();
    const orderId = await order(s);
    const at = (id: string) => db.order.findUniqueOrThrow({ where: { id } });

    expect(await dispatch.processDue(minutesFromNow(6))).toBe(1);
    expect((await at(orderId)).locationId).toBe(s.sousse.id);
    expect(await reservedAt(s.tunis.id, s.variantId)).toBe(0);
    expect(await reservedAt(s.sousse.id, s.variantId)).toBe(2);

    expect(await dispatch.processDue(minutesFromNow(12))).toBe(1);
    expect((await at(orderId)).locationId).toBe(s.warehouse.id);

    expect(await dispatch.processDue(minutesFromNow(18))).toBe(1);
    const escalated = await at(orderId);
    expect(escalated).toMatchObject({ status: "PENDING", locationId: s.warehouse.id, rerouteCount: 2, confirmDeadline: null });
    expect(escalated.escalatedAt).not.toBeNull();
    expect(escalated.triedLocationIds).toEqual([s.tunis.id, s.sousse.id, s.warehouse.id]);

    // Escalated orders are not picked up again.
    expect(await dispatch.processDue(minutesFromNow(60))).toBe(0);

    const history = await db.orderEvent.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
    expect(history.map((e) => [e.actor, e.note])).toEqual([
      ["CUSTOMER", null],
      ["SYSTEM", "Tunis did not confirm in time → moved to Sousse"],
      ["SYSTEM", "Sousse did not confirm in time → moved to Warehouse"],
      ["SYSTEM", "Warehouse did not confirm in time; no other location can take it → escalated to managers"],
    ]);

    expect(await notificationsOf(s.sousseStaff.userId)).toEqual(["ORDER_ASSIGNED"]);
    expect(await notificationsOf(s.owner.userId)).toEqual([
      "ORDER_ASSIGNED",
      "ORDER_ASSIGNED",
      "ORDER_REROUTED",
      "ORDER_ASSIGNED",
      "ORDER_REROUTED",
      "ORDER_ESCALATED",
    ]);
  });

  it("a confirmed order is never moved", async () => {
    const s = await setup();
    const orderId = await order(s);
    await http().post(`${s.base}/orders/${orderId}/confirm`).set(s.tunisStaff.auth).send({}).expect(200);

    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).confirmDeadline).toBeNull();
    expect(await dispatch.processDue(minutesFromNow(60))).toBe(0);
  });

  it("a pickup order is escalated, not moved (the customer chose that shop)", async () => {
    const s = await setup();
    const orderId = await order(s, { type: "PICKUP", locationId: s.tunis.id });

    expect(await dispatch.processDue(minutesFromNow(6))).toBe(1);
    const saved = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(saved.locationId).toBe(s.tunis.id);
    expect(saved.escalatedAt).not.toBeNull();
    expect(await reservedAt(s.tunis.id, s.variantId)).toBe(2);
  });

  it("two workers on the same due order: it moves exactly once", async () => {
    const s = await setup();
    const orderId = await order(s);
    const now = minutesFromNow(6);

    const handled = await Promise.all([dispatch.processDue(now), dispatch.processDue(now), dispatch.processDue(now)]);
    expect(handled.reduce((a, b) => a + b, 0)).toBe(1);

    const saved = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(saved).toMatchObject({ locationId: s.sousse.id, rerouteCount: 1 });
    expect(await reservedAt(s.tunis.id, s.variantId)).toBe(0);
    expect(await reservedAt(s.sousse.id, s.variantId)).toBe(2);
  });

  it("skips locations that lack the stock", async () => {
    const s = await setup();
    await http()
      .post(`${s.base}/locations/${s.sousse.id}/stock/adjustments`)
      .set(s.auth)
      .send({ reason: "STOCK_COUNT", lines: [{ variantId: s.variantId, countedQuantity: 1 }] })
      .expect(204);
    const orderId = await order(s, deliverTo, 2);

    await dispatch.processDue(minutesFromNow(6));
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).locationId).toBe(s.warehouse.id);
  });
});

describe("reject and reassign", () => {
  it("a store can reject a delivery order with a reason; it moves on immediately", async () => {
    const s = await setup();
    const orderId = await order(s);
    const url = `${s.base}/orders/${orderId}`;

    await http().post(`${url}/reject`).set(s.tunisStaff.auth).send({}).expect(400);
    await http().post(`${url}/reject`).set(s.sousseStaff.auth).send({ reason: "No driver" }).expect(404); // not their order
    await http().post(`${url}/reject`).set(s.tunisStaff.auth).send({ reason: "No driver today" }).expect(204);

    const saved = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(saved.locationId).toBe(s.sousse.id);
    await http().get(url).set(s.tunisStaff.auth).expect(404); // it is no longer theirs
    await http().get(url).set(s.sousseStaff.auth).expect(200);

    const lastEvent = await db.orderEvent.findFirstOrThrow({ where: { orderId }, orderBy: { createdAt: "desc" } });
    expect(lastEvent).toMatchObject({ actor: "STAFF", actorUserId: s.tunisStaff.userId });
    expect(lastEvent.note).toContain("Rejected by Tunis: No driver today");
  });

  it("pickup orders cannot be rejected, and confirmed orders cannot be moved", async () => {
    const s = await setup();
    const pickup = await order(s, { type: "PICKUP", locationId: s.tunis.id });
    const res = await http().post(`${s.base}/orders/${pickup}/reject`).set(s.tunisStaff.auth).send({ reason: "Busy" }).expect(422);
    expect(res.body.error.code).toBe("PICKUP_NOT_REROUTABLE");

    const delivery = await order(s);
    await http().post(`${s.base}/orders/${delivery}/confirm`).set(s.auth).send({}).expect(200);
    await http().post(`${s.base}/orders/${delivery}/reject`).set(s.auth).send({ reason: "Busy" }).expect(422);
  });

  it("a manager resolves an escalated order by reassigning it", async () => {
    const s = await setup();
    const orderId = await order(s, { type: "PICKUP", locationId: s.tunis.id });
    await dispatch.processDue(minutesFromNow(6)); // escalated
    const url = `${s.base}/orders/${orderId}`;

    expect((await http().get(url).set(s.auth).expect(200)).body.data.dispatch.escalated).toBe(true);
    await http().post(`${url}/reassign`).set(s.tunisStaff.auth).send({ locationId: s.sousse.id }).expect(403);

    const res = await http().post(`${url}/reassign`).set(s.auth).send({ locationId: s.sousse.id }).expect(200);
    expect(res.body.data.dispatch).toMatchObject({ escalated: false, rerouteCount: 1 });
    expect(res.body.data.dispatch.confirmBy).not.toBeNull();
    expect(await reservedAt(s.tunis.id, s.variantId)).toBe(0);
    expect(await reservedAt(s.sousse.id, s.variantId)).toBe(2);
    expect(await notificationsOf(s.sousseStaff.userId)).toEqual(["ORDER_ASSIGNED"]);
  });

  it("refuses to reassign to a location without stock", async () => {
    const s = await setup();
    const orderId = await order(s, deliverTo, 10);
    await http()
      .post(`${s.base}/locations/${s.sousse.id}/stock/adjustments`)
      .set(s.auth)
      .send({ reason: "STOCK_COUNT", lines: [{ variantId: s.variantId, countedQuantity: 3 }] })
      .expect(204);
    const res = await http().post(`${s.base}/orders/${orderId}/reassign`).set(s.auth).send({ locationId: s.sousse.id }).expect(422);
    expect(res.body.error.code).toBe("LOCATION_UNAVAILABLE");
  });
});

describe("delivery radius and opening hours", () => {
  it("only locations that reach the address can deliver", async () => {
    const s = await setup();
    await http().patch(`${s.base}/locations/${s.tunis.id}`).set(s.auth).send({ deliveryRadiusKm: 1 }).expect(200); // customer ≈ 4 km away
    const orderId = await order(s);
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).locationId).toBe(s.sousse.id);

    for (const loc of [s.sousse, s.warehouse]) {
      await http().patch(`${s.base}/locations/${loc.id}`).set(s.auth).send({ deliveryRadiusKm: 1 }).expect(200);
    }
    const res = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.variantId, quantity: 1 }], fulfilment: deliverTo })
      .expect(422);
    expect(res.body.error.code).toBe("OUT_OF_DELIVERY_AREA");
  });

  it("a location that is never open is skipped for delivery", async () => {
    const s = await setup();
    await http().patch(`${s.base}/locations/${s.tunis.id}`).set(s.auth).send({ openingHours: {} }).expect(200);
    const orderId = await order(s);
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).locationId).toBe(s.sousse.id);
  });

  it("stores and validates opening hours", async () => {
    const s = await setup();
    const hours = { mon: [["08:00", "12:00"], ["14:00", "18:00"]], sat: [["09:00", "13:00"]] };
    const res = await http().patch(`${s.base}/locations/${s.tunis.id}`).set(s.auth).send({ openingHours: hours }).expect(200);
    expect(res.body.data.openingHours).toEqual(hours);

    await http().patch(`${s.base}/locations/${s.tunis.id}`).set(s.auth).send({ openingHours: { mon: [["22:00", "02:00"]] } }).expect(400);
    const cleared = await http().patch(`${s.base}/locations/${s.tunis.id}`).set(s.auth).send({ openingHours: null }).expect(200);
    expect(cleared.body.data.openingHours).toBeNull();
  });
});

describe("time zones", () => {
  it("raw-SQL timestamps are UTC even when the database session is not", async () => {
    const s = await setup();
    const before = Date.now();
    await http()
      .post(`${s.base}/locations/${s.tunis.id}/stock/receipts`)
      .set(s.auth)
      .send({ lines: [{ variantId: s.variantId, quantity: 1 }] })
      .expect(204);

    const level = await db.stockLevel.findUniqueOrThrow({
      where: { locationId_variantId: { locationId: s.tunis.id, variantId: s.variantId } },
    });
    // Written by raw SQL. Must be "now" whatever the session zone (this dev database runs in Africa/Tunis).
    expect(Math.abs(level.updatedAt.getTime() - before)).toBeLessThan(60_000);
  });
});
