import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { InventoryRepository } from "../src/modules/inventory/inventory.repository.js";
import { StockLedger, type StockLine } from "../src/modules/inventory/stock-ledger.js";
import { buildTestApp, db, ownerWithBusiness, registerVerifiedUser, resetDatabase, addMember } from "./helpers.js";

const testApp = buildTestApp();
const { http } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const warehouseInput = {
  type: "WAREHOUSE",
  name: "Central warehouse",
  code: "wh-tunis",
  addressLine: "Zone industrielle",
  city: "Tunis",
  country: "tn",
};
const posInput = (code: string, latitude = 36.8, longitude = 10.18) => ({
  type: "POINT_OF_SALE",
  name: `Shop ${code}`,
  code,
  addressLine: "Avenue Habib Bourguiba",
  city: "Tunis",
  country: "TN",
  latitude,
  longitude,
});

/** A business with a warehouse, two points of sale and one published product with two variants. */
async function setup() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;

  const warehouse = (await http().post(`${base}/locations`).set(auth).send(warehouseInput).expect(201)).body.data;
  const posA = (await http().post(`${base}/locations`).set(auth).send(posInput("POS-A")).expect(201)).body.data;
  const posB = (await http().post(`${base}/locations`).set(auth).send(posInput("POS-B", 35.82, 10.63)).expect(201)).body.data;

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

  return { owner, auth, base, businessId, shopSlug, warehouse, posA, posB, product, oneLitre: oneLitre!, fiveLitre: fiveLitre! };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function receive(s: Setup, locationId: string, lines: StockLine[]) {
  await http().post(`${s.base}/locations/${locationId}/stock/receipts`).set(s.auth).send({ lines }).expect(204);
}

async function level(locationId: string, variantId: string) {
  const row = await db.stockLevel.findUnique({ where: { locationId_variantId: { locationId, variantId } } });
  return { onHand: row?.onHand ?? 0, reserved: row?.reserved ?? 0 };
}

/** Runs ledger operations the way Phase 4 orders will: inside a transaction. */
function withLedger(businessId: string, work: (ledger: StockLedger) => Promise<void>) {
  return db.$transaction((tx) => work(new StockLedger(new InventoryRepository(tx), { businessId, actorUserId: null })));
}

async function addStaff(s: Setup, assignedLocationIds: string[]) {
  const staff = await registerVerifiedUser(testApp);
  await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
  for (const locationId of assignedLocationIds) {
    const current = (await http().get(`${s.base}/locations/${locationId}/members`).set(s.auth).expect(200)).body.data;
    const userIds = [...current.map((u: { id: string }) => u.id), staff.userId];
    await http().put(`${s.base}/locations/${locationId}/members`).set(s.auth).send({ userIds }).expect(200);
  }
  return { ...staff, auth: bearer(staff.accessToken) };
}

describe("locations", () => {
  it("normalises codes and country, and requires coordinates for points of sale", async () => {
    const s = await setup();
    expect(s.warehouse).toMatchObject({ code: "WH-TUNIS", coordinates: null, address: { country: "TN" } });
    expect(s.posA.coordinates).toEqual({ latitude: 36.8, longitude: 10.18 });

    const { latitude: _lat, longitude: _lng, ...noCoordinates } = posInput("POS-X");
    await http().post(`${s.base}/locations`).set(s.auth).send(noCoordinates).expect(400);
    await http().post(`${s.base}/locations`).set(s.auth).send({ ...posInput("POS-Y"), longitude: undefined }).expect(400);
  });

  it("rejects duplicate codes and changing the type", async () => {
    const s = await setup();
    const dup = await http().post(`${s.base}/locations`).set(s.auth).send(posInput("pos-a")).expect(409);
    expect(dup.body.error.code).toBe("CODE_TAKEN");
    await http().patch(`${s.base}/locations/${s.warehouse.id}`).set(s.auth).send({ type: "POINT_OF_SALE" }).expect(400);
  });

  it("cannot remove a point of sale's coordinates", async () => {
    const s = await setup();
    await http().patch(`${s.base}/locations/${s.posA.id}`).set(s.auth).send({ latitude: null, longitude: null }).expect(400);
  });

  it("only assigns members of the business", async () => {
    const s = await setup();
    const outsider = await registerVerifiedUser(testApp);
    await http().put(`${s.base}/locations/${s.posA.id}/members`).set(s.auth).send({ userIds: [outsider.userId] }).expect(400);
  });
});

