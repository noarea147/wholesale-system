import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { formatDecimal, parseDecimal } from "../src/lib/money.js";
import { addMember, buildTestApp, db, ownerWithBusiness, registerVerifiedUser, resetDatabase } from "./helpers.js";

const testApp = buildTestApp();
const { http } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const HEADER =
  "product_slug,product_name,description,category_slug,product_status,vat_rate,sku,variant_name,options,price,compare_at_price,min_order_quantity,variant_status";

async function setup() {
  const { owner, businessId } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;
  await http().post(`${base}/categories`).set(auth).send({ name: "Engine oil", slug: "engine-oil" }).expect(201);
  const importCsv = (csv: string, dryRun = false) =>
    http().post(`${base}/catalog/import${dryRun ? "?dryRun=true" : ""}`).set(auth).set("Content-Type", "text/csv").send(csv);
  const exportCsv = async () => (await http().get(`${base}/catalog/export.csv`).set(auth).expect(200)).text;
  return { owner, auth, base, businessId, importCsv, exportCsv };
}

const oilCsv = [
  HEADER,
  'oil-5w30,Engine Oil 5W-30,"Fully synthetic, long life",engine-oil,ACTIVE,,OIL-5W30-1L,1 L,volume=1 L,45.000,,1,ACTIVE',
  'oil-5w30,Engine Oil 5W-30,"Fully synthetic, long life",engine-oil,ACTIVE,,OIL-5W30-5L,5 L,volume=5 L,190.5,210,6,ACTIVE',
  "manual-fr,Maintenance manual,,,DRAFT,7,BOOK-FR,Book,,21.4,,1,",
].join("\n");

describe("decimal money for spreadsheets", () => {
  it("parses exactly, never through floating point", () => {
    expect(parseDecimal("190.5", "TND")).toBe(190_500);
    expect(parseDecimal("0.1", "TND")).toBe(100);
    expect(parseDecimal("19,99", "EUR")).toBe(1999);
    for (const bad of ["1.0001", "-1", "1,000.00", "abc", ""]) expect(parseDecimal(bad, "TND")).toBeNull();
    expect(formatDecimal(190_500, "TND")).toBe("190.500");
  });
});

