import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, registerVerifiedUser, resetDatabase } from "./helpers.js";
import { shopWithOrders } from "./shop-fixture.js";

/** The vehicle finder: the business's fitment spreadsheet drives a make → model → engine picker. */

const testApp = buildTestApp();
const { http } = testApp;
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const FITMENTS = [
  "make,model,engine,year_from,year_to,sku,note",
  "Peugeot,208,,2012,2019,OIL,4.2 L",
  "Peugeot,208,1.6 HDi,2012,2019,OIL,3.75 L for the diesel",
  "Peugeot,208,1.6 HDi,2012,,FLT,",
  "Renault,Clio IV,,2013,2019,FLT,Change every 15 000 km",
].join("\n");

async function shopWithFitments() {
  const s = await shopWithOrders(testApp);
  const upload = (csv: string, query = "", as = s.auth) =>
    http().post(`${s.base}/fitments/import${query}`).set(as).set("Content-Type", "text/csv").send(csv);
  await upload(FITMENTS).expect(200);
  const shop = (path: string) => http().get(`/shops/${s.shopSlug}${path}`);
  const listed = async (query: string) =>
    (await shop(`/products?${query}`).expect(200)).body.data.map((p: { name: string; variants: { fitmentNote?: string }[] }) => [p.name, p.variants[0]!.fitmentNote]);
  return { ...s, upload, shop, listed };
}

describe("vehicle finder", () => {
  it("narrows make → model → engine, then lists what fits, with the most specific note", async () => {
    const s = await shopWithFitments();
    expect((await s.shop("/vehicles").expect(200)).body.data).toEqual({ makes: ["Peugeot", "Renault"], models: [], engines: [] });
    expect((await s.shop("/vehicles?make=Peugeot&model=208").expect(200)).body.data).toEqual({ makes: ["Peugeot", "Renault"], models: ["208"], engines: ["1.6 HDi"] });

    // Any 208: the oil (all-engine note) only; the filter is listed for the diesel only.
    expect(await s.listed("make=Peugeot&model=208&engine=1.2 PureTech")).toEqual([["Oil", "4.2 L"]]);
    expect((await s.listed("make=Peugeot&model=208&engine=1.6 HDi")).sort()).toEqual([["Filter", ""], ["Oil", "3.75 L for the diesel"]]);
    // Years: the oil is listed up to 2019, the filter has no end year.
    expect(await s.listed("make=Peugeot&model=208&engine=1.6 HDi&year=2021")).toEqual([["Filter", ""]]);
    expect(await s.listed("make=Peugeot&model=208&year=2011")).toEqual([]);
    // Without a vehicle the list is unchanged and carries no notes.
    expect((await s.listed("")).sort()).toEqual([["Filter", undefined], ["Oil", undefined]]);

    await s.shop("/products?make=Peugeot").expect(400);
    await s.shop("/products?engine=1.6 HDi").expect(400);
    await s.shop("/vehicles?model=208").expect(400);
  });

  it("only offers vehicles that something on sale fits", async () => {
    const s = await shopWithFitments();
    const filter = await db.variant.findUniqueOrThrow({ where: { id: s.filter } });
    await http().patch(`${s.base}/products/${filter.productId}`).set(s.auth).send({ status: "ARCHIVED" }).expect(200);
    expect((await s.shop("/vehicles").expect(200)).body.data.makes).toEqual(["Peugeot"]); // Clio fitted only the filter
  });

  it("the spreadsheet is the source of truth: import replaces, export round-trips, errors import nothing", async () => {
    const s = await shopWithFitments();
    const exported = (await http().get(`${s.base}/fitments/export.csv`).set(s.auth).expect(200)).text;
    expect(exported.replace(/^﻿/, "").trim().split("\n")).toEqual([
      "make,model,engine,year_from,year_to,sku,note",
      "Peugeot,208,,2012,2019,OIL,4.2 L",
      "Peugeot,208,1.6 HDi,2012,,FLT,",
      "Peugeot,208,1.6 HDi,2012,2019,OIL,3.75 L for the diesel",
      "Renault,Clio IV,,2013,2019,FLT,Change every 15 000 km",
    ]);

    const dry = (await s.upload("make,model,engine,year_from,year_to,sku,note\nDacia,Logan,,,,oil,", "?dryRun=true").expect(200)).body.data;
    expect(dry).toEqual({ dryRun: true, rows: 1, vehicles: 1, replaced: 4 });
    expect(await db.fitment.count()).toBe(4);

    const bad = await s.upload("make,model,engine,year_from,year_to,sku,note\nDacia,Logan,,2020,2010,OIL,\n,Sandero,,,,NOPE,\nDacia,Logan,,2020,2010,OIL,").expect(422);
    expect(bad.body.error.code).toBe("IMPORT_INVALID");
    expect(bad.body.error.details.errors.map((e: { row: number; column: string }) => `${e.row}:${e.column}`)).toEqual(["2:year_to", "3:make", "4:year_to", "4:sku"]);
    const unknown = await s.upload("make,model,engine,year_from,year_to,sku,note\nDacia,Logan,,,,NOPE,").expect(422);
    expect(unknown.body.error.details.errors).toEqual([expect.objectContaining({ row: 2, column: "sku", message: expect.stringContaining("NOPE") })]);
    expect(await db.fitment.count()).toBe(4);

    await s.upload("make,model,engine,year_from,year_to,sku,note\nDacia,Logan,,,,oil,=cmd()").expect(200);
    expect((await s.shop("/vehicles").expect(200)).body.data.makes).toEqual(["Dacia"]);
    expect((await http().get(`${s.base}/fitments/export.csv`).set(s.auth).expect(200)).text).toContain("'=cmd()"); // never a live formula
    expect((await db.auditEvent.findFirstOrThrow({ where: { action: "fitments.imported" }, orderBy: { createdAt: "desc" } })).data).toMatchObject({ rows: 1, replaced: 4 });
  });

  it("only managers import; staff may export", async () => {
    const s = await shopWithFitments();
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
    await s.upload(FITMENTS, "", bearer(staff.accessToken)).expect(403);
    await http().get(`${s.base}/fitments/export.csv`).set(bearer(staff.accessToken)).expect(200);
    const outsider = await registerVerifiedUser(testApp);
    await http().get(`${s.base}/fitments/export.csv`).set(bearer(outsider.accessToken)).expect(404);
  });
});