describe("receiving and counting stock", () => {
  it("adds stock and writes a ledger row with the resulting balance", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 100 }]);
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 20 }]);

    expect(await level(s.warehouse.id, s.oneLitre.id)).toEqual({ onHand: 120, reserved: 0 });
    const movements = (await http().get(`${s.base}/stock-movements?locationId=${s.warehouse.id}`).set(s.auth).expect(200)).body.data;
    expect(movements.map((m: { type: string; onHandDelta: number; onHandAfter: number }) => [m.type, m.onHandDelta, m.onHandAfter])).toEqual([
      ["RECEIPT", 20, 120],
      ["RECEIPT", 100, 100],
    ]);
    expect(movements[0].actorUserId).toBe(s.owner.userId);
    // Readable without extra lookups: what moved, and where.
    expect(movements[0].variant).toEqual({ id: s.oneLitre.id, sku: expect.any(String), name: expect.any(String), productName: expect.any(String) });
    expect(movements[0].location).toEqual({ id: s.warehouse.id, name: s.warehouse.name });
  });

  it("refuses archived variants, inactive locations and other businesses' variants", async () => {
    const s = await setup();
    const other = await setup();
    const url = `${s.base}/locations/${s.warehouse.id}/stock/receipts`;

    await http().patch(`${s.base}/products/${s.product.id}/variants/${s.fiveLitre.id}`).set(s.auth).send({ status: "ARCHIVED" }).expect(200);
    await http().post(url).set(s.auth).send({ lines: [{ variantId: s.fiveLitre.id, quantity: 1 }] }).expect(422);
    await http().post(url).set(s.auth).send({ lines: [{ variantId: other.oneLitre.id, quantity: 1 }] }).expect(404);

    await http().patch(`${s.base}/locations/${s.warehouse.id}`).set(s.auth).send({ status: "INACTIVE" }).expect(200);
    await http().post(url).set(s.auth).send({ lines: [{ variantId: s.oneLitre.id, quantity: 1 }] }).expect(403);
  });

  it("rejects zero, negative, fractional and duplicated lines", async () => {
    const s = await setup();
    const url = `${s.base}/locations/${s.warehouse.id}/stock/receipts`;
    for (const quantity of [0, -5, 1.5]) {
      await http().post(url).set(s.auth).send({ lines: [{ variantId: s.oneLitre.id, quantity }] }).expect(400);
    }
    const twice = [{ variantId: s.oneLitre.id, quantity: 1 }, { variantId: s.oneLitre.id, quantity: 1 }];
    await http().post(url).set(s.auth).send({ lines: twice }).expect(400);
  });

  it("a stock count sets on-hand and records the difference", async () => {
    const s = await setup();
    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    await http()
      .post(`${s.base}/locations/${s.posA.id}/stock/adjustments`)
      .set(s.auth)
      .send({ reason: "DAMAGED", note: "2 cans leaking", lines: [{ variantId: s.oneLitre.id, countedQuantity: 8 }] })
      .expect(204);

    expect(await level(s.posA.id, s.oneLitre.id)).toEqual({ onHand: 8, reserved: 0 });
    const [latest] = (await http().get(`${s.base}/stock-movements?type=ADJUSTMENT`).set(s.auth).expect(200)).body.data;
    expect(latest).toMatchObject({ onHandDelta: -2, onHandAfter: 8, reason: "DAMAGED: 2 cans leaking" });
  });

  it("a count cannot drop below what open orders have reserved", async () => {
    const s = await setup();
    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    await withLedger(s.businessId, (ledger) => ledger.reserve(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 6 }]));

    const res = await http()
      .post(`${s.base}/locations/${s.posA.id}/stock/adjustments`)
      .set(s.auth)
      .send({ reason: "STOCK_COUNT", lines: [{ variantId: s.oneLitre.id, countedQuantity: 5 }] })
      .expect(422);
    expect(res.body.error).toMatchObject({ code: "BELOW_RESERVED", details: { reserved: 6 } });
  });
});

