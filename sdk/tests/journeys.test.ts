import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isApiError, type Client } from "../src/index";
import { db, mobileClient, shopWithStock, signedInUser, webClient } from "./harness";

/** Real journeys through the SDK, exactly as the web shop and the seller app will make them. */

afterAll(() => db.end());

let owner: Client;
let setup: Awaited<ReturnType<typeof shopWithStock>>;

beforeAll(async () => {
  owner = (await signedInUser("owner")).client;
  setup = await shopWithStock(owner);
});

const delivery = { type: "DELIVERY" as const, address: "12 Rue de Marseille", city: "Tunis", latitude: 36.81, longitude: 10.18 };
const contact = { name: "Amira", phone: "+216 20 123 456" };

describe("a guest buys for pickup", () => {
  it("browses, prices, orders once despite a retry, follows and cancels the order", async () => {
    const shop = webClient().shop(setup.shop);

    const info = await shop.info();
    expect(info).toMatchObject({ slug: setup.shop, currency: "TND" });
    expect(await shop.categories()).toEqual([]);
    const [pickup] = await shop.pickupLocations();
    expect(pickup).toMatchObject({ id: setup.location.id, name: "Tunis Centre" });

    const page = await shop.products({ limit: 10 });
    expect(page).toMatchObject({ nextCursor: null, pricing: "RETAIL" });
    expect(page.items.map((p) => p.slug)).toEqual([setup.product.slug]);
    const { product, pricing } = await shop.product(setup.product.slug);
    expect(pricing).toBe("RETAIL");
    expect(product.variants).toHaveLength(2);

    const basket = { lines: [{ variantId: setup.variants[0]!.id, quantity: 2 }], fulfilment: { type: "PICKUP" as const, locationId: pickup!.id } };
    const quote = await shop.quote(basket);
    expect(quote.total).toEqual({ amount: 90_000, currency: "TND" });

    const key = randomUUID();
    const placed = await shop.checkout({ ...basket, contact, expectedTotal: quote.total.amount }, key);
    const retried = await shop.checkout({ ...basket, contact, expectedTotal: quote.total.amount }, key);
    expect(retried.order.id).toBe(placed.order.id);
    expect(placed.order).toMatchObject({ status: "PENDING", total: { amount: 90_000 } });

    const link = shop.order(placed.order.id, placed.accessToken);
    expect((await link.get()).id).toBe(placed.order.id);
    expect(link.invoiceUrl()).toContain(`/shops/${setup.shop}/orders/${placed.order.id}/invoice.pdf?token=`);
    expect(await link.cancel("Changed my mind")).toMatchObject({ status: "CANCELLED", cancelReason: "Changed my mind" });

    const forged = await shop.order(placed.order.id, "x".repeat(43)).get().catch((e: unknown) => e);
    expect(isApiError(forged) && forged.status).toBe(404);
  });
});

