import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, registerVerifiedUser, resetDatabase } from "./helpers.js";
import { pdfText } from "./pdf-text.js";
import { shopWithOrders } from "./shop-fixture.js";

/** Returns after delivery: the invoice stays, a credit note offsets it; stock and commission follow. */

const testApp = buildTestApp();
const { http, mailer } = testApp;
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function completedOrderWithPartner() {
  const s = await shopWithOrders(testApp);
  const partner = await registerVerifiedUser(testApp);
  const referral = (await http().post(`${s.base}/referrals`).set(s.auth).send({ partnerEmail: partner.email, commissionBps: 1_000 }).expect(201)).body.data;
  const order = await s.order([{ variantId: s.oil, quantity: 3 }, { variantId: s.filter, quantity: 1 }], { referralCode: referral.code });
  for (const step of ["confirm", "dispatch", "complete"]) await s.step(order.id, step);
  const invoice = (await http().get(`${s.base}/invoices`).set(s.auth).expect(200)).body.data[0];
  const returnGoods = (body: object) => http().post(`${s.base}/orders/${order.id}/returns`).set(s.auth).send(body);
  const onHand = async (variantId: string) => (await db.stockLevel.findFirstOrThrow({ where: { locationId: s.location.id, variantId } })).onHand;
  const commission = async () => (await db.commissionEntry.aggregate({ where: { orderId: order.id }, _sum: { amount: true } }))._sum.amount ?? 0;
  return { ...s, order, invoice, referral, returnGoods, onHand, commission };
}

describe("returning goods after delivery", () => {
  it("issues a numbered credit note for what was paid, restocks, takes back commission and tells the customer", async () => {
    const s = await completedOrderWithPartner();
    const stockBefore = await s.onHand(s.oil);
    const commissionBefore = await s.commission();
    expect(commissionBefore).toBe(Math.floor((150_000 * 1_000) / 10_000)); // 10% of goods

    const note = (await s.returnGoods({ lines: [{ variantId: s.oil, quantity: 1 }], reason: "Wrong viscosity — ordered 5W‑40", restock: true }).expect(201)).body.data;
    expect(note.number).toMatch(/^AV-\d{4}-000001$/);
    expect(note.totalInclVat).toEqual({ amount: 45_000, currency: "TND" });
    expect(note.restocked).toBe(true);
    expect(await s.onHand(s.oil)).toBe(stockBefore + 1);
    expect(await db.stockMovement.count({ where: { type: "CUSTOMER_RETURN", referenceId: note.id } })).toBe(1);
    expect(await s.commission()).toBe(commissionBefore - 4_500);
    expect(mailer.sent.at(-1)!.subject).toContain("refund for order");

    // The order shows it; the invoice is untouched.
    const staffView = (await http().get(`${s.base}/orders/${s.order.id}`).set(s.auth).expect(200)).body.data;
    expect(staffView.creditNotes).toEqual([expect.objectContaining({ id: note.id, number: note.number, total: { amount: 45_000, currency: "TND" } })]);
    const invoiceAfter = (await http().get(`${s.base}/invoices/${s.invoice.id}`).set(s.auth).expect(200)).body.data;
    expect(invoiceAfter.totalInclVat).toEqual(s.invoice.totalInclVat);

    // The PDF names the invoice it offsets, in the business's language.
    await http().patch(s.base).set(s.auth).send({ locale: "fr" }).expect(200);
    const pdf = await http().get(`${s.base}/credit-notes/${note.id}/pdf`).set(s.auth).expect(200);
    const text = await pdfText(pdf.body);
    expect(text).toContain("AVOIR");
    expect(text).toContain(`Sur la facture ${s.invoice.number}`);
    expect(text).toContain("Wrong viscosity — ordered 5W‑40"); // beyond Latin-1: the embedded font keeps it
    expect((await http().get(`${s.base}/credit-notes`).set(s.auth).expect(200)).body.data.map((n: { id: string }) => n.id)).toEqual([note.id]);
  });

  it("returning everything, in steps, refunds exactly the invoice — and not one unit more", async () => {
    const s = await completedOrderWithPartner();
    await s.returnGoods({ lines: [{ variantId: s.oil, quantity: 2 }], reason: "Two bottles leaked", restock: false }).expect(201);
    const second = (
      await s.returnGoods({ lines: [{ variantId: s.oil, quantity: 1 }, { variantId: s.filter, quantity: 1 }], reason: "Customer returned the rest", restock: true, refundDelivery: true }).expect(201)
    ).body.data;
    expect(second.number).toMatch(/-000002$/);

    const credited = await db.creditNote.findMany({ where: { orderId: s.order.id } });
    const total = credited.reduce((sum, note) => sum + (note.totals as { totalInclVat: number }).totalInclVat, 0);
    expect(total).toBe(s.invoice.totalInclVat.amount);
    expect(await s.commission()).toBe(0); // all commission taken back

    expect((await s.returnGoods({ lines: [{ variantId: s.oil, quantity: 1 }], reason: "Again", restock: true }).expect(422)).body.error.code).toBe("RETURN_EXCEEDS_SOLD");
    expect((await s.returnGoods({ lines: [], reason: "Delivery again", restock: false, refundDelivery: true }).expect(422)).body.error.code).toBe("DELIVERY_ALREADY_REFUNDED");
  });

  it("damaged goods are refunded without going back to stock", async () => {
    const s = await completedOrderWithPartner();
    const before = await s.onHand(s.filter);
    await s.returnGoods({ lines: [{ variantId: s.filter, quantity: 1 }], reason: "Broken in transport", restock: false }).expect(201);
    expect(await s.onHand(s.filter)).toBe(before);
  });

  it("only for completed orders, only by managers, and the credit note can never change", async () => {
    const s = await shopWithOrders(testApp);
    const open = await s.order([{ variantId: s.oil, quantity: 1 }]);
    const early = await http().post(`${s.base}/orders/${open.id}/returns`).set(s.auth).send({ lines: [{ variantId: s.oil, quantity: 1 }], reason: "Too early", restock: true }).expect(422);
    expect(early.body.error.code).toBe("ORDER_NOT_COMPLETED");

    const done = await completedOrderWithPartner();
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, done.auth, done.businessId, staff, "STAFF");
    await http().post(`${done.base}/orders/${done.order.id}/returns`).set(bearer(staff.accessToken)).send({ lines: [{ variantId: done.oil, quantity: 1 }], reason: "Staff try", restock: true }).expect(403);

    const note = (await done.returnGoods({ lines: [{ variantId: done.oil, quantity: 1 }], reason: "Wrong item", restock: true }).expect(201)).body.data;
    await expect(db.creditNote.update({ where: { id: note.id }, data: { reason: "rewritten" } })).rejects.toThrow(/append-only/);
    await expect(db.creditNote.delete({ where: { id: note.id } })).rejects.toThrow(/append-only/);
  });
});