describe("transfers", () => {
  it("warehouse → point of sale: leaves on dispatch, arrives on receipt", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 100 }]);

    const transfer = (
      await http()
        .post(`${s.base}/transfers`)
        .set(s.auth)
        .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: [{ variantId: s.oneLitre.id, quantity: 30 }] })
        .expect(201)
    ).body.data;
    expect(transfer).toMatchObject({ status: "IN_TRANSIT", from: { code: "WH-TUNIS" }, to: { code: "POS-A" } });
    expect(await level(s.warehouse.id, s.oneLitre.id)).toEqual({ onHand: 70, reserved: 0 });
    expect(await level(s.posA.id, s.oneLitre.id)).toEqual({ onHand: 0, reserved: 0 });

    await http().post(`${s.base}/transfers/${transfer.id}/receive`).set(s.auth).expect(200);
    expect(await level(s.posA.id, s.oneLitre.id)).toEqual({ onHand: 30, reserved: 0 });

    const again = await http().post(`${s.base}/transfers/${transfer.id}/receive`).set(s.auth).expect(409);
    expect(again.body.error.code).toBe("TRANSFER_CLOSED");
    await http().post(`${s.base}/transfers/${transfer.id}/cancel`).set(s.auth).expect(409);
    expect(await level(s.posA.id, s.oneLitre.id)).toEqual({ onHand: 30, reserved: 0 });
  });

  it("cancelling returns the stock to the source", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    const transfer = (
      await http()
        .post(`${s.base}/transfers`)
        .set(s.auth)
        .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: [{ variantId: s.oneLitre.id, quantity: 4 }] })
        .expect(201)
    ).body.data;

    await http().post(`${s.base}/transfers/${transfer.id}/cancel`).set(s.auth).expect(200);
    expect(await level(s.warehouse.id, s.oneLitre.id)).toEqual({ onHand: 10, reserved: 0 });
  });

  it("refuses when stock is short, explains why, and changes nothing", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [
      { variantId: s.oneLitre.id, quantity: 50 },
      { variantId: s.fiveLitre.id, quantity: 2 },
    ]);

    const res = await http()
      .post(`${s.base}/transfers`)
      .set(s.auth)
      .send({
        fromLocationId: s.warehouse.id,
        toLocationId: s.posA.id,
        lines: [
          { variantId: s.oneLitre.id, quantity: 10 },
          { variantId: s.fiveLitre.id, quantity: 5 },
        ],
      })
      .expect(422);
    expect(res.body.error).toMatchObject({
      code: "INSUFFICIENT_STOCK",
      details: { variantId: s.fiveLitre.id, requested: 5, available: 2 },
    });

    expect(await level(s.warehouse.id, s.oneLitre.id)).toEqual({ onHand: 50, reserved: 0 });
    expect(await db.stockTransfer.count()).toBe(0);
  });

  it("reserved stock cannot be transferred away", async () => {
    const s = await setup();
    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    await withLedger(s.businessId, (ledger) => ledger.reserve(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 8 }]));

    await http()
      .post(`${s.base}/transfers`)
      .set(s.auth)
      .send({ fromLocationId: s.posA.id, toLocationId: s.posB.id, lines: [{ variantId: s.oneLitre.id, quantity: 3 }] })
      .expect(422);
  });

  it("refuses an inactive destination and a transfer to itself", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    const lines = [{ variantId: s.oneLitre.id, quantity: 1 }];

    await http().post(`${s.base}/transfers`).set(s.auth).send({ fromLocationId: s.warehouse.id, toLocationId: s.warehouse.id, lines }).expect(400);
    await http().patch(`${s.base}/locations/${s.posA.id}`).set(s.auth).send({ status: "INACTIVE" }).expect(200);
    await http().post(`${s.base}/transfers`).set(s.auth).send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines }).expect(403);
  });
});

