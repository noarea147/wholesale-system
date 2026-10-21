import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, registerVerifiedUser, resetDatabase } from "./helpers.js";
import { shopWithOrders } from "./shop-fixture.js";

const testApp = buildTestApp();
const { http } = testApp;
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const localToday = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

describe("sales report", () => {
  it("agrees with the invoices and credit notes: sales, refunds, net, days, stores, best sellers, outcomes", async () => {
    const s = await shopWithOrders(testApp);
    const first = await s.order([{ variantId: s.oil, quantity: 2 }]); // 90.000 + 7.000
    const second = await s.order([{ variantId: s.filter, quantity: 3 }]); // 45.000 + 7.000
    const cancelled = await s.order([{ variantId: s.filter, quantity: 1 }]);
    for (const order of [first, second]) for (const step of ["confirm", "dispatch", "complete"]) await s.step(order.id, step);
    await http().post(`${s.base}/orders/${cancelled.id}/cancel`).set(s.auth).send({ reason: "Out of stock" }).expect(200);
    await http().post(`${s.base}/orders/${second.id}/returns`).set(s.auth).send({ lines: [{ variantId: s.filter, quantity: 1 }], reason: "Wrong size", restock: true }).expect(201);

    const report = (await http().get(`${s.base}/reports/sales`).set(s.auth).expect(200)).body.data;
    expect(report.totals).toMatchObject({
      orders: 2,
      sales: { amount: 97_000 + 52_000, currency: "TND" },
      refunds: { amount: 15_000 },
      refundCount: 1,
      net: { amount: 149_000 - 15_000 },
      averageOrder: { amount: 74_500 },
    });
    expect(report.byDay).toHaveLength(30);
    const today = report.byDay.at(-1);
    expect(today).toMatchObject({ day: report.period.to, orders: 2, sales: { amount: 149_000 }, refunds: { amount: 15_000 } });
    expect(report.byLocation).toEqual([expect.objectContaining({ name: "Tunis", orders: 2, sales: { amount: 149_000, currency: "TND" } })]);
    expect(report.topProducts.map((p: { sku: string; quantity: number }) => [p.sku, p.quantity])).toEqual([["OIL", 2], ["FLT", 3]]);
    expect(report.outcomes).toEqual({ COMPLETED: 2, CANCELLED: 1 });
  });

  it("counts days in the business's time zone, not the server's", async () => {
    const s = await shopWithOrders(testApp);
    await http().patch(s.base).set(s.auth).send({ timezone: "Pacific/Kiritimati" }).expect(200); // UTC+14
    const order = await s.order([{ variantId: s.oil, quantity: 1 }]);
    for (const step of ["confirm", "dispatch", "complete"]) await s.step(order.id, step);
    const day = localToday("Pacific/Kiritimati");
    const report = (await http().get(`${s.base}/reports/sales?from=${day}&to=${day}`).set(s.auth).expect(200)).body.data;
    expect(report.byDay).toEqual([expect.objectContaining({ day, orders: 1 })]);
  });

  it("validates the period, and is for managers", async () => {
    const s = await shopWithOrders(testApp);
    await http().get(`${s.base}/reports/sales?from=2026-10-10&to=2026-10-01`).set(s.auth).expect(400);
    expect((await http().get(`${s.base}/reports/sales?from=2024-01-01&to=2026-01-01`).set(s.auth).expect(422)).body.error.code).toBe("PERIOD_TOO_LONG");
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
    await http().get(`${s.base}/reports/sales`).set(bearer(staff.accessToken)).expect(403);
  });
});

describe("low stock", () => {
  it("lists items at their reorder level, alerts the location's people once, and again after a restock", async () => {
    const s = await shopWithOrders(testApp);
    const product = await db.variant.findFirstOrThrow({ where: { id: s.oil } });
    await http().patch(`${s.base}/products/${product.productId}/variants/${s.oil}`).set(s.auth).send({ reorderLevel: 5 }).expect(200);
    const job = testApp.container.jobs.lowStock;

    expect(await job.check()).toBe(0); // 10 available
    await s.order([{ variantId: s.oil, quantity: 6 }]); // reserves 6 → 4 available
    const listed = (await http().get(`${s.base}/reports/low-stock`).set(s.auth).expect(200)).body.data;
    expect(listed).toEqual([expect.objectContaining({ variantId: s.oil, available: 4, reorderLevel: 5, locationName: "Tunis" })]);

    expect(await job.check()).toBe(1);
    expect(await job.check()).toBe(0); // told once
    const alerts = await db.notification.findMany({ where: { type: "LOW_STOCK" } });
    expect(alerts.map((a) => a.userId)).toEqual([s.owner.userId]);
    expect(alerts[0]!.title).toBe("Low stock: Oil — 1");
    expect(alerts[0]!.body).toBe("Tunis: 4 left");

    // Restocked above the level: the alert closes, and a new drop alerts again.
    await http().post(`${s.base}/locations/${s.location.id}/stock/receipts`).set(s.auth).send({ lines: [{ variantId: s.oil, quantity: 10 }] }).expect(204);
    expect(await job.check()).toBe(0);
    expect(await db.lowStockAlert.count({ where: { resolvedAt: null } })).toBe(0);
    await s.order([{ variantId: s.oil, quantity: 10 }]); // 14 → 4 available
    expect(await job.check()).toBe(1);
  });

  it("staff see only their locations' low stock", async () => {
    const s = await shopWithOrders(testApp);
    const product = await db.variant.findFirstOrThrow({ where: { id: s.oil } });
    await http().patch(`${s.base}/products/${product.productId}/variants/${s.oil}`).set(s.auth).send({ reorderLevel: 20 }).expect(200);
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF"); // assigned nowhere
    expect((await http().get(`${s.base}/reports/low-stock`).set(bearer(staff.accessToken)).expect(200)).body.data).toEqual([]);
    expect((await http().get(`${s.base}/reports/low-stock`).set(s.auth).expect(200)).body.data).toHaveLength(1);
  });
});
