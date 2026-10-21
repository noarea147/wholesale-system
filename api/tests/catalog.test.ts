import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, buildTestApp, db, ownerWithBusiness, registerVerifiedUser, resetDatabase, uploadImage } from "./helpers.js";

const testApp = buildTestApp();
const { http } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const oil = {
  name: "Premium Engine Oil 5W-30",
  description: "Fully synthetic",
  variants: [
    { sku: "oil-5w30-1l", name: "1 L", options: { volume: "1 L" }, price: 45_000 },
    { sku: "OIL-5W30-5L", name: "5 L", options: { volume: "5 L" }, price: 190_000, compareAtPrice: 210_000 },
  ],
};

async function setup() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const base = `/businesses/${businessId}`;
  const auth = bearer(owner.accessToken);
  return { owner, businessId, shopSlug, base, auth };
}

describe("categories", () => {
  it("creates a two-level tree and refuses deeper nesting", async () => {
    const { base, auth } = await setup();
    const root = (await http().post(`${base}/categories`).set(auth).send({ name: "Lubricants" }).expect(201)).body.data;
    const child = (
      await http().post(`${base}/categories`).set(auth).send({ name: "Engine oil", parentId: root.id }).expect(201)
    ).body.data;
    expect(child).toMatchObject({ slug: "engine-oil", parentId: root.id });

    const res = await http().post(`${base}/categories`).set(auth).send({ name: "Too deep", parentId: child.id }).expect(422);
    expect(res.body.error.code).toBe("INVALID_PARENT");
  });

  it("refuses to delete a category that still has products", async () => {
    const { base, auth } = await setup();
    const category = (await http().post(`${base}/categories`).set(auth).send({ name: "Oils" }).expect(201)).body.data;
    await http().post(`${base}/products`).set(auth).send({ ...oil, categoryId: category.id }).expect(201);

    const res = await http().delete(`${base}/categories/${category.id}`).set(auth).expect(409);
    expect(res.body.error.code).toBe("CATEGORY_NOT_EMPTY");
  });

  it("cannot use another business's category", async () => {
    const a = await setup();
    const b = await setup();
    const foreign = (await http().post(`${b.base}/categories`).set(b.auth).send({ name: "Theirs" }).expect(201)).body.data;

    await http().post(`${a.base}/products`).set(a.auth).send({ ...oil, categoryId: foreign.id }).expect(404);
  });
});