describe("concurrency", () => {
  it("25 simultaneous transfers of 1 unit from a stock of 10: exactly 10 succeed", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);

    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        http()
          .post(`${s.base}/transfers`)
          .set(s.auth)
          .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: [{ variantId: s.oneLitre.id, quantity: 1 }] }),
      ),
    );

    const statuses = results.map((res) => res.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(10);
    expect(statuses.filter((status) => status === 422)).toHaveLength(15);
    expect(await level(s.warehouse.id, s.oneLitre.id)).toEqual({ onHand: 0, reserved: 0 });
  });

  it("25 simultaneous reservations from a stock of 10: exactly 10 succeed", async () => {
    const s = await setup();
    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);

    const results = await Promise.allSettled(
      Array.from({ length: 25 }, () =>
        withLedger(s.businessId, (ledger) => ledger.reserve(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 1 }])),
      ),
    );

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(10);
    // Refusals must be the clean business answer, not the database constraint firing.
    const refusals = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    expect(refusals.map((reason) => reason.code)).toEqual(Array(15).fill("INSUFFICIENT_STOCK"));
    expect(await level(s.posA.id, s.oneLitre.id)).toEqual({ onHand: 10, reserved: 10 });
  });

  it("receiving and cancelling the same transfer at once: only one wins", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    const transfer = (
      await http()
        .post(`${s.base}/transfers`)
        .set(s.auth)
        .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: [{ variantId: s.oneLitre.id, quantity: 10 }] })
        .expect(201)
    ).body.data;

    const [received, cancelled] = await Promise.all([
      http().post(`${s.base}/transfers/${transfer.id}/receive`).set(s.auth),
      http().post(`${s.base}/transfers/${transfer.id}/cancel`).set(s.auth),
    ]);

    expect([received.status, cancelled.status].sort()).toEqual([200, 409]);
    const total = (await level(s.warehouse.id, s.oneLitre.id)).onHand + (await level(s.posA.id, s.oneLitre.id)).onHand;
    expect(total).toBe(10); // the 10 units exist exactly once
  });

  it("transfers listing the same variants in opposite order do not deadlock", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [
      { variantId: s.oneLitre.id, quantity: 100 },
      { variantId: s.fiveLitre.id, quantity: 100 },
    ]);
    const forward = [{ variantId: s.oneLitre.id, quantity: 1 }, { variantId: s.fiveLitre.id, quantity: 1 }];
    const backward = [...forward].reverse();

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        http()
          .post(`${s.base}/transfers`)
          .set(s.auth)
          .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: i % 2 ? forward : backward }),
      ),
    );
    expect(results.map((res) => res.status)).toEqual(Array(10).fill(201));
    expect(await level(s.warehouse.id, s.fiveLitre.id)).toEqual({ onHand: 90, reserved: 0 });
  });
});

describe("ledger integrity", () => {
  it("the sum of movements always equals the balance", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 40 }]);
    const t = (
      await http()
        .post(`${s.base}/transfers`)
        .set(s.auth)
        .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: [{ variantId: s.oneLitre.id, quantity: 15 }] })
        .expect(201)
    ).body.data;
    await http().post(`${s.base}/transfers/${t.id}/receive`).set(s.auth).expect(200);
    await withLedger(s.businessId, async (ledger) => {
      await ledger.reserve(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 5 }]);
      await ledger.consumeReserved(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 3 }]);
      await ledger.release(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 2 }]);
    });

    for (const locationId of [s.warehouse.id, s.posA.id]) {
      const sums = await db.stockMovement.aggregate({
        where: { locationId, variantId: s.oneLitre.id },
        _sum: { onHandDelta: true, reservedDelta: true },
      });
      const balance = await level(locationId, s.oneLitre.id);
      expect({ onHand: sums._sum.onHandDelta, reserved: sums._sum.reservedDelta }).toEqual(balance);
    }
    expect(await level(s.posA.id, s.oneLitre.id)).toEqual({ onHand: 12, reserved: 0 });
  });

  it("ledger rows cannot be edited or deleted", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 5 }]);
    const movement = await db.stockMovement.findFirstOrThrow();

    await expect(db.stockMovement.update({ where: { id: movement.id }, data: { onHandDelta: 500 } })).rejects.toThrow(/append-only/);
    await expect(db.stockMovement.delete({ where: { id: movement.id } })).rejects.toThrow(/append-only/);
  });

  it("the database refuses negative stock even if code were wrong", async () => {
    const s = await setup();
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 5 }]);
    await expect(
      db.stockLevel.update({
        where: { locationId_variantId: { locationId: s.warehouse.id, variantId: s.oneLitre.id } },
        data: { onHand: -1 },
      }),
    ).rejects.toThrow();
  });
});

