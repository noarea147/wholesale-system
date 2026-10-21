import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, PASSWORD, registerVerifiedUser, resetDatabase } from "./helpers.js";
import { shopWithOrders } from "./shop-fixture.js";

const testApp = buildTestApp();
const { http } = testApp;
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const home = { label: "Home", address: "12 Rue de Marseille", city: "Tunis", latitude: 36.8008, longitude: 10.1815 };

describe("saved addresses", () => {
  it("keeps one default, lists it first, and is private to its owner", async () => {
    const me = await registerVerifiedUser(testApp);
    const auth = bearer(me.accessToken);
    const first = (await http().post("/me/addresses").set(auth).send(home).expect(201)).body.data;
    expect(first.isDefault).toBe(true); // the first address is the default
    const garage = (await http().post("/me/addresses").set(auth).send({ ...home, label: "Garage", isDefault: true }).expect(201)).body.data;
    const list = (await http().get("/me/addresses").set(auth).expect(200)).body.data;
    expect(list.map((a: { label: string; isDefault: boolean }) => [a.label, a.isDefault])).toEqual([["Garage", true], ["Home", false]]);

    await http().patch(`/me/addresses/${first.id}`).set(auth).send({ isDefault: true }).expect(200);
    expect(await db.customerAddress.count({ where: { userId: me.userId, isDefault: true } })).toBe(1);
    await http().patch(`/me/addresses/${first.id}`).set(auth).send({ latitude: 36.9 }).expect(400); // both coordinates together

    const other = await registerVerifiedUser(testApp);
    await http().patch(`/me/addresses/${garage.id}`).set(bearer(other.accessToken)).send({ label: "Mine now" }).expect(404);
    await http().delete(`/me/addresses/${garage.id}`).set(bearer(other.accessToken)).expect(404);
    await http().delete(`/me/addresses/${garage.id}`).set(auth).expect(204);
  });

  it("caps the address book", async () => {
    const me = await registerVerifiedUser(testApp);
    for (let i = 0; i < 20; i++) await http().post("/me/addresses").set(bearer(me.accessToken)).send({ ...home, label: `A${i}` }).expect(201);
    expect((await http().post("/me/addresses").set(bearer(me.accessToken)).send(home).expect(422)).body.error.code).toBe("TOO_MANY_ADDRESSES");
  });
});

describe("deleting an account", () => {
  it("removes saved addresses and strips the person from their orders, which shops keep", async () => {
    const s = await shopWithOrders(testApp);
    const me = await registerVerifiedUser(testApp);
    const auth = bearer(me.accessToken);
    await http().post("/me/addresses").set(auth).send(home).expect(201);
    const slug = (await db.business.findUniqueOrThrow({ where: { id: s.businessId } })).slug;
    const placed = (
      await http()
        .post(`/shops/${slug}/checkout`)
        .set(auth)
        .set("Idempotency-Key", randomUUID())
        .send({ lines: [{ variantId: s.oil, quantity: 1 }], fulfilment: { type: "DELIVERY", address: "12 Rue de Marseille", city: "Tunis", latitude: 36.80083, longitude: 10.18147 }, contact: { name: "Sami Real Name", phone: "+216 20 111 222", email: "sami@example.com" }, note: "Ring twice" })
        .expect(201)
    ).body.data.order;

    await http().delete("/users/me").set(auth).send({ password: PASSWORD }).expect(204);

    expect(await db.customerAddress.count({ where: { userId: me.userId } })).toBe(0);
    const order = await db.order.findUniqueOrThrow({ where: { id: placed.id } });
    expect(order).toMatchObject({ contactName: "Deleted customer", contactPhone: "-", contactEmail: null, customerNote: "", deliveryAddress: "-", deliveryCity: "Tunis" });
    expect(order.deliveryLatitude).toBe(36.8);
    expect(order.deliveryLongitude).toBe(10.18);
    expect(order.total).toBe(placed.total.amount); // the shop's figures are untouched
  });
});