describe("the customer's copy", () => {
  it("is available with the order link, and nobody else's", async () => {
    const s = await shopWithOrders(testApp);
    const placed = (
      await http()
        .post(`/shops/${(await db.business.findUniqueOrThrow({ where: { id: s.businessId } })).slug}/checkout`)
        .set("Idempotency-Key", crypto.randomUUID())
        .send({ lines: [{ variantId: s.oil, quantity: 2 }], fulfilment: { type: "DELIVERY", address: "Rue 2", city: "Tunis", latitude: 36.81, longitude: 10.19 }, contact: { name: "Guest", phone: "+216 20 000 000" } })
        .expect(201)
    ).body.data;
    for (const step of ["confirm", "dispatch", "complete"]) await s.step(placed.order.id, step);
    const note = (await http().post(`${s.base}/orders/${placed.order.id}/returns`).set(s.auth).send({ lines: [{ variantId: s.oil, quantity: 1 }], reason: "Not needed", restock: true }).expect(201)).body.data;

    const slug = (await db.business.findUniqueOrThrow({ where: { id: s.businessId } })).slug;
    const guest = await http().get(`/shops/${slug}/orders/${placed.order.id}/credit-notes/${note.id}/pdf?token=${placed.accessToken}`).expect(200);
    expect(guest.headers["content-type"]).toBe("application/pdf");
    expect((await http().get(`/shops/${slug}/orders/${placed.order.id}`).set("X-Order-Token", placed.accessToken).expect(200)).body.data.creditNotes).toHaveLength(1);
    await http().get(`/shops/${slug}/orders/${placed.order.id}/credit-notes/${note.id}/pdf?token=wrong-token-wrong-token`).expect(404);

    const stranger = await registerVerifiedUser(testApp);
    await http().get(`/me/orders/${placed.order.id}/credit-notes/${note.id}/pdf`).set(bearer(stranger.accessToken)).expect(404);
  });
});
