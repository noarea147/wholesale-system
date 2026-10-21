import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, registerUser, registerVerifiedUser, resetDatabase, addMember } from "./helpers.js";

const testApp = buildTestApp();
const { http, mailer } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

// Tunis centre, and a customer a few km away.
const TUNIS = { latitude: 36.8065, longitude: 10.1815 };
const CUSTOMER_IN_TUNIS = { latitude: 36.84, longitude: 10.2 };

/**
 * A shop with: delivery fee 7.000 TND, free from 200.000; a warehouse with no coordinates,
 * a point of sale in Tunis and one in Sousse; Engine Oil 1 L (45.000) and 5 L (190.000).
 */
async function shop() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;

  await http().patch(base).set(auth).send({ deliveryFee: 7_000, freeDeliveryThreshold: 200_000 }).expect(200);

  const location = async (body: object) => (await http().post(`${base}/locations`).set(auth).send(body).expect(201)).body.data;
  const address = { addressLine: "Rue 1", country: "TN" };
  const warehouse = await location({ type: "WAREHOUSE", name: "Warehouse", code: "WH", city: "Ben Arous", ...address });
  const tunis = await location({ type: "POINT_OF_SALE", name: "Tunis", code: "POS-TUN", city: "Tunis", ...address, ...TUNIS });
  const sousse = await location({
    type: "POINT_OF_SALE",
    name: "Sousse",
    code: "POS-SOU",
    city: "Sousse",
    ...address,
    latitude: 35.8256,
    longitude: 10.6084,
  });

  const product = (
    await http()
      .post(`${base}/products`)
      .set(auth)
      .send({
        name: "Engine Oil",
        variants: [
          { sku: "OIL-1L", name: "1 L", price: 45_000 },
          { sku: "OIL-5L", name: "5 L", price: 190_000 },
        ],
      })
      .expect(201)
  ).body.data;
  await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
  const [oneLitre, fiveLitre] = product.variants as { id: string }[];

  const stock = async (locationId: string, variantId: string, quantity: number) =>
    http()
      .post(`${base}/locations/${locationId}/stock/receipts`)
      .set(auth)
      .send({ lines: [{ variantId, quantity }] })
      .expect(204);

  return { owner, auth, base, businessId, shopSlug, warehouse, tunis, sousse, product, oneLitre: oneLitre!, fiveLitre: fiveLitre!, stock };
}

type Shop = Awaited<ReturnType<typeof shop>>;

const contact = { name: "Amira Ben Ali", phone: "+216 20 123 456", email: "amira@example.com" };
const deliverTo = { type: "DELIVERY", address: "12 Rue de Marseille", city: "Tunis", ...CUSTOMER_IN_TUNIS };

function checkout(s: Shop, body: object, options: { key?: string; token?: string } = {}) {
  const req = http()
    .post(`/shops/${s.shopSlug}/checkout`)
    .set("Idempotency-Key", options.key ?? randomUUID());
  if (options.token) req.set(bearer(options.token));
  return req.send({ contact, ...body });
}

async function level(locationId: string, variantId: string) {
  const row = await db.stockLevel.findUnique({ where: { locationId_variantId: { locationId, variantId } } });
  return { onHand: row?.onHand ?? 0, reserved: row?.reserved ?? 0 };
}

