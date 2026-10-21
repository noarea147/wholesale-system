import { afterAll, beforeEach, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, resetDatabase } from "./helpers.js";

const testApp = buildTestApp();
beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const HEADER =
  "product_slug,product_name,description,category_slug,product_status,vat_rate,sku,variant_name,options,price,compare_at_price,min_order_quantity,variant_status";

it("imports a full 5,000-row file in one transaction (beyond Prisma's 5 s default)", async () => {
  const { owner, businessId } = await ownerWithBusiness(testApp);
  const rows = Array.from({ length: 5000 }, (_, i) => `bulk-${Math.floor(i / 5)},Bulk ${Math.floor(i / 5)},,,ACTIVE,,BULK-${i},V${i},,${10 + (i % 90)}.250,,1,ACTIVE`);
  const started = Date.now();
  const res = await testApp
    .http()
    .post(`/businesses/${businessId}/catalog/import`)
    .set("Authorization", `Bearer ${owner.accessToken}`)
    .set("Content-Type", "text/csv")
    .send([HEADER, ...rows].join("\n"));
  const seconds = (Date.now() - started) / 1000;
  expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
  expect(res.body.data).toMatchObject({ products: { created: 1000 }, variants: { created: 5000 } });
  expect(await db.variant.count()).toBe(5000);
  console.log(`5,000-row import took ${seconds.toFixed(1)} s`);
}, 180_000);
