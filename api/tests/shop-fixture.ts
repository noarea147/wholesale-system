import { randomUUID } from "node:crypto";
import { buildTestApp, db, ownerWithBusiness } from "./helpers.js";

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** A shop in Tunis with Oil 1 L at 45.000 (10 in stock) and Filter at 15.000 (10 in stock); delivery 7.000. */
export async function shopWithOrders(testApp: ReturnType<typeof buildTestApp>) {
  const { http } = testApp;
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;
  await http().patch(base).set(auth).send({ deliveryFee: 7_000, freeDeliveryThreshold: null }).expect(200);
  const location = (
    await http().post(`${base}/locations`).set(auth).send({ type: "POINT_OF_SALE", name: "Tunis", code: "TUN", addressLine: "Rue 1", city: "Tunis", country: "TN", latitude: 36.8, longitude: 10.18 }).expect(201)
  ).body.data;
  const product = async (name: string, sku: string, price: number) => {
    const created = (await http().post(`${base}/products`).set(auth).send({ name, variants: [{ sku, name: "1", price }] }).expect(201)).body.data;
    await http().patch(`${base}/products/${created.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
    return created.variants[0].id as string;
  };
  const oil = await product("Oil", "OIL", 45_000);
  const filter = await product("Filter", "FLT", 15_000);
  await http().post(`${base}/locations/${location.id}/stock/receipts`).set(auth).send({ lines: [{ variantId: oil, quantity: 10 }, { variantId: filter, quantity: 10 }] }).expect(204);

  const order = async (lines: { variantId: string; quantity: number }[], extra: object = {}) =>
    (
      await http()
        .post(`/shops/${shopSlug}/checkout`)
        .set("Idempotency-Key", randomUUID())
        .send({ lines, fulfilment: { type: "DELIVERY", address: "Rue 2", city: "Tunis", latitude: 36.81, longitude: 10.19 }, contact: { name: "Amira", phone: "+216 20 000 000", email: "amira@example.com" }, ...extra })
        .expect(201)
    ).body.data.order as { id: string; total: { amount: number } };
  const amend = (orderId: string, lines: { variantId: string; quantity: number }[], reason = "Customer refused one bottle", as = auth) =>
    http().post(`${base}/orders/${orderId}/amend`).set(as).send({ lines, reason });
  const step = (orderId: string, action: string) => http().post(`${base}/orders/${orderId}/${action}`).set(auth).send({}).expect(200);
  const reserved = async (variantId: string) =>
    (await db.stockLevel.findFirstOrThrow({ where: { locationId: location.id, variantId } })).reserved;
  return { owner, auth, base, businessId, shopSlug, location, oil, filter, order, amend, step, reserved };
}