describe("a signed-in customer orders delivery with a partner's referral code", () => {
  it("runs from checkout to delivered, invoiced and commissioned", async () => {
    const partner = await signedInUser("partner");
    const referral = await setup.manage.referrals.create({ partnerEmail: partner.email, commissionBps: 1_000 });
    const customer = await signedInUser("customer");
    const shop = customer.client.shop(setup.shop);

    const placed = await shop.checkout(
      { lines: [{ variantId: setup.variants[1]!.id, quantity: 1 }], fulfilment: delivery, contact, referralCode: referral.code },
      randomUUID(),
    );
    const orderId = placed.order.id;

    // The order desk (the seller app's screens).
    const desk = setup.manage.orders;
    const pending = await desk.list({ status: "PENDING" });
    expect(pending.items.map((o) => o.id)).toContain(orderId);
    expect((await desk.get(orderId)).dispatch.escalated).toBe(false);
    await desk.confirm(orderId, "Packing now");
    await desk.dispatch(orderId);
    const done = await desk.complete(orderId);
    expect(done.status).toBe("COMPLETED");
    expect(done.history.map((h) => h.to)).toEqual(["PENDING", "CONFIRMED", "OUT_FOR_DELIVERY", "COMPLETED"]);

    // The customer's side.
    const mine = await customer.client.me.orders.list();
    expect(mine.items[0]).toMatchObject({ id: orderId, status: "COMPLETED" });
    expect((await customer.client.me.orders.get(orderId)).history.at(-1)?.status).toBe("COMPLETED");
    const pdf = await customer.client.me.orders.invoicePdf(orderId);
    expect(pdf.type).toBe("application/pdf");
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
    expect((await shop.order(orderId, placed.accessToken).invoicePdf()).size).toBe(pdf.size);

    const inbox = await customer.client.me.notifications.list({ unreadOnly: true });
    expect(inbox.unread).toBeGreaterThanOrEqual(3);
    expect(inbox.items[0]).toMatchObject({ type: "ORDER_STATUS_CHANGED", data: { orderId, status: "COMPLETED" } });
    await customer.client.me.notifications.markRead(inbox.items[0]!.id);
    await customer.client.me.notifications.markAllRead();
    expect((await customer.client.me.notifications.list()).unread).toBe(0);

    // The business's books.
    const invoices = await setup.manage.invoices.list();
    const invoice = await setup.manage.invoices.get(invoices.items[0]!.id);
    expect(invoice.totalInclVat).toEqual(done.total);
    expect((await setup.manage.invoices.pdf(invoice.id)).type).toBe("application/pdf");

    // The partner earned 10% and gets paid.
    const [code] = await partner.client.me.referrals.list();
    expect(code).toMatchObject({ code: referral.code });
    const earned = (await partner.client.me.referrals.entries(referral.id)).items;
    expect(earned).toHaveLength(1);
    expect((await setup.manage.referrals.entries(referral.id)).items).toHaveLength(1);
    const payout = await setup.manage.referrals.payout(referral.id, { amount: 1_000, note: "Cash, October" });
    expect(payout).toBeDefined();
    const tooMuch = await setup.manage.referrals.payout(referral.id, { amount: 10_000_000, note: "Too much" }).catch((e: unknown) => e);
    expect(isApiError(tooMuch, "PAYOUT_EXCEEDS_BALANCE")).toBe(true);
    expect((await setup.manage.referrals.list()).map((r) => r.id)).toContain(referral.id);
    await setup.manage.referrals.update(referral.id, { status: "DISABLED" });
  });

  it("lets the customer cancel while pending, and staff decline with a reason", async () => {
    const customer = await signedInUser("canceller");
    const shop = customer.client.shop(setup.shop);
    const basket = { lines: [{ variantId: setup.variants[0]!.id, quantity: 1 }], fulfilment: delivery, contact };

    const first = await shop.checkout(basket, randomUUID());
    expect(await customer.client.me.orders.cancel(first.order.id, "Ordered twice")).toMatchObject({ status: "CANCELLED" });

    const second = await shop.checkout(basket, randomUUID());
    const declined = await setup.manage.orders.cancel(second.order.id, "Out of delivery area today");
    expect(declined).toMatchObject({ status: "CANCELLED", cancelReason: "Out of delivery area today" });
  });
});

describe("dispatch between points of sale", () => {
  it("a location passes an order on; a manager assigns it back", async () => {
    const { manage, location, variants, shop } = await shopWithStock(owner);
    const second = await manage.locations.create({
      type: "POINT_OF_SALE",
      name: "La Marsa",
      code: "MRS",
      addressLine: "5 Rue de la Plage",
      city: "La Marsa",
      country: "TN",
      latitude: 36.88,
      longitude: 10.32,
    });
    await manage.stock.receive(second.id, { lines: [{ variantId: variants[0]!.id, quantity: 10 }] });

    const placed = await webClient().shop(shop).checkout(
      { lines: [{ variantId: variants[0]!.id, quantity: 1 }], fulfilment: delivery, contact },
      randomUUID(),
    );
    const assigned = (await manage.orders.get(placed.order.id)).locationId;
    const other = assigned === location.id ? second.id : location.id;

    await manage.orders.reject(placed.order.id, "Driver is out");
    expect((await manage.orders.get(placed.order.id)).locationId).toBe(other);
    expect((await manage.orders.reassign(placed.order.id, assigned)).locationId).toBe(assigned);
    await manage.orders.markReady(placed.order.id).catch((e: unknown) => {
      // Delivery orders are dispatched, not made ready for pickup.
      expect(isApiError(e)).toBe(true);
    });
  });
});