describe("quote", () => {
  it("prices from the database, adds the delivery fee and picks the nearest location", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    await s.stock(s.sousse.id, s.oneLitre.id, 10);

    const res = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.oneLitre.id, quantity: 2 }], fulfilment: deliverTo })
      .expect(200);

    expect(res.body.data).toMatchObject({
      pricing: "RETAIL",
      subtotal: { amount: 90_000, currency: "TND" },
      deliveryFee: { amount: 7_000 },
      total: { amount: 97_000 },
      fulfilment: { type: "DELIVERY", location: { name: "Tunis" } },
    });
  });

  it("makes delivery free above the threshold", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.fiveLitre.id, 5);
    const res = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.fiveLitre.id, quantity: 2 }], fulfilment: deliverTo })
      .expect(200);
    expect(res.body.data.deliveryFee.amount).toBe(0);
    expect(res.body.data.total.amount).toBe(380_000);
  });

  it("ignores any price a client tries to send", async () => {
    const s = await shop();
    await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.oneLitre.id, quantity: 1, price: 1 }], fulfilment: deliverTo })
      .expect(400);
  });

  it("explains what is out of stock", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 3);
    const res = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.oneLitre.id, quantity: 5 }], fulfilment: deliverTo })
      .expect(422);
    expect(res.body.error).toMatchObject({
      code: "OUT_OF_STOCK",
      details: { lines: [{ variantId: s.oneLitre.id, requested: 5, available: 3 }] },
    });
  });

  it("never splits an order: each line in stock somewhere is not enough", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 5);
    await s.stock(s.sousse.id, s.fiveLitre.id, 5);
    const res = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({
        lines: [
          { variantId: s.oneLitre.id, quantity: 1 },
          { variantId: s.fiveLitre.id, quantity: 1 },
        ],
        fulfilment: deliverTo,
      })
      .expect(422);
    expect(res.body.error).toMatchObject({ code: "OUT_OF_STOCK", details: { lines: [] } });
  });

  it("refuses unpublished items and disabled fulfilment methods", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 5);
    await http().patch(`${s.base}/products/${s.product.id}`).set(s.auth).send({ status: "DRAFT" }).expect(200);
    const unavailable = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo })
      .expect(422);
    expect(unavailable.body.error.code).toBe("ITEM_UNAVAILABLE");

    await http().patch(`${s.base}/products/${s.product.id}`).set(s.auth).send({ status: "ACTIVE" }).expect(200);
    await http().patch(s.base).set(s.auth).send({ deliveryEnabled: false }).expect(200);
    const disabled = await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo })
      .expect(422);
    expect(disabled.body.error.code).toBe("FULFILMENT_UNAVAILABLE");
  });

  it("pickup must be at an active point of sale of this shop, not a warehouse", async () => {
    const s = await shop();
    await s.stock(s.warehouse.id, s.oneLitre.id, 5);
    await http()
      .post(`/shops/${s.shopSlug}/checkout/quote`)
      .send({ lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: { type: "PICKUP", locationId: s.warehouse.id } })
      .expect(404);

    const pickups = (await http().get(`/shops/${s.shopSlug}/pickup-locations`).expect(200)).body.data;
    expect(pickups.map((p: { name: string }) => p.name)).toEqual(["Sousse", "Tunis"]);
  });
});

describe("guest checkout (cash on delivery)", () => {
  it("places the order, reserves stock, numbers it, and emails a tracking link", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);

    const res = await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 2 }], fulfilment: deliverTo }).expect(201);
    const { order, accessToken } = res.body.data;

    expect(order).toMatchObject({
      number: 1,
      status: "PENDING",
      payment: { method: "CASH_ON_DELIVERY", status: "UNPAID" },
      total: { amount: 97_000, currency: "TND" },
      fulfilment: { type: "DELIVERY", location: { name: "Tunis" } },
      lines: [{ sku: "OIL-1L", quantity: 2, unitPrice: { amount: 45_000 }, lineTotal: { amount: 90_000 } }],
    });
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 10, reserved: 2 });

    const email = mailer.sent.find((m) => m.to === contact.email)!;
    expect(email.subject).toMatch(/order #1 received/);
    expect(email.text).toContain(accessToken);
    expect(email.text).toContain("Amira Ben Ali");
    expect(email.text).toMatch(/TND\s97\.000/); // the reader's format (English: "TND 97.000")
  });

  it("numbers orders sequentially per shop", async () => {
    const s = await shop();
    const other = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    await other.stock(other.tunis.id, other.oneLitre.id, 10);
    const lines = (x: Shop) => ({ lines: [{ variantId: x.oneLitre.id, quantity: 1 }], fulfilment: deliverTo });

    const numbers = [
      (await checkout(s, lines(s)).expect(201)).body.data.order.number,
      (await checkout(s, lines(s)).expect(201)).body.data.order.number,
      (await checkout(other, lines(other)).expect(201)).body.data.order.number,
    ];
    expect(numbers).toEqual([1, 2, 1]);
  });

  it("the guest link shows the order; a wrong token looks like no order at all", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const { order, accessToken } = (
      await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }).expect(201)
    ).body.data;

    const url = `/shops/${s.shopSlug}/orders/${order.id}`;
    const seen = await http().get(url).set("X-Order-Token", accessToken).expect(200);
    expect(seen.body.data.history).toEqual([{ status: "PENDING", at: expect.any(String) }]);
    expect(JSON.stringify(seen.body)).not.toMatch(/actorUserId|requestHash|idempotency|accessTokenHash/);

    await http().get(url).set("X-Order-Token", `${accessToken.slice(0, -2)}xx`).expect(404);
    await http().get(url).expect(400);

    const other = await shop();
    await http().get(`/shops/${other.shopSlug}/orders/${order.id}`).set("X-Order-Token", accessToken).expect(404);
  });

  it("a guest can cancel while pending, which releases the stock", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const { order, accessToken } = (
      await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 3 }], fulfilment: deliverTo }).expect(201)
    ).body.data;

    const res = await http()
      .post(`/shops/${s.shopSlug}/orders/${order.id}/cancel`)
      .set("X-Order-Token", accessToken)
      .send({ reason: "Ordered by mistake" })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: "CANCELLED", cancelReason: "Ordered by mistake" });
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 10, reserved: 0 });
  });

  it("requires a phone number and a valid delivery address", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const lines = [{ variantId: s.oneLitre.id, quantity: 1 }];
    await http()
      .post(`/shops/${s.shopSlug}/checkout`)
      .set("Idempotency-Key", randomUUID())
      .send({ contact: { name: "No Phone" }, lines, fulfilment: deliverTo })
      .expect(400);
    await checkout(s, { lines, fulfilment: { type: "DELIVERY", address: "x", city: "Tunis", latitude: 999, longitude: 0 } }).expect(400);
  });
});

