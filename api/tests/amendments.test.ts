import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, registerVerifiedUser, resetDatabase } from "./helpers.js";
import { shopWithOrders } from "./shop-fixture.js";

/** Changing an open order's quantities: money, stock, history and the customer stay consistent. */

const testApp = buildTestApp();
const { http, mailer } = testApp;
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const shop = () => shopWithOrders(testApp);

describe("amending an open order", () => {
  it("an item refused at the door: totals, stock, history, the customer's email and the invoice follow", async () => {
    const s = await shop();
    const placed = await s.order([{ variantId: s.oil, quantity: 3 }, { variantId: s.filter, quantity: 1 }]);
    expect(placed.total.amount).toBe(3 * 45_000 + 15_000 + 7_000);
    await s.step(placed.id, "confirm");
    await s.step(placed.id, "dispatch");

    const amended = (await s.amend(placed.id, [{ variantId: s.oil, quantity: 2 }, { variantId: s.filter, quantity: 0 }]).expect(200)).body.data;
    expect(amended.total.amount).toBe(2 * 45_000 + 7_000);
    expect(amended.lines.map((l: { sku: string; quantity: number }) => [l.sku, l.quantity])).toEqual([["OIL", 2]]);
    expect(amended.amendments).toEqual([
      expect.objectContaining({
        reason: "Customer refused one bottle",
        totalBefore: { amount: 157_000, currency: "TND" },
        totalAfter: { amount: 97_000, currency: "TND" },
        changes: [expect.objectContaining({ sku: "FLT", from: 1, to: 0 }), expect.objectContaining({ sku: "OIL", from: 3, to: 2 })],
      }),
    ]);
    expect(await s.reserved(s.oil)).toBe(2);
    expect(await s.reserved(s.filter)).toBe(0);
    expect(mailer.sent.at(-1)!.subject).toContain("was changed");
    expect(mailer.sent.at(-1)!.text).toMatch(/TND\s97\.000/);

    await s.step(placed.id, "complete");
    const invoice = (await http().get(`${s.base}/invoices`).set(s.auth).expect(200)).body.data[0];
    expect(invoice.totalInclVat.amount).toBe(97_000);
    expect((await db.auditEvent.findFirstOrThrow({ where: { action: "order.amended" } })).targetId).toBe(placed.id);
  });

  it("can grow before preparation if stock allows, only shrink afterwards", async () => {
    const s = await shop();
    const placed = await s.order([{ variantId: s.oil, quantity: 1 }]);
    await s.amend(placed.id, [{ variantId: s.oil, quantity: 4 }], "Asked for more on the phone").expect(200);
    expect(await s.reserved(s.oil)).toBe(4);

    const tooMany = await s.amend(placed.id, [{ variantId: s.oil, quantity: 11 }], "Asked for more").expect(422);
    expect(tooMany.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(await s.reserved(s.oil)).toBe(4); // nothing half-done

    await s.step(placed.id, "confirm");
    await s.step(placed.id, "dispatch");
    const late = await s.amend(placed.id, [{ variantId: s.oil, quantity: 5 }], "One more").expect(422);
    expect(late.body.error.code).toBe("ORDER_ALREADY_PREPARED");
  });

  it("refuses what makes no sense", async () => {
    const s = await shop();
    const placed = await s.order([{ variantId: s.oil, quantity: 1 }]);
    expect((await s.amend(placed.id, [{ variantId: s.oil, quantity: 0 }]).expect(422)).body.error.code).toBe("ORDER_WOULD_BE_EMPTY");
    expect((await s.amend(placed.id, [{ variantId: s.filter, quantity: 1 }]).expect(422)).body.error.code).toBe("LINE_NOT_IN_ORDER");
    expect((await s.amend(placed.id, [{ variantId: s.oil, quantity: 1 }]).expect(422)).body.error.code).toBe("NOTHING_CHANGED");
    await s.amend(placed.id, [{ variantId: s.oil, quantity: 2 }], "x").expect(400); // a reason the customer can read
    await s.step(placed.id, "confirm");
    await s.step(placed.id, "dispatch");
    await s.step(placed.id, "complete");
    expect((await s.amend(placed.id, [{ variantId: s.oil, quantity: 2 }]).expect(422)).body.error.code).toBe("ORDER_CLOSED");
  });

  it("re-applies the promo code to the new goods, and drops it below its minimum", async () => {
    const s = await shop();
    await http().post(`${s.base}/promotions`).set(s.auth).send({ code: "TEN", kind: "PERCENT", value: 1_000, minSubtotal: 100_000 }).expect(201);
    const placed = await s.order([{ variantId: s.oil, quantity: 3 }], { promoCode: "TEN" });
    expect(placed.total.amount).toBe(135_000 - 13_500 + 7_000);

    const two = (await s.amend(placed.id, [{ variantId: s.oil, quantity: 2 }]).expect(200)).body.data;
    expect([two.subtotal.amount, two.discount.amount, two.total.amount]).toEqual([90_000, 0, 97_000]); // below 100.000: no discount
  });

  it("only staff who handle the order's location may change it", async () => {
    const s = await shop();
    const placed = await s.order([{ variantId: s.oil, quantity: 2 }]);
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF"); // not assigned to Tunis
    await s.amend(placed.id, [{ variantId: s.oil, quantity: 1 }], "Customer changed mind", bearer(staff.accessToken)).expect(404);
  });
});

describe("the database guard", () => {
  it("refuses any other change of amounts or lines, and amendments of closed orders", async () => {
    const s = await shop();
    const placed = await s.order([{ variantId: s.oil, quantity: 2 }]);
    const lineId = (await db.orderLine.findFirstOrThrow({ where: { orderId: placed.id } })).id;

    await expect(db.$executeRaw`UPDATE orders SET subtotal = 1, total = 7001 WHERE id = ${placed.id}::uuid`).rejects.toThrow(/amendment of an open order/);
    await expect(db.$executeRaw`DELETE FROM order_lines WHERE id = ${lineId}::uuid`).rejects.toThrow(/amendment of an open order/);
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.order_amendment', 'on', true)`;
        await tx.$executeRaw`UPDATE order_lines SET unit_price = 1, line_total = 2 WHERE id = ${lineId}::uuid`;
      }),
    ).rejects.toThrow(/quantities only/);
    await expect(db.$executeRaw`UPDATE orders SET delivery_fee = 0, total = total - 7000 WHERE id = ${placed.id}::uuid`).rejects.toThrow(/terms are immutable/);

    await s.step(placed.id, "cancel").catch(() => undefined);
    await http().post(`${s.base}/orders/${placed.id}/cancel`).set(s.auth).send({ reason: "Test" });
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.order_amendment', 'on', true)`;
        await tx.$executeRaw`UPDATE orders SET subtotal = subtotal - 1, total = total - 1 WHERE id = ${placed.id}::uuid`;
      }),
    ).rejects.toThrow(/amendment of an open order/);
    await expect(db.$executeRaw`UPDATE order_amendments SET reason = 'x'`).resolves.toBe(0); // none yet; append-only checked below
  });

  it("keeps the amendment record append-only", async () => {
    const s = await shop();
    const placed = await s.order([{ variantId: s.oil, quantity: 2 }]);
    await s.amend(placed.id, [{ variantId: s.oil, quantity: 1 }]).expect(200);
    await expect(db.$executeRaw`UPDATE order_amendments SET reason = 'rewritten'`).rejects.toThrow();
    await expect(db.$executeRaw`DELETE FROM order_amendments`).rejects.toThrow();
  });
});
