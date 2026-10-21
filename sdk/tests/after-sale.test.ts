import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isApiError, type Client } from "../src/index";
import { db, shopWithStock, signedInUser, webClient } from "./harness";

/** After the sale and around it: changing orders, returns, reports, the vehicle finder, addresses, contact. */

afterAll(() => db.end());

let owner: Client;
let setup: Awaited<ReturnType<typeof shopWithStock>>;

beforeAll(async () => {
  owner = (await signedInUser("owner")).client;
  setup = await shopWithStock(owner);
});

const delivery = { type: "DELIVERY" as const, address: "12 Rue de Marseille", city: "Tunis", latitude: 36.81, longitude: 10.18 };
const contact = { name: "Amira", phone: "+216 20 123 456" };

async function deliver(orderId: string) {
  const desk = setup.manage.orders;
  await desk.confirm(orderId);
  await desk.dispatch(orderId);
  return desk.complete(orderId);
}

describe("changing an order and taking goods back", () => {
  it("amends an open order, then refunds a return with a credit note the customer and guest can download", async () => {
    const [oneLitre, fiveLitres] = setup.variants;
    const customer = await signedInUser("buyer");
    const placed = await customer.client.shop(setup.shop).checkout(
      { lines: [{ variantId: oneLitre!.id, quantity: 3 }, { variantId: fiveLitres!.id, quantity: 1 }], fulfilment: delivery, contact },
      randomUUID(),
    );

    const amended = await setup.manage.orders.amend(placed.order.id, { lines: [{ variantId: fiveLitres!.id, quantity: 0 }], reason: "Out of 5 L today" });
    expect(amended.lines.map((l) => l.quantity)).toEqual([3]);
    expect(amended.amendments).toHaveLength(1);
    const nothing = await setup.manage.orders.amend(placed.order.id, { lines: [{ variantId: oneLitre!.id, quantity: 3 }], reason: "No change" }).catch((e: unknown) => e);
    expect(isApiError(nothing, "NOTHING_CHANGED")).toBe(true);

    await deliver(placed.order.id);
    const note = await setup.manage.orders.returnGoods(placed.order.id, { lines: [{ variantId: oneLitre!.id, quantity: 1 }], reason: "One bottle leaked", restock: false });
    expect(note).toMatchObject({ number: expect.stringMatching(/^AV-\d{4}-000001$/), totalInclVat: { amount: 45_000, currency: "TND" }, restocked: false });
    expect((await setup.manage.orders.get(placed.order.id)).creditNotes.map((n) => n.id)).toEqual([note.id]);
    expect((await setup.manage.creditNotes.list()).items.map((n) => n.id)).toEqual([note.id]);
    expect((await setup.manage.creditNotes.pdf(note.id)).type).toBe("application/pdf");

    expect((await customer.client.me.orders.creditNotePdf(placed.order.id, note.id)).type).toBe("application/pdf");
    const stranger = await signedInUser("stranger");
    const refused = await stranger.client.me.orders.creditNotePdf(placed.order.id, note.id).catch((e: unknown) => e);
    expect(isApiError(refused) && refused.status).toBe(404);

    // A guest's copy, with the order's access token.
    const guest = await webClient().shop(setup.shop).checkout({ lines: [{ variantId: oneLitre!.id, quantity: 1 }], fulfilment: delivery, contact }, randomUUID());
    await deliver(guest.order.id);
    const guestNote = await setup.manage.orders.returnGoods(guest.order.id, { lines: [{ variantId: oneLitre!.id, quantity: 1 }], reason: "Not needed", restock: true });
    const link = webClient().shop(setup.shop).order(guest.order.id, guest.accessToken);
    expect((await link.creditNotePdf(guestNote.id)).type).toBe("application/pdf");
    expect(link.creditNoteUrl(guestNote.id)).toContain(`/credit-notes/${guestNote.id}/pdf?token=`);
  });
});

describe("reports", () => {
  it("shows sales and refunds, and what needs reordering", async () => {
    const report = await setup.manage.reports.sales();
    expect(report.totals.orders).toBeGreaterThanOrEqual(2);
    expect(report.totals.refunds.amount).toBeGreaterThanOrEqual(90_000);
    expect(report.byDay).toHaveLength(30);

    const [oneLitre] = setup.variants;
    await setup.manage.products.updateVariant(setup.product.id, oneLitre!.id, { reorderLevel: 1_000 });
    const low = await setup.manage.reports.lowStock();
    expect(low.map((item) => item.variantId)).toContain(oneLitre!.id);
    expect(await setup.manage.reports.lowStock(setup.location.id)).toHaveLength(low.length);
    await setup.manage.products.updateVariant(setup.product.id, oneLitre!.id, { reorderLevel: null });
  });
});

describe("vehicle finder", () => {
  it("imports fitments, offers the picker and lists what fits", async () => {
    const [oneLitre] = setup.variants;
    const csv = `make,model,engine,year_from,year_to,sku,note\nPeugeot,208,1.6 HDi,2012,2019,${oneLitre!.sku},3.75 L`;
    expect(await setup.manage.fitments.import(csv, { dryRun: true })).toMatchObject({ dryRun: true, rows: 1 });
    expect(await setup.manage.fitments.import(csv)).toMatchObject({ dryRun: false, rows: 1, vehicles: 1 });
    expect(await (await setup.manage.fitments.export()).text()).toContain("Peugeot,208,1.6 HDi");

    const shop = webClient().shop(setup.shop);
    expect(await shop.vehicles({ make: "Peugeot", model: "208" })).toEqual({ makes: ["Peugeot"], models: ["208"], engines: ["1.6 HDi"] });
    const fits = await shop.products({ make: "Peugeot", model: "208", engine: "1.6 HDi", year: 2015 });
    expect(fits.items.map((p) => p.id)).toEqual([setup.product.id]);
    expect(fits.items[0]!.variants.find((v) => v.id === oneLitre!.id)?.fitmentNote).toBe("3.75 L");
  });
});

describe("around the shop", () => {
  it("lists shops, takes a customer's message, and keeps their addresses", async () => {
    const directory = await webClient().shops({ limit: 100 });
    expect(directory.items.map((s) => s.slug)).toContain(setup.shop);

    expect(await webClient().shop(setup.shop).contact({ name: "Karim", email: "karim@example.com", message: "Do you deliver to Sousse on Saturdays?" })).toEqual({ sent: true });

    const { client } = await signedInUser("addresses");
    const home = await client.me.addresses.add({ label: "Home", address: "12 Rue de Marseille", city: "Tunis", latitude: 36.81, longitude: 10.18 });
    expect(home.isDefault).toBe(true); // the first one
    const garage = await client.me.addresses.add({ label: "Garage", address: "Zone industrielle", city: "Ben Arous", latitude: 36.75, longitude: 10.22 });
    expect(await client.me.addresses.update(garage.id, { isDefault: true })).toMatchObject({ isDefault: true });
    expect((await client.me.addresses.list()).map((a) => a.label)).toEqual(["Garage", "Home"]);
    await client.me.addresses.remove(home.id);
    expect(await client.me.addresses.list()).toHaveLength(1);
  });
});