describe("idempotency and price protection", () => {
  it("a retried checkout returns the same order and does not reserve twice", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const body = { lines: [{ variantId: s.oneLitre.id, quantity: 2 }], fulfilment: deliverTo };
    const key = randomUUID();

    const first = await checkout(s, body, { key }).expect(201);
    const retry = await checkout(s, body, { key }).expect(200);
    expect(retry.body.data.order.id).toBe(first.body.data.order.id);
    expect(retry.body.data.accessToken).toBe(first.body.data.accessToken);
    expect(await db.order.count()).toBe(1);
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 10, reserved: 2 });
  });

  it("concurrent retries with the same key still create one order", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const body = { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo };
    const key = randomUUID();

    const results = await Promise.all(Array.from({ length: 5 }, () => checkout(s, body, { key })));
    expect(new Set(results.map((r) => r.body.data.order.id)).size).toBe(1);
    expect(await db.order.count()).toBe(1);
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 10, reserved: 1 });
  });

  it("refuses a reused key with a different basket", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const key = randomUUID();
    await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }, { key }).expect(201);
    const res = await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 5 }], fulfilment: deliverTo }, { key }).expect(409);
    expect(res.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("requires an Idempotency-Key", async () => {
    const s = await shop();
    await http()
      .post(`/shops/${s.shopSlug}/checkout`)
      .send({ contact, lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo })
      .expect(400);
  });

  it("refuses to charge a different total than the customer saw", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    await http().patch(`${s.base}/products/${s.product.id}/variants/${s.oneLitre.id}`).set(s.auth).send({ price: 50_000 }).expect(200);

    const res = await checkout(s, {
      lines: [{ variantId: s.oneLitre.id, quantity: 1 }],
      fulfilment: deliverTo,
      expectedTotal: 52_000, // what they saw at 45.000 + 7.000
    }).expect(409);
    expect(res.body.error).toMatchObject({ code: "PRICE_CHANGED", details: { total: { amount: 57_000 } } });
    expect(await db.order.count()).toBe(0);
  });
});

describe("concurrency", () => {
  it("20 customers racing for 5 units: exactly 5 orders, no oversell", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 5);

    const results = await Promise.all(
      Array.from({ length: 20 }, () => checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo })),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(5);
    expect(statuses.filter((status) => status === 422)).toHaveLength(15);
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 5, reserved: 5 });

    const numbers = (await db.order.findMany({ select: { number: true } })).map((o) => o.number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it("when the nearest location sells out mid-race, orders fall back to the next one", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 5);
    await s.stock(s.sousse.id, s.oneLitre.id, 15);

    // 20 concurrent checkouts all plan against Tunis first; those that lose the race there
    // must re-plan and land in Sousse instead of failing.
    const results = await Promise.all(
      Array.from({ length: 20 }, () => checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo })),
    );
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 5, reserved: 5 });
    expect(await level(s.sousse.id, s.oneLitre.id)).toEqual({ onHand: 15, reserved: 15 });
  });
});

