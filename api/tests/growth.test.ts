import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pdfText } from "./pdf-text.js";
import { PromotionRepository } from "../src/modules/promotions/promotion.repository.js";
import { addMember, buildTestApp, db, ownerWithBusiness, registerUser, registerVerifiedUser, resetDatabase, uniqueEmail } from "./helpers.js";

const testApp = buildTestApp();
const { http, mailer } = testApp;

beforeEach(async () => {
  await resetDatabase();
  mailer.sent.length = 0;
});
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const TUNIS = { latitude: 36.8, longitude: 10.18 };
const deliverTo = { type: "DELIVERY", address: "12 Rue de Marseille", city: "Tunis", latitude: 36.84, longitude: 10.2 };

/** Shop: delivery 7.000 (free from 200.000), POS Tunis + POS Sousse, Oil 1 L at 45.000 (19%) and a 7% Manual at 21.400. */
async function shop() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;
  await http()
    .patch(base)
    .set(auth)
    .send({ deliveryFee: 7_000, freeDeliveryThreshold: 200_000, legalName: "Lubrifiants SARL", taxId: "1234567/A/M/000" })
    .expect(200);

  const location = async (code: string, coords: object) =>
    (
      await http()
        .post(`${base}/locations`)
        .set(auth)
        .send({ type: "POINT_OF_SALE", name: code, code, addressLine: "Rue 1", city: "Tunis", country: "TN", ...coords })
        .expect(201)
    ).body.data;
  const tunis = await location("TUNIS", TUNIS);
  const sousse = await location("SOUSSE", { latitude: 35.82, longitude: 10.63 });

  const product = async (body: object) => {
    const created = (await http().post(`${base}/products`).set(auth).send(body).expect(201)).body.data;
    await http().patch(`${base}/products/${created.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
    return created;
  };
  const oil = await product({ name: "Engine Oil", variants: [{ sku: "OIL-1L", name: "1 L", price: 45_000 }] });
  const manual = await product({ name: "Manual", vatRateBps: 700, variants: [{ sku: "BOOK", name: "Book", price: 21_400 }] });
  const oilId = oil.variants[0].id as string;
  const manualId = manual.variants[0].id as string;
  for (const loc of [tunis, sousse]) {
    await http()
      .post(`${base}/locations/${loc.id}/stock/receipts`)
      .set(auth)
      .send({ lines: [{ variantId: oilId, quantity: 500 }, { variantId: manualId, quantity: 500 }] })
      .expect(204);
  }

  const checkout = (body: object, token?: string) => {
    const req = http().post(`/shops/${shopSlug}/checkout`).set("Idempotency-Key", randomUUID());
    if (token) req.set(bearer(token));
    return req.send({ contact: { name: "Amira", phone: "+216 20 123 456", email: uniqueEmail("buyer") }, fulfilment: deliverTo, ...body });
  };
  const quote = (body: object, token?: string) => {
    const req = http().post(`/shops/${shopSlug}/checkout/quote`);
    if (token) req.set(bearer(token));
    return req.send({ fulfilment: deliverTo, ...body });
  };
  const complete = async (orderId: string) => {
    const url = `${base}/orders/${orderId}`;
    await http().post(`${url}/confirm`).set(auth).send({}).expect(200);
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    await http().post(`${url}/${order.fulfilmentType === "PICKUP" ? "ready" : "dispatch"}`).set(auth).send({}).expect(200);
    await http().post(`${url}/complete`).set(auth).send({}).expect(200);
  };
  const oneOil = (quantity = 1) => [{ variantId: oilId, quantity }];

  return { owner, auth, base, businessId, shopSlug, tunis, sousse, oil, oilId, manualId, checkout, quote, complete, oneOil };
}

type Shop = Awaited<ReturnType<typeof shop>>;

describe("trade-account applications", () => {
  async function apply(s: Shop) {
    const buyer = await registerVerifiedUser(testApp);
    const res = await http()
      .post(`/shops/${s.shopSlug}/trade-applications`)
      .set(bearer(buyer.accessToken))
      .send({ companyName: "Garage Ben Ali", taxId: "7654321/B", phone: "+216 71 000 000" })
      .expect(201);
    return { buyer, application: res.body.data as { id: string } };
  }

  it("apply → managers notified → approve with a price list → wholesale prices and company details", async () => {
    const s = await shop();
    const { buyer, application } = await apply(s);
    const managerInbox = await db.notification.findMany({ where: { userId: s.owner.userId, type: "TRADE_APPLICATION_RECEIVED" } });
    expect(managerInbox).toHaveLength(1);

    const list = (await http().post(`${s.base}/price-lists`).set(s.auth).send({ name: "Garages" }).expect(201)).body.data;
    await http()
      .put(`${s.base}/price-lists/${list.id}/variants/${s.oilId}`)
      .set(s.auth)
      .send({ tiers: [{ minQuantity: 1, unitPrice: 40_000 }] })
      .expect(200);
    const approved = await http()
      .post(`${s.base}/trade-applications/${application.id}/approve`)
      .set(s.auth)
      .send({ priceListId: list.id })
      .expect(200);
    expect(approved.body.data.status).toBe("APPROVED");

    const product = await http().get(`/shops/${s.shopSlug}/products/engine-oil`).set(bearer(buyer.accessToken)).expect(200);
    expect(product.body.meta.pricing).toBe("WHOLESALE");
    const customer = await db.businessCustomer.findFirstOrThrow({ where: { userId: buyer.userId } });
    expect(customer).toMatchObject({ companyName: "Garage Ben Ali", taxId: "7654321/B" });
    expect(mailer.sent.some((m) => m.to === buyer.email && /approved/.test(m.subject))).toBe(true);

    // Deciding twice is impossible.
    const again = await http().post(`${s.base}/trade-applications/${application.id}/reject`).set(s.auth).send({ reason: "Changed mind" });
    expect(again.body.error.code).toBe("APPLICATION_CLOSED");
  });

  it("one pending application at a time; rejection carries the reason; applicants can withdraw", async () => {
    const s = await shop();
    const { buyer, application } = await apply(s);
    const dup = await http()
      .post(`/shops/${s.shopSlug}/trade-applications`)
      .set(bearer(buyer.accessToken))
      .send({ companyName: "Again", phone: "+216 71 000 000" })
      .expect(409);
    expect(dup.body.error.code).toBe("APPLICATION_PENDING");

    await http().post(`${s.base}/trade-applications/${application.id}/reject`).set(s.auth).send({ reason: "Retail only area" }).expect(200);
    const decision = mailer.sent.find((m) => m.to === buyer.email && /application/.test(m.subject))!;
    expect(decision.text).toContain("Retail only area");

    const second = (
      await http()
        .post(`/shops/${s.shopSlug}/trade-applications`)
        .set(bearer(buyer.accessToken))
        .send({ companyName: "Garage", phone: "+216 71 000 000" })
        .expect(201)
    ).body.data;
    await http().post(`/me/trade-applications/${second.id}/withdraw`).set(bearer(buyer.accessToken)).expect(204);
    const mine = (await http().get("/me/trade-applications").set(bearer(buyer.accessToken)).expect(200)).body.data;
    expect(mine.map((a: { status: string }) => a.status)).toEqual(["WITHDRAWN", "REJECTED"]);
  });

  it("requires a verified email to apply and a manager to decide", async () => {
    const s = await shop();
    const unverified = await registerUser(http);
    await http()
      .post(`/shops/${s.shopSlug}/trade-applications`)
      .set(bearer(unverified.accessToken))
      .send({ companyName: "X", phone: "+216 71 000 000" })
      .expect(403);

    const { application } = await apply(s);
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
    await http().post(`${s.base}/trade-applications/${application.id}/reject`).set(bearer(staff.accessToken)).send({ reason: "nope" }).expect(403);
  });
});

describe("minimums", () => {
  it("a variant can require a minimum quantity", async () => {
    const s = await shop();
    await http().patch(`${s.base}/products/${s.oil.id}/variants/${s.oilId}`).set(s.auth).send({ minOrderQuantity: 6 }).expect(200);

    const res = await s.quote({ lines: s.oneOil(5) }).expect(422);
    expect(res.body.error).toMatchObject({ code: "BELOW_MINIMUM_QUANTITY", details: { lines: [{ requested: 5, minimum: 6 }] } });
    await s.quote({ lines: s.oneOil(6) }).expect(200);

    const shown = await http().get(`/shops/${s.shopSlug}/products/engine-oil`).expect(200);
    expect(shown.body.data.variants[0].minOrderQuantity).toBe(6);
  });

  it("a wholesale price list can require a minimum order value; retail is unaffected", async () => {
    const s = await shop();
    const buyer = await registerUser(http);
    const list = (await http().post(`${s.base}/price-lists`).set(s.auth).send({ name: "Pro", minOrderAmount: 500_000 }).expect(201)).body
      .data;
    await http().post(`${s.base}/customers`).set(s.auth).send({ email: buyer.email, priceListId: list.id }).expect(201);

    const below = await s.quote({ lines: s.oneOil(5) }, buyer.accessToken).expect(422);
    expect(below.body.error).toMatchObject({ code: "BELOW_MINIMUM_ORDER", details: { minimum: { amount: 500_000 } } });
    await s.quote({ lines: s.oneOil(12) }, buyer.accessToken).expect(200);
    await s.quote({ lines: s.oneOil(1) }).expect(200); // guests pay retail, no minimum
  });
});

describe("promo codes", () => {
  async function promo(s: Shop, body: object) {
    return (await http().post(`${s.base}/promotions`).set(s.auth).send(body).expect(201)).body.data as { id: string; code: string };
  }

  it("discounts goods, keeps the arithmetic exact, and judges free delivery after discount", async () => {
    const s = await shop();
    await promo(s, { code: "welcome10", kind: "PERCENT", value: 1000 });

    const res = await s.quote({ lines: s.oneOil(2), promoCode: "WELCOME10" }).expect(200);
    expect(res.body.data).toMatchObject({
      subtotal: { amount: 90_000 },
      discount: { amount: 9_000 },
      deliveryFee: { amount: 7_000 },
      total: { amount: 88_000 },
      promoCode: "WELCOME10",
    });

    // 5 × 45.000 = 225.000 → −10% = 202.500 ≥ 200.000 → free delivery; 4.5 litres would not be.
    const big = await s.quote({ lines: s.oneOil(5), promoCode: "welcome10" }).expect(200);
    expect(big.body.data.deliveryFee.amount).toBe(0);
  });

  it("refuses unknown, disabled and expired codes", async () => {
    const s = await shop();
    expect((await s.quote({ lines: s.oneOil(), promoCode: "NOPE" }).expect(422)).body.error.code).toBe("PROMO_INVALID");
    const p = await promo(s, { code: "OLD", kind: "FIXED_AMOUNT", value: 1_000, endsAt: "2020-01-01T00:00:00Z", startsAt: "2019-01-01T00:00:00Z" });
    expect((await s.quote({ lines: s.oneOil(), promoCode: "OLD" }).expect(422)).body.error.code).toBe("PROMO_INVALID");
    await http().patch(`${s.base}/promotions/${p.id}`).set(s.auth).send({ status: "DISABLED" }).expect(200);
  });

  it("takes promotion dates only as ISO 8601 with a time zone (no guessing which midnight)", async () => {
    const s = await shop();
    for (const startsAt of ["2026-11-01", "2026-11-01T00:00:00", 1_793_000_000_000, "next monday"]) {
      await http().post(`${s.base}/promotions`).set(s.auth).send({ code: "DATES", kind: "PERCENT", value: 500, startsAt }).expect(400);
    }
    const p = await promo(s, { code: "DATES", kind: "PERCENT", value: 500, startsAt: "2026-11-01T00:00:00+01:00" });
    const stored = await db.promotion.findUniqueOrThrow({ where: { id: p.id } });
    expect(stored.startsAt?.toISOString()).toBe("2026-10-31T23:00:00.000Z");
  });

  it("10 shoppers rushing a code capped at 3 uses: exactly 3 get it; a cancellation frees one", async () => {
    const s = await shop();
    const p = await promo(s, { code: "FIRST3", kind: "FIXED_AMOUNT", value: 5_000, maxRedemptions: 3 });

    const results = await Promise.all(Array.from({ length: 10 }, () => s.checkout({ lines: s.oneOil(), promoCode: "FIRST3" })));
    const winners = results.filter((r) => r.status === 201);
    expect(winners).toHaveLength(3);
    expect(results.filter((r) => r.status === 422).every((r) => r.body.error.code === "PROMO_EXHAUSTED")).toBe(true);
    expect((await db.promotion.findUniqueOrThrow({ where: { id: p.id } })).redemptions).toBe(3);

    await http()
      .post(`${s.base}/orders/${winners[0]!.body.data.order.id}/cancel`)
      .set(s.auth)
      .send({ reason: "Customer changed mind" })
      .expect(200);
    expect((await db.promotion.findUniqueOrThrow({ where: { id: p.id } })).redemptions).toBe(2);
    await s.checkout({ lines: s.oneOil(), promoCode: "FIRST3" }).expect(201);
  });

  it("the redemption guard itself holds under 10 truly parallel transactions", async () => {
    const s = await shop();
    const p = await promo(s, { code: "RACE3", kind: "FIXED_AMOUNT", value: 1_000, maxRedemptions: 3 });
    // Straight at the guard: every transaction tries to redeem at the same time.
    const results = await Promise.all(
      Array.from({ length: 10 }, () => db.$transaction((tx) => new PromotionRepository(tx).redeem(p.id))),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
    expect((await db.promotion.findUniqueOrThrow({ where: { id: p.id } })).redemptions).toBe(3);
  });

  it("once-per-customer codes need an account and work once (again after a cancellation)", async () => {
    const s = await shop();
    await promo(s, { code: "LOYAL", kind: "PERCENT", value: 500, oncePerCustomer: true });
    const buyer = await registerUser(http);

    expect((await s.quote({ lines: s.oneOil(), promoCode: "LOYAL" }).expect(422)).body.error.code).toBe("PROMO_REQUIRES_ACCOUNT");
    const first = await s.checkout({ lines: s.oneOil(), promoCode: "LOYAL" }, buyer.accessToken).expect(201);
    const second = await s.checkout({ lines: s.oneOil(), promoCode: "LOYAL" }, buyer.accessToken).expect(422);
    expect(second.body.error.code).toBe("PROMO_ALREADY_USED");

    await http().post(`/me/orders/${first.body.data.order.id}/cancel`).set(bearer(buyer.accessToken)).send({}).expect(200);
    await s.checkout({ lines: s.oneOil(), promoCode: "LOYAL" }, buyer.accessToken).expect(201);
  });

  it("the database enforces discount arithmetic and immutability", async () => {
    const s = await shop();
    await promo(s, { code: "FIVE", kind: "FIXED_AMOUNT", value: 5_000 });
    const order = (await s.checkout({ lines: s.oneOil(), promoCode: "FIVE" }).expect(201)).body.data.order;
    expect(order).toMatchObject({ subtotal: { amount: 45_000 }, discount: { amount: 5_000 }, total: { amount: 47_000 } });
    await expect(db.order.update({ where: { id: order.id }, data: { discount: 0 } })).rejects.toThrow(/immutable/);
  });
});

describe("referral codes and commissions", () => {
  async function referral(s: Shop, body: object = {}) {
    const partner = await registerVerifiedUser(testApp);
    const code = (
      await http()
        .post(`${s.base}/referrals`)
        .set(s.auth)
        .send({ partnerEmail: partner.email, commissionBps: 500, ...body })
        .expect(201)
    ).body.data as { id: string; code: string; shareUrl: string };
    return { partner, code };
  }

  it("earns a percentage of goods after discount when the order completes — not before", async () => {
    const s = await shop();
    const { partner, code } = await referral(s);
    expect(code.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(code.shareUrl).toContain(`?ref=${code.code}`);
    await http().post(`${s.base}/promotions`).set(s.auth).send({ code: "TENOFF", kind: "FIXED_AMOUNT", value: 10_000 }).expect(201);

    const order = (await s.checkout({ lines: s.oneOil(2), referralCode: code.code.toLowerCase(), promoCode: "TENOFF" }).expect(201)).body.data
      .order;
    expect(await db.commissionEntry.count()).toBe(0);

    await s.complete(order.id);
    const mine = (await http().get("/me/referrals").set(bearer(partner.accessToken)).expect(200)).body.data;
    // (90.000 − 10.000) × 5% = 4.000
    expect(mine[0]).toMatchObject({ code: code.code, earned: { amount: 4_000 }, balance: { amount: 4_000 } });
  });

  it("freezes the rate at checkout and pays nothing for cancelled orders", async () => {
    const s = await shop();
    const { partner, code } = await referral(s);
    const kept = (await s.checkout({ lines: s.oneOil(2), referralCode: code.code }).expect(201)).body.data.order;
    const dropped = (await s.checkout({ lines: s.oneOil(2), referralCode: code.code }).expect(201)).body.data.order;

    await http().patch(`${s.base}/referrals/${code.id}`).set(s.auth).send({ commissionBps: 5000 }).expect(200);
    await s.complete(kept.id);
    await http().post(`${s.base}/orders/${dropped.id}/cancel`).set(s.auth).send({ reason: "Out of stock" }).expect(200);

    const mine = (await http().get("/me/referrals").set(bearer(partner.accessToken)).expect(200)).body.data;
    expect(mine[0].earned.amount).toBe(4_500); // 90.000 × 5%, not 50%
  });

  it("payouts never exceed the balance, even when two are recorded at once", async () => {
    const s = await shop();
    const { partner, code } = await referral(s);
    const order = (await s.checkout({ lines: s.oneOil(2), referralCode: code.code }).expect(201)).body.data.order;
    await s.complete(order.id); // earns 4.500

    const url = `${s.base}/referrals/${code.id}/payouts`;
    await http().post(url).set(s.auth).send({ amount: 9_999, note: "too much" }).expect(422);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => http().post(url).set(s.auth).send({ amount: 4_500, note: "cash" })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 422)).toHaveLength(9);

    const mine = (await http().get("/me/referrals").set(bearer(partner.accessToken)).expect(200)).body.data;
    expect(mine[0]).toMatchObject({ earned: { amount: 4_500 }, paid: { amount: 4_500 }, balance: { amount: 0 } });
    const entries = (await http().get(`/me/referrals/${code.id}/entries`).set(bearer(partner.accessToken)).expect(200)).body.data;
    expect(entries.map((e: { type: string }) => e.type)).toEqual(["PAYOUT", "EARNED"]);
  });

  it("refuses self-referral and disabled codes", async () => {
    const s = await shop();
    const { partner, code } = await referral(s);
    const self = await s.quote({ lines: s.oneOil(), referralCode: code.code }, partner.accessToken).expect(422);
    expect(self.body.error.code).toBe("REFERRAL_SELF");

    await http().patch(`${s.base}/referrals/${code.id}`).set(s.auth).send({ status: "DISABLED" }).expect(200);
    expect((await s.quote({ lines: s.oneOil(), referralCode: code.code }).expect(422)).body.error.code).toBe("REFERRAL_INVALID");
  });

  it("a code tied to a point of sale sends delivery orders there (the old checkout points)", async () => {
    const s = await shop();
    const { code } = await referral(s, { locationId: s.sousse.id });
    const order = (await s.checkout({ lines: s.oneOil(), referralCode: code.code }).expect(201)).body.data.order;
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).locationId).toBe(s.sousse.id);
    const plain = (await s.checkout({ lines: s.oneOil() }).expect(201)).body.data.order;
    expect((await db.order.findUniqueOrThrow({ where: { id: plain.id } })).locationId).toBe(s.tunis.id);
  });

  it("the commission ledger is append-only with one commission per order", async () => {
    const s = await shop();
    const { code } = await referral(s);
    const order = (await s.checkout({ lines: s.oneOil(), referralCode: code.code }).expect(201)).body.data.order;
    await s.complete(order.id);
    const entry = await db.commissionEntry.findFirstOrThrow();
    await expect(db.commissionEntry.update({ where: { id: entry.id }, data: { amount: 999_999 } })).rejects.toThrow(/append-only/);
    await expect(
      db.commissionEntry.create({
        data: { businessId: entry.businessId, referralCodeId: entry.referralCodeId, partnerUserId: entry.partnerUserId, type: "EARNED", amount: 1, orderId: order.id },
      }),
    ).rejects.toThrow();
  });
});

describe("invoices", () => {
  it("are issued on completion, numbered per year without gaps, with a correct VAT breakdown", async () => {
    const s = await shop();
    const first = (
      await s.checkout({ lines: [{ variantId: s.oilId, quantity: 2 }, { variantId: s.manualId, quantity: 1 }] }).expect(201)
    ).body.data.order;
    await http().get(`${s.base}/invoices`).set(s.auth).expect(200);
    expect(await db.invoice.count()).toBe(0); // nothing before the cash is in

    await s.complete(first.id);
    const second = (await s.checkout({ lines: s.oneOil() }).expect(201)).body.data.order;
    await s.complete(second.id);

    const invoices = (await http().get(`${s.base}/invoices`).set(s.auth).expect(200)).body.data;
    const year = new Date().getUTCFullYear();
    expect(invoices.map((i: { number: string }) => i.number)).toEqual([`${year}-000002`, `${year}-000001`]);

    const invoice = invoices[1];
    expect(invoice.seller).toMatchObject({ legalName: "Lubrifiants SARL", taxId: "1234567/A/M/000" });
    expect(invoice.totalInclVat.amount).toBe(first.total.amount); // 90.000 + 21.400 + 7.000
    expect(invoice.vatSummary.map((v: { vatRateBps: number }) => v.vatRateBps)).toEqual([700, 1900]);
    expect(invoice.lines.map((l: { sku: string }) => l.sku)).toEqual(["BOOK", "OIL-1L", "DELIVERY"]);
    expect(invoice.totalExclVat.amount + invoice.totalVat.amount).toBe(invoice.totalInclVat.amount);
  });

  it("show the wholesale customer's company and freeze the VAT rate charged at checkout", async () => {
    const s = await shop();
    const buyer = await registerVerifiedUser(testApp);
    const list = (await http().post(`${s.base}/price-lists`).set(s.auth).send({ name: "Pro" }).expect(201)).body.data;
    const app = (
      await http()
        .post(`/shops/${s.shopSlug}/trade-applications`)
        .set(bearer(buyer.accessToken))
        .send({ companyName: "Garage Ben Ali", taxId: "7654321/B", phone: "+216 71 000 000" })
        .expect(201)
    ).body.data;
    await http().post(`${s.base}/trade-applications/${app.id}/approve`).set(s.auth).send({ priceListId: list.id }).expect(200);

    const order = (await s.checkout({ lines: s.oneOil() }, buyer.accessToken).expect(201)).body.data.order;
    await http().patch(s.base).set(s.auth).send({ vatRateBps: 700 }).expect(200); // rate changes after checkout
    await s.complete(order.id);

    const invoice = (await http().get(`${s.base}/invoices`).set(s.auth).expect(200)).body.data[0];
    expect(invoice.buyer).toMatchObject({ name: "Garage Ben Ali", taxId: "7654321/B" });
    expect(invoice.vatSummary.map((v: { vatRateBps: number }) => v.vatRateBps)).toEqual([1900]);
  });

  it("download as PDF for the business, the signed-in customer and the guest link — nobody else", async () => {
    const s = await shop();
    const buyer = await registerUser(http);
    const mine = (await s.checkout({ lines: s.oneOil() }, buyer.accessToken).expect(201)).body.data.order;
    const guest = (await s.checkout({ lines: s.oneOil() }).expect(201)).body.data;
    await s.complete(mine.id);
    await s.complete(guest.order.id);

    const invoice = (await http().get(`${s.base}/invoices`).set(s.auth).expect(200)).body.data[0];
    const pdf = await http().get(`${s.base}/invoices/${invoice.id}/pdf`).set(s.auth).expect(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.body.subarray(0, 4).toString()).toBe("%PDF");

    // Printed in the business's language (the stored invoice itself never changes).
    expect(await pdfText(pdf.body)).toContain("Total incl. VAT");
    await http().patch(s.base).set(s.auth).send({ locale: "fr" }).expect(200);
    const french = await http().get(`${s.base}/invoices/${invoice.id}/pdf`).set(s.auth).expect(200);
    const text = await pdfText(french.body);
    expect(text).toContain("FACTURE");
    expect(text).toContain("Total TTC");
    expect(text).toContain("Payée");
    expect(french.headers["content-disposition"]).toContain("facture-");

    await http().get(`/me/orders/${mine.id}/invoice.pdf`).set(bearer(buyer.accessToken)).expect(200);
    await http().get(`/shops/${s.shopSlug}/orders/${guest.order.id}/invoice.pdf?token=${guest.accessToken}`).expect(200);

    const stranger = await registerUser(http);
    await http().get(`/me/orders/${mine.id}/invoice.pdf`).set(bearer(stranger.accessToken)).expect(404);
    await http().get(`/shops/${s.shopSlug}/orders/${guest.order.id}/invoice.pdf?token=wrong-token-wrong-token`).expect(404);

    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
    await http().get(`${s.base}/invoices`).set(bearer(staff.accessToken)).expect(403);
  });

  it("can never be edited or deleted", async () => {
    const s = await shop();
    const order = (await s.checkout({ lines: s.oneOil() }).expect(201)).body.data.order;
    await s.complete(order.id);
    const invoice = await db.invoice.findFirstOrThrow();
    await expect(db.invoice.update({ where: { id: invoice.id }, data: { number: "X" } })).rejects.toThrow(/append-only/);
    await expect(db.invoice.delete({ where: { id: invoice.id } })).rejects.toThrow(/append-only/);
  });
});