describe("catalog import", () => {
  it("creates products and variants from one row per variant", async () => {
    const s = await setup();
    const res = await s.importCsv(oilCsv).expect(200);
    expect(res.body.data).toEqual({ dryRun: false, products: { created: 2, updated: 0 }, variants: { created: 3, updated: 0 } });

    const oil = await db.product.findFirstOrThrow({ where: { slug: "oil-5w30" }, include: { variants: { orderBy: { position: "asc" } }, category: true } });
    expect(oil).toMatchObject({ name: "Engine Oil 5W-30", description: "Fully synthetic, long life", status: "ACTIVE", vatRateBps: null });
    expect(oil.category?.slug).toBe("engine-oil");
    expect(oil.variants.map((v) => [v.sku, v.price, v.compareAtPrice, v.minOrderQuantity, v.options])).toEqual([
      ["OIL-5W30-1L", 45_000, null, 1, { volume: "1 L" }],
      ["OIL-5W30-5L", 190_500, 210_000, 6, { volume: "5 L" }],
    ]);
    expect(await db.product.findFirstOrThrow({ where: { slug: "manual-fr" } })).toMatchObject({ status: "DRAFT", vatRateBps: 700 });
    expect(await db.auditEvent.findFirst({ where: { action: "catalog.imported" } })).not.toBeNull();
  });

  it("a dry run reports the plan and writes nothing", async () => {
    const s = await setup();
    const res = await s.importCsv(oilCsv, true).expect(200);
    expect(res.body.data).toMatchObject({ dryRun: true, products: { created: 2 }, variants: { created: 3 } });
    expect(await db.product.count()).toBe(0);
  });

  it("re-importing updates in place — no duplicates", async () => {
    const s = await setup();
    await s.importCsv(oilCsv).expect(200);
    const res = await s.importCsv(oilCsv.replace("45.000", "47.500")).expect(200);
    expect(res.body.data).toMatchObject({ products: { created: 0, updated: 2 }, variants: { created: 0, updated: 3 } });
    expect(await db.variant.count()).toBe(3);
    expect((await db.variant.findFirstOrThrow({ where: { sku: "OIL-5W30-1L" } })).price).toBe(47_500);
  });

  it("reports every problem with its row and column, and imports nothing", async () => {
    const s = await setup();
    const csv = [
      HEADER,
      "Bad Slug,Name,,,,,SKU-1,1 L,,45,,1,", // row 2
      "ok-one,Name,,,,,SKU-1,1 L,,45.0001,,1,", // row 3: duplicate SKU, too many decimals
      "ok-one,Other name,,,,,SKU-2,5 L,volume,40,30,0,GONE", // row 4: conflicts + bad cells
    ].join("\n");
    const res = await s.importCsv(csv).expect(422);
    expect(res.body.error.code).toBe("IMPORT_INVALID");
    const problems = res.body.error.details.errors.map((e: { row: number; column: string }) => `${e.row}:${e.column}`);
    expect(problems).toEqual(
      expect.arrayContaining(["2:product_slug", "3:sku", "3:price", "4:product_name", "4:options", "4:compare_at_price", "4:min_order_quantity", "4:variant_status"]),
    );
    expect(await db.product.count()).toBe(0);
  });

  it("refuses unknown categories and SKUs that belong to another product", async () => {
    const s = await setup();
    await s.importCsv(oilCsv).expect(200);
    const csv = [HEADER, "other-oil,Other,,no-such-category,,,OIL-5W30-1L,1 L,,45,,1,"].join("\n");
    const res = await s.importCsv(csv).expect(422);
    expect(res.body.error.details.errors).toEqual([
      { row: 2, column: "category_slug", message: 'No category "no-such-category"; create it first' },
      { row: 2, column: "sku", message: 'OIL-5W30-1L already belongs to product "oil-5w30"' },
    ]);
  });

  it("is all-or-nothing: one invalid product rolls back the whole file", async () => {
    const s = await setup();
    const csv = [
      HEADER,
      "good-one,Good,,,ACTIVE,,GOOD-1,1 L,,10,,1,ACTIVE",
      "bad-one,Bad,,,ACTIVE,,BAD-1,1 L,,10,,1,ARCHIVED", // ACTIVE with no active variant
    ].join("\n");
    const res = await s.importCsv(csv).expect(422);
    expect(res.body.error.details.errors[0]).toMatchObject({ row: 3, column: "product_status" });
    expect(await db.product.count()).toBe(0);
  });

  it("only managers import; staff may export", async () => {
    const s = await setup();
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
    await http().post(`${s.base}/catalog/import`).set(bearer(staff.accessToken)).set("Content-Type", "text/csv").send(oilCsv).expect(403);
    await http().get(`${s.base}/catalog/export.csv`).set(bearer(staff.accessToken)).expect(200);
  });

  it("rejects non-CSV bodies and oversized files", async () => {
    const s = await setup();
    await http().post(`${s.base}/catalog/import`).set(s.auth).send({ csv: oilCsv }).expect(400);
    await s.importCsv("x".repeat(3 * 1024 * 1024)).expect(413);
  });
});

describe("catalog export", () => {
  it("round-trips: export → import → export gives the same file", async () => {
    const s = await setup();
    await s.importCsv(oilCsv).expect(200);
    const first = await s.exportCsv();
    expect(first.startsWith("﻿")).toBe(true);
    expect(first).toContain("OIL-5W30-5L,5 L,volume=5 L,190.500,210.000,6,ACTIVE");

    const res = await s.importCsv(first).expect(200);
    expect(res.body.data).toMatchObject({ products: { created: 0, updated: 2 }, variants: { created: 0, updated: 3 } });
    expect(await s.exportCsv()).toBe(first);
  });

  it("neutralises spreadsheet formulas, and the original text survives a round-trip", async () => {
    const s = await setup();
    const evil = '=HYPERLINK("https://evil.example","Click")';
    await s.importCsv([HEADER, `formula,"${evil.replaceAll('"', '""')}",,,,,F-1,Unit,,1,,1,`].join("\n")).expect(200);

    const exported = await s.exportCsv();
    expect(exported).toContain(`"'=HYPERLINK(`);
    await s.importCsv(exported).expect(200);
    expect((await db.product.findFirstOrThrow({ where: { slug: "formula" } })).name).toBe(evil);
  });
});