describe("signed-in customers", () => {
  it("wholesale customers are charged their tier price; the line keeps the retail price for reference", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 100);
    const buyer = await registerUser(http);
    const priceList = (await http().post(`${s.base}/price-lists`).set(s.auth).send({ name: "Garages" }).expect(201)).body.data;
    await http()
      .put(`${s.base}/price-lists/${priceList.id}/variants/${s.oneLitre.id}`)
      .set(s.auth)
      .send({ tiers: [{ minQuantity: 50, unitPrice: 36_500 }] })
      .expect(200);
    await http().post(`${s.base}/customers`).set(s.auth).send({ email: buyer.email, priceListId: priceList.id }).expect(201);

    const res = await checkout(
      s,
      { lines: [{ variantId: s.oneLitre.id, quantity: 60 }], fulfilment: { type: "PICKUP", locationId: s.tunis.id } },
      { token: buyer.accessToken },
    ).expect(201);

    expect(res.body.data.order).toMatchObject({
      pricing: "WHOLESALE",
      payment: { method: "PAY_AT_PICKUP" },
      deliveryFee: { amount: 0 },
      total: { amount: 2_190_000 },
      lines: [{ quantity: 60, unitPrice: { amount: 36_500 }, retailUnitPrice: { amount: 45_000 } }],
    });
  });

  it("see their orders across shops and can cancel while pending", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const buyer = await registerUser(http);
    const { order } = (
      await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }, { token: buyer.accessToken }).expect(201)
    ).body.data;

    const mine = await http().get("/me/orders").set(bearer(buyer.accessToken)).expect(200);
    expect(mine.body.data.map((o: { id: string }) => o.id)).toEqual([order.id]);

    const stranger = await registerUser(http);
    await http().get(`/me/orders/${order.id}`).set(bearer(stranger.accessToken)).expect(404);
    await http().post(`/me/orders/${order.id}/cancel`).set(bearer(stranger.accessToken)).send({}).expect(404);

    await http().post(`/me/orders/${order.id}/cancel`).set(bearer(buyer.accessToken)).send({}).expect(200);
  });

  it("are added to the shop's customer list on first order", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const buyer = await registerUser(http);
    await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }, { token: buyer.accessToken }).expect(201);

    const customers = (await http().get(`${s.base}/customers`).set(s.auth).expect(200)).body.data;
    expect(customers).toMatchObject([{ user: { email: buyer.email }, isWholesale: false }]);
  });

  it("blocked customers cannot order", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const buyer = await registerUser(http);
    const customer = (await http().post(`${s.base}/customers`).set(s.auth).send({ email: buyer.email }).expect(201)).body.data;
    await http().patch(`${s.base}/customers/${customer.id}`).set(s.auth).send({ status: "BLOCKED" }).expect(200);

    const res = await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }, { token: buyer.accessToken }).expect(403);
    expect(res.body.error.code).toBe("CUSTOMER_BLOCKED");
  });
});