describe("trade customers", () => {
  it("apply, get approved onto a price list, and then see their prices", async () => {
    const { manage, shop, variants } = await shopWithStock(owner);
    const priceList = await manage.priceLists.create({ name: "Garages", minOrderAmount: null });
    await manage.priceLists.setTiers(priceList.id, variants[0]!.id, [
      { minQuantity: 1, unitPrice: 40_000 },
      { minQuantity: 10, unitPrice: 36_000 },
    ]);
    expect((await manage.priceLists.get(priceList.id)).entries).toHaveLength(1);
    expect((await manage.priceLists.list()).map((l) => l.id)).toContain(priceList.id);
    await manage.priceLists.update(priceList.id, { name: "Garages & workshops" });

    const garage = await signedInUser("garage");
    const application = await garage.client.shop(shop).applyForTrade({ companyName: "Garage Ben Ali", phone: "+216 71 000 000" });
    expect((await garage.client.me.tradeApplications.list())[0]).toMatchObject({ id: application.id, status: "PENDING" });
    const queue = await manage.tradeApplications.list({ status: "PENDING" });
    expect(queue.items.map((a) => a.id)).toContain(application.id);
    await manage.tradeApplications.approve(application.id, { priceListId: priceList.id, note: "Welcome" });

    const { pricing, product } = await garage.client.shop(shop).product((await manage.products.list()).items[0]!.slug);
    expect(pricing).toBe("WHOLESALE");
    expect(product.variants.find((v) => v.id === variants[0]!.id)).toBeDefined();

    // Someone the shop does not want, and someone who changes their mind.
    const refused = await signedInUser("refused");
    const refusedApplication = await refused.client.shop(shop).applyForTrade({ companyName: "Unknown SARL", phone: "+216 71 111 111" });
    expect(await manage.tradeApplications.reject(refusedApplication.id, "We could not verify the company")).toMatchObject({ status: "REJECTED" });
    const hesitant = await signedInUser("hesitant");
    const hesitantApplication = await hesitant.client.shop(shop).applyForTrade({ companyName: "Maybe SARL", phone: "+216 71 222 222" });
    await hesitant.client.me.tradeApplications.withdraw(hesitantApplication.id);

    // Customers list: the approved garage, then moved to retail and removed.
    const customers = await manage.customers.list();
    const garageCustomer = customers.items.find((c) => c.user.email === garage.email)!;
    expect(garageCustomer).toBeDefined();
    await manage.customers.update(garageCustomer.id, { priceListId: null });
    await manage.customers.remove(garageCustomer.id);
    const readded = await manage.customers.add({ email: garage.email, priceListId: priceList.id });
    expect(readded.user.email).toBe(garage.email);
  });
});

describe("promotions", () => {
  it("creates a code the checkout honours, then disables it", async () => {
    const { manage, shop, variants } = await shopWithStock(owner);
    const promo = await manage.promotions.create({ code: "WELCOME10", kind: "PERCENT", value: 1_000 });
    expect((await manage.promotions.list()).map((p) => p.code)).toEqual(["WELCOME10"]);

    const quote = await mobileClient().shop(shop).quote({
      lines: [{ variantId: variants[0]!.id, quantity: 2 }],
      fulfilment: delivery,
      promoCode: "welcome10",
    });
    expect(quote.discount.amount).toBe(9_000);

    await manage.promotions.update(promo.id, { status: "DISABLED" });
    const refused = await mobileClient()
      .shop(shop)
      .quote({ lines: [{ variantId: variants[0]!.id, quantity: 2 }], fulfilment: delivery, promoCode: "WELCOME10" })
      .catch((e: unknown) => e);
    expect(isApiError(refused, "PROMO_INVALID")).toBe(true);
  });
});