describe("products", () => {
  it("creates a draft with variants, normalised SKUs and money objects", async () => {
    const { base, auth } = await setup();
    const res = await http().post(`${base}/products`).set(auth).send(oil).expect(201);

    expect(res.body.data).toMatchObject({ status: "DRAFT", slug: "premium-engine-oil-5w-30" });
    expect(res.body.data.variants.map((v: { sku: string }) => v.sku)).toEqual(["OIL-5W30-1L", "OIL-5W30-5L"]);
    expect(res.body.data.variants[1]).toMatchObject({
      price: { amount: 190_000, currency: "TND" },
      compareAtPrice: { amount: 210_000, currency: "TND" },
    });
  });

  it("rejects float prices and compare-at prices below the price", async () => {
    const { base, auth } = await setup();
    const float = { ...oil, variants: [{ sku: "A", name: "A", price: 45.5 }] };
    await http().post(`${base}/products`).set(auth).send(float).expect(400);

    const badCompare = { ...oil, variants: [{ sku: "A", name: "A", price: 100, compareAtPrice: 90 }] };
    await http().post(`${base}/products`).set(auth).send(badCompare).expect(400);
  });

  it("keeps SKUs unique per business, but not across businesses", async () => {
    const a = await setup();
    const b = await setup();
    await http().post(`${a.base}/products`).set(a.auth).send(oil).expect(201);

    const dup = await http().post(`${a.base}/products`).set(a.auth).send({ ...oil, name: "Other" }).expect(409);
    expect(dup.body.error.code).toBe("SKU_TAKEN");
    await http().post(`${b.base}/products`).set(b.auth).send(oil).expect(201);
  });

  it("cannot publish without an active variant", async () => {
    const { base, auth } = await setup();
    const product = (await http().post(`${base}/products`).set(auth).send({ name: "Empty" }).expect(201)).body.data;
    const res = await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(422);
    expect(res.body.error.code).toBe("NO_ACTIVE_VARIANT");
  });

  it("cannot archive the last active variant of a published product", async () => {
    const { base, auth } = await setup();
    const product = (
      await http().post(`${base}/products`).set(auth).send({ ...oil, variants: [oil.variants[0]] }).expect(201)
    ).body.data;
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);

    const res = await http()
      .patch(`${base}/products/${product.id}/variants/${product.variants[0].id}`)
      .set(auth)
      .send({ status: "ARCHIVED" })
      .expect(422);
    expect(res.body.error.code).toBe("LAST_ACTIVE_VARIANT");
  });

  it("publishing and archiving the last variant at the same time cannot both win", async () => {
    const { base, auth } = await setup();
    const product = (
      await http().post(`${base}/products`).set(auth).send({ ...oil, variants: [oil.variants[0]] }).expect(201)
    ).body.data;

    await Promise.all([
      http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }),
      http().patch(`${base}/products/${product.id}/variants/${product.variants[0].id}`).set(auth).send({ status: "ARCHIVED" }),
    ]);

    const after = await db.product.findUniqueOrThrow({ where: { id: product.id }, include: { variants: true } });
    const activeVariants = after.variants.filter((variant) => variant.status === "ACTIVE").length;
    expect(after.status === "ACTIVE" && activeVariants === 0).toBe(false);
  });

  it("only deletes drafts", async () => {
    const { base, auth } = await setup();
    const product = (await http().post(`${base}/products`).set(auth).send(oil).expect(201)).body.data;
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);

    const res = await http().delete(`${base}/products/${product.id}`).set(auth).expect(422);
    expect(res.body.error.code).toBe("PRODUCT_NOT_DRAFT");
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "DRAFT" }).expect(200);
    await http().delete(`${base}/products/${product.id}`).set(auth).expect(204);
  });

  it("images are finished uploads of this business — never raw links", async () => {
    const { base, auth, businessId } = await setup();
    const other = await setup();
    const product = (await http().post(`${base}/products`).set(auth).send(oil).expect(201)).body.data;
    const url = `${base}/products/${product.id}/images`;

    await http().put(url).set(auth).send({ images: [{ url: "https://cdn.example.com/a.jpg" }] }).expect(400);
    const foreign = await uploadImage(testApp, other.auth, other.businessId);
    const res = await http().put(url).set(auth).send({ images: [{ uploadId: foreign }] }).expect(422);
    expect(res.body.error.code).toBe("UPLOAD_NOT_READY");

    const front = await uploadImage(testApp, auth, businessId);
    const back = await uploadImage(testApp, auth, businessId);
    const ok = await http()
      .put(url)
      .set(auth)
      .send({ images: [{ uploadId: front, alt: "Front" }, { uploadId: back }] })
      .expect(200);
    expect(ok.body.data.images.map((image: { alt: string }) => image.alt)).toEqual(["Front", ""]);
    expect(ok.body.data.images[0].url).toMatch(/^https:\/\/res\.cloudinary\.com\/.+\/f_auto,q_auto\//);
  });

  it("paginates and searches by name or SKU", async () => {
    const { base, auth } = await setup();
    for (let i = 0; i < 3; i++) {
      await http()
        .post(`${base}/products`)
        .set(auth)
        .send({ name: `Filter ${i}`, variants: [{ sku: `FLT-${i}`, name: "Unit", price: 1000 }] })
        .expect(201);
    }
    const first = await http().get(`${base}/products?limit=2`).set(auth).expect(200);
    expect(first.body.data).toHaveLength(2);
    const second = await http().get(`${base}/products?limit=2&cursor=${first.body.meta.nextCursor}`).set(auth).expect(200);
    expect(second.body.data).toHaveLength(1);
    expect(second.body.meta.nextCursor).toBeNull();

    const bySku = await http().get(`${base}/products?q=flt-1`).set(auth).expect(200);
    expect(bySku.body.data.map((p: { name: string }) => p.name)).toEqual(["Filter 1"]);
  });

  it("staff can read but not change the catalog", async () => {
    const { base, auth, businessId } = await setup();
    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, auth, businessId, staff, "STAFF");

    await http().get(`${base}/products`).set(bearer(staff.accessToken)).expect(200);
    await http().post(`${base}/products`).set(bearer(staff.accessToken)).send(oil).expect(403);
  });

  it("hides one business's products from another business's members", async () => {
    const a = await setup();
    const b = await setup();
    const product = (await http().post(`${a.base}/products`).set(a.auth).send(oil).expect(201)).body.data;

    await http().get(`${a.base}/products/${product.id}`).set(b.auth).expect(404);
    await http().get(`${b.base}/products/${product.id}`).set(b.auth).expect(404);
  });
});

describe("database guarantees", () => {
  it("rejects a negative price even if application checks were bypassed", async () => {
    const { base, auth } = await setup();
    const product = (await http().post(`${base}/products`).set(auth).send(oil).expect(201)).body.data;
    await expect(db.variant.update({ where: { id: product.variants[0].id }, data: { price: -1 } })).rejects.toThrow();
  });

  it("rejects linking a product to another business's category at the database level", async () => {
    const a = await setup();
    const b = await setup();
    const foreign = (await http().post(`${b.base}/categories`).set(b.auth).send({ name: "Theirs" }).expect(201)).body.data;
    const product = (await http().post(`${a.base}/products`).set(a.auth).send(oil).expect(201)).body.data;

    await expect(db.product.update({ where: { id: product.id }, data: { categoryId: foreign.id } })).rejects.toThrow();
  });
});