describe("order desk (staff)", () => {
  async function placed(s: Shop, fulfilment: object = deliverTo, quantity = 2) {
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    return (await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity }], fulfilment }).expect(201)).body.data.order as {
      id: string;
    };
  }

  it("delivery: confirm → dispatch → complete turns the reservation into a sale and marks it paid", async () => {
    const s = await shop();
    const order = await placed(s);
    const url = `${s.base}/orders/${order.id}`;

    await http().post(`${url}/confirm`).set(s.auth).send({}).expect(200);
    await http().post(`${url}/dispatch`).set(s.auth).send({ note: "Driver: Sami" }).expect(200);
    const done = await http().post(`${url}/complete`).set(s.auth).send({}).expect(200);

    expect(done.body.data).toMatchObject({ status: "COMPLETED", payment: { status: "PAID" } });
    expect(done.body.data.history.map((h: { to: string }) => h.to)).toEqual([
      "PENDING",
      "CONFIRMED",
      "OUT_FOR_DELIVERY",
      "COMPLETED",
    ]);
    expect(done.body.data.history[2]).toMatchObject({ actor: "STAFF", actorUserId: s.owner.userId, note: "Driver: Sami" });
    expect(await level(s.tunis.id, s.oneLitre.id)).toEqual({ onHand: 8, reserved: 0 });

    const sale = await db.stockMovement.findFirst({ where: { type: "SALE", referenceId: order.id } });
    expect(sale).toMatchObject({ onHandDelta: -2, reservedDelta: -2 });
  });

  it("pickup: confirm → ready → complete", async () => {
    const s = await shop();
    const order = await placed(s, { type: "PICKUP", locationId: s.tunis.id });
    const url = `${s.base}/orders/${order.id}`;

    await http().post(`${url}/confirm`).set(s.auth).send({}).expect(200);
    await http().post(`${url}/dispatch`).set(s.auth).send({}).expect(422); // not a delivery
    await http().post(`${url}/ready`).set(s.auth).send({}).expect(200);
    await http().post(`${url}/complete`).set(s.auth).send({}).expect(200);
  });

  it("staff cancellation needs a reason, which the customer sees; staff notes stay internal", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const { order, accessToken } = (
      await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }).expect(201)
    ).body.data;
    const url = `${s.base}/orders/${order.id}`;

    await http().post(`${url}/confirm`).set(s.auth).send({ note: "internal: VIP" }).expect(200);
    await http().post(`${url}/cancel`).set(s.auth).send({}).expect(400);
    await http().post(`${url}/cancel`).set(s.auth).send({ reason: "Address unreachable" }).expect(200);

    const guestView = (await http().get(`/shops/${s.shopSlug}/orders/${order.id}`).set("X-Order-Token", accessToken).expect(200))
      .body.data;
    expect(guestView.cancelReason).toBe("Address unreachable");
    expect(JSON.stringify(guestView)).not.toContain("internal: VIP");
  });

  it("customers cannot cancel once confirmed", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const { order, accessToken } = (
      await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }).expect(201)
    ).body.data;
    await http().post(`${s.base}/orders/${order.id}/confirm`).set(s.auth).send({}).expect(200);

    const res = await http()
      .post(`/shops/${s.shopSlug}/orders/${order.id}/cancel`)
      .set("X-Order-Token", accessToken)
      .send({})
      .expect(422);
    expect(res.body.error.code).toBe("INVALID_TRANSITION");
  });

  it("completing and cancelling at the same time: one wins, stock is consistent", async () => {
    const s = await shop();
    const order = await placed(s);
    const url = `${s.base}/orders/${order.id}`;
    await http().post(`${url}/confirm`).set(s.auth).send({}).expect(200);
    await http().post(`${url}/dispatch`).set(s.auth).send({}).expect(200);

    const results = await Promise.all([
      http().post(`${url}/complete`).set(s.auth).send({}),
      http().post(`${url}/cancel`).set(s.auth).send({ reason: "Customer refused" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);

    const final = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const balance = await level(s.tunis.id, s.oneLitre.id);
    if (final.status === "COMPLETED") expect(balance).toEqual({ onHand: 8, reserved: 0 });
    else expect(balance).toEqual({ onHand: 10, reserved: 0 });
  });

  it("staff only see orders of their own point of sale", async () => {
    const s = await shop();
    const order = await placed(s); // fulfilled by Tunis
    const sousseStaff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, sousseStaff, "STAFF");
    await http().put(`${s.base}/locations/${s.sousse.id}/members`).set(s.auth).send({ userIds: [sousseStaff.userId] }).expect(200);

    expect((await http().get(`${s.base}/orders`).set(bearer(sousseStaff.accessToken)).expect(200)).body.data).toEqual([]);
    await http().get(`${s.base}/orders/${order.id}`).set(bearer(sousseStaff.accessToken)).expect(404);
    await http().post(`${s.base}/orders/${order.id}/confirm`).set(bearer(sousseStaff.accessToken)).send({}).expect(404);
  });

  it("another business cannot see or touch the order", async () => {
    const s = await shop();
    const order = await placed(s);
    const other = await shop();
    await http().get(`${other.base}/orders/${order.id}`).set(other.auth).expect(404);
    await http().post(`${other.base}/orders/${order.id}/confirm`).set(other.auth).send({}).expect(404);
  });
});

describe("database guarantees", () => {
  it("amounts can never change after checkout, and lines and history are append-only", async () => {
    const s = await shop();
    await s.stock(s.tunis.id, s.oneLitre.id, 10);
    const { order } = (
      await checkout(s, { lines: [{ variantId: s.oneLitre.id, quantity: 1 }], fulfilment: deliverTo }).expect(201)
    ).body.data;

    await expect(db.order.update({ where: { id: order.id }, data: { total: 1 } })).rejects.toThrow(/immutable/);
    await expect(db.orderLine.updateMany({ where: { orderId: order.id }, data: { unitPrice: 1 } })).rejects.toThrow(/append-only/);
    await expect(db.orderEvent.deleteMany({ where: { orderId: order.id } })).rejects.toThrow(/append-only/);
    await expect(db.order.update({ where: { id: order.id }, data: { status: "COMPLETED" } })).rejects.toThrow(); // unpaid
  });
});