describe("staff scoping", () => {
  it("staff see and work only at their assigned location", async () => {
    const s = await setup();
    const staff = await addStaff(s, [s.posA.id]);

    const locations = (await http().get(`${s.base}/locations`).set(staff.auth).expect(200)).body.data;
    expect(locations.map((l: { code: string }) => l.code)).toEqual(["POS-A"]);

    const lines = [{ variantId: s.oneLitre.id, quantity: 3 }];
    await http().post(`${s.base}/locations/${s.posA.id}/stock/receipts`).set(staff.auth).send({ lines }).expect(204);
    await http().post(`${s.base}/locations/${s.posB.id}/stock/receipts`).set(staff.auth).send({ lines }).expect(404);
    await http().get(`${s.base}/locations/${s.warehouse.id}/stock`).set(staff.auth).expect(404);
    await http().get(`${s.base}/stock-movements?locationId=${s.posB.id}`).set(staff.auth).expect(404);

    // Counting and dispatching are manager jobs.
    await http()
      .post(`${s.base}/locations/${s.posA.id}/stock/adjustments`)
      .set(staff.auth)
      .send({ reason: "STOCK_COUNT", lines: [{ variantId: s.oneLitre.id, countedQuantity: 0 }] })
      .expect(403);
  });

  it("staff receive transfers addressed to their location only", async () => {
    const s = await setup();
    const staffA = await addStaff(s, [s.posA.id]);
    const staffB = await addStaff(s, [s.posB.id]);
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 10 }]);
    const transfer = (
      await http()
        .post(`${s.base}/transfers`)
        .set(s.auth)
        .send({ fromLocationId: s.warehouse.id, toLocationId: s.posA.id, lines: [{ variantId: s.oneLitre.id, quantity: 5 }] })
        .expect(201)
    ).body.data;

    await http().get(`${s.base}/transfers/${transfer.id}`).set(staffB.auth).expect(404);
    expect((await http().get(`${s.base}/transfers`).set(staffB.auth).expect(200)).body.data).toEqual([]);
    await http().post(`${s.base}/transfers/${transfer.id}/receive`).set(staffB.auth).expect(404);
    await http().post(`${s.base}/transfers/${transfer.id}/cancel`).set(staffA.auth).expect(403);
    await http().post(`${s.base}/transfers/${transfer.id}/receive`).set(staffA.auth).expect(200);
  });

  it("variant stock overview is limited to the staff member's locations", async () => {
    const s = await setup();
    const staff = await addStaff(s, [s.posA.id]);
    await receive(s, s.warehouse.id, [{ variantId: s.oneLitre.id, quantity: 100 }]);
    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 7 }]);

    const asOwner = (await http().get(`${s.base}/inventory/variants/${s.oneLitre.id}`).set(s.auth).expect(200)).body.data;
    expect(asOwner.total).toEqual({ onHand: 107, reserved: 0, available: 107 });
    const asStaff = (await http().get(`${s.base}/inventory/variants/${s.oneLitre.id}`).set(staff.auth).expect(200)).body.data;
    expect(asStaff.total).toEqual({ onHand: 7, reserved: 0, available: 7 });
  });
});

describe("storefront availability", () => {
  async function inStock(shopSlug: string) {
    const res = await http().get(`/shops/${shopSlug}/products/engine-oil`).expect(200);
    return Object.fromEntries(res.body.data.variants.map((v: { sku: string; inStock: boolean }) => [v.sku, v.inStock]));
  }

  it("reflects available stock at active, online-selling locations, without exposing quantities", async () => {
    const s = await setup();
    expect(await inStock(s.shopSlug)).toEqual({ "OIL-1L": false, "OIL-5L": false });

    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 2 }]);
    expect(await inStock(s.shopSlug)).toEqual({ "OIL-1L": true, "OIL-5L": false });

    const res = await http().get(`/shops/${s.shopSlug}/products/engine-oil`).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/onHand|reserved|available/);

    await withLedger(s.businessId, (ledger) => ledger.reserve(s.posA.id, [{ variantId: s.oneLitre.id, quantity: 2 }]));
    expect((await inStock(s.shopSlug))["OIL-1L"]).toBe(false);
  });

  it("ignores locations that are inactive or do not sell online", async () => {
    const s = await setup();
    await receive(s, s.posA.id, [{ variantId: s.oneLitre.id, quantity: 5 }]);

    await http().patch(`${s.base}/locations/${s.posA.id}`).set(s.auth).send({ sellsOnline: false }).expect(200);
    expect((await inStock(s.shopSlug))["OIL-1L"]).toBe(false);

    await http().patch(`${s.base}/locations/${s.posA.id}`).set(s.auth).send({ sellsOnline: true, status: "INACTIVE" }).expect(200);
    expect((await inStock(s.shopSlug))["OIL-1L"]).toBe(false);
  });
});
