import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, registerUser, registerVerifiedUser, resetDatabase, addMember } from "./helpers.js";

const testApp = buildTestApp();
const { http } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * One shop, one published product (1 L at 45.000, 5 L at 190.000), a "Garages" price list
 * with tiers on the 1 L, a wholesale buyer on that list and a plain retail buyer.
 */
async function shopWithWholesale() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;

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
  const [oneLitre, fiveLitre] = product.variants;

  const priceList = (await http().post(`${base}/price-lists`).set(auth).send({ name: "Garages" }).expect(201)).body.data;
  await http()
    .put(`${base}/price-lists/${priceList.id}/variants/${oneLitre.id}`)
    .set(auth)
    .send({ tiers: [{ minQuantity: 50, unitPrice: 36_500 }, { minQuantity: 1, unitPrice: 40_000 }] })
    .expect(200);

  const wholesaleBuyer = await registerUser(http);
  const retailBuyer = await registerUser(http);
  const customer = (
    await http().post(`${base}/customers`).set(auth).send({ email: wholesaleBuyer.email, priceListId: priceList.id }).expect(201)
  ).body.data;

  return { owner, auth, base, shopSlug, product, oneLitre, fiveLitre, priceList, wholesaleBuyer, retailBuyer, customer };
}

async function productAs(shopSlug: string, token?: string) {
  const req = http().get(`/shops/${shopSlug}/products/engine-oil`);
  if (token) req.set(bearer(token));
  const res = await req.expect(200);
  return res.body as { data: { variants: { sku: string; price: { amount: number }; tiers: unknown[] }[] }; meta: { pricing: string } };
}

describe("same product, retail and wholesale prices", () => {
  it("anonymous visitors and retail customers see retail prices only", async () => {
    const shop = await shopWithWholesale();

    for (const token of [undefined, shop.retailBuyer.accessToken]) {
      const { data, meta } = await productAs(shop.shopSlug, token);
      expect(meta.pricing).toBe("RETAIL");
      expect(data.variants.map((v) => [v.sku, v.price.amount, v.tiers])).toEqual([
        ["OIL-1L", 45_000, []],
        ["OIL-5L", 190_000, []],
      ]);
    }
  });

  it("a wholesale customer sees their tiers on the same product", async () => {
    const shop = await shopWithWholesale();
    const { data, meta } = await productAs(shop.shopSlug, shop.wholesaleBuyer.accessToken);

    expect(meta.pricing).toBe("WHOLESALE");
    const [oneLitre, fiveLitre] = data.variants;
    expect(oneLitre!.price.amount).toBe(45_000); // retail is still shown for reference
    expect(oneLitre!.tiers).toEqual([
      { minQuantity: 1, unitPrice: { amount: 40_000, currency: "TND" } },
      { minQuantity: 50, unitPrice: { amount: 36_500, currency: "TND" } },
    ]);
    expect(fiveLitre!.tiers).toEqual([]); // no negotiated price → retail
  });

  it("listing pages carry the same personalised prices", async () => {
    const shop = await shopWithWholesale();
    const res = await http()
      .get(`/shops/${shop.shopSlug}/products`)
      .set(bearer(shop.wholesaleBuyer.accessToken))
      .expect(200);
    expect(res.body.meta.pricing).toBe("WHOLESALE");
    expect(res.body.data[0].variants[0].tiers).toHaveLength(2);
    expect(res.headers["cache-control"]).toBe("private, no-store");
  });

  it("blocking the customer or archiving the price list falls back to retail", async () => {
    const shop = await shopWithWholesale();
    const token = shop.wholesaleBuyer.accessToken;

    await http().patch(`${shop.base}/customers/${shop.customer.id}`).set(shop.auth).send({ status: "BLOCKED" }).expect(200);
    expect((await productAs(shop.shopSlug, token)).meta.pricing).toBe("RETAIL");

    await http().patch(`${shop.base}/customers/${shop.customer.id}`).set(shop.auth).send({ status: "ACTIVE" }).expect(200);
    expect((await productAs(shop.shopSlug, token)).meta.pricing).toBe("WHOLESALE");

    await http().patch(`${shop.base}/price-lists/${shop.priceList.id}`).set(shop.auth).send({ status: "ARCHIVED" }).expect(200);
    expect((await productAs(shop.shopSlug, token)).meta.pricing).toBe("RETAIL");
  });

  it("a wholesale customer of one shop pays retail in another shop", async () => {
    const shop = await shopWithWholesale();
    const other = await ownerWithBusiness(testApp);
    const auth = bearer(other.owner.accessToken);
    const base = `/businesses/${other.businessId}`;
    const product = (
      await http()
        .post(`${base}/products`)
        .set(auth)
        .send({ name: "Engine Oil", variants: [{ sku: "OIL-1L", name: "1 L", price: 50_000 }] })
        .expect(201)
    ).body.data;
    await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);

    const { meta } = await productAs(other.shopSlug, shop.wholesaleBuyer.accessToken);
    expect(meta.pricing).toBe("RETAIL");
  });

  it("an invalid token is rejected instead of silently showing retail", async () => {
    const shop = await shopWithWholesale();
    await http().get(`/shops/${shop.shopSlug}/products/engine-oil`).set(bearer("garbage")).expect(401);
  });
});

describe("price list management", () => {
  it("shows tiers grouped per variant with the retail price for comparison", async () => {
    const shop = await shopWithWholesale();
    const res = await http().get(`${shop.base}/price-lists/${shop.priceList.id}`).set(shop.auth).expect(200);
    expect(res.body.data.entries).toEqual([
      {
        variantId: shop.oneLitre.id,
        sku: "OIL-1L",
        variantName: "1 L",
        retailPrice: { amount: 45_000, currency: "TND" },
        tiers: [
          { minQuantity: 1, unitPrice: { amount: 40_000, currency: "TND" } },
          { minQuantity: 50, unitPrice: { amount: 36_500, currency: "TND" } },
        ],
      },
    ]);
  });

  it("an empty tier list removes the variant from the price list", async () => {
    const shop = await shopWithWholesale();
    await http()
      .put(`${shop.base}/price-lists/${shop.priceList.id}/variants/${shop.oneLitre.id}`)
      .set(shop.auth)
      .send({ tiers: [] })
      .expect(200);
    expect((await productAs(shop.shopSlug, shop.wholesaleBuyer.accessToken)).data.variants[0]!.tiers).toEqual([]);
  });

  it("rejects duplicate quantity breaks and float prices", async () => {
    const shop = await shopWithWholesale();
    const url = `${shop.base}/price-lists/${shop.priceList.id}/variants/${shop.oneLitre.id}`;
    await http().put(url).set(shop.auth).send({ tiers: [{ minQuantity: 5, unitPrice: 1 }, { minQuantity: 5, unitPrice: 2 }] }).expect(400);
    await http().put(url).set(shop.auth).send({ tiers: [{ minQuantity: 5, unitPrice: 10.5 }] }).expect(400);
  });

  it("cannot price another business's variant", async () => {
    const shop = await shopWithWholesale();
    const other = await ownerWithBusiness(testApp);
    const otherAuth = bearer(other.owner.accessToken);
    const otherList = (
      await http().post(`/businesses/${other.businessId}/price-lists`).set(otherAuth).send({ name: "Mine" }).expect(201)
    ).body.data;

    await http()
      .put(`/businesses/${other.businessId}/price-lists/${otherList.id}/variants/${shop.oneLitre.id}`)
      .set(otherAuth)
      .send({ tiers: [{ minQuantity: 1, unitPrice: 1 }] })
      .expect(404);
  });

  it("price lists are hidden from staff", async () => {
    const shop = await shopWithWholesale();
    const staff = await registerVerifiedUser(testApp);
    const businessId = shop.base.split("/")[2]!;
    await addMember(testApp, shop.auth, businessId, staff, "STAFF");

    await http().get(`${shop.base}/price-lists`).set(bearer(staff.accessToken)).expect(403);
  });

  it("archived price lists cannot be assigned", async () => {
    const shop = await shopWithWholesale();
    await http().patch(`${shop.base}/price-lists/${shop.priceList.id}`).set(shop.auth).send({ status: "ARCHIVED" }).expect(200);
    const res = await http()
      .post(`${shop.base}/customers`)
      .set(shop.auth)
      .send({ email: shop.retailBuyer.email, priceListId: shop.priceList.id })
      .expect(422);
    expect(res.body.error.code).toBe("PRICE_LIST_ARCHIVED");
  });
});

describe("customers", () => {
  it("lists customers with their wholesale status and no secrets", async () => {
    const shop = await shopWithWholesale();
    const res = await http().get(`${shop.base}/customers`).set(shop.auth).expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ isWholesale: true, priceList: { name: "Garages" } });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  it("refuses duplicates and unknown users", async () => {
    const shop = await shopWithWholesale();
    await http().post(`${shop.base}/customers`).set(shop.auth).send({ email: shop.wholesaleBuyer.email }).expect(409);
    await http().post(`${shop.base}/customers`).set(shop.auth).send({ email: "nobody@example.com" }).expect(404);
  });
});

describe("storefront visibility", () => {
  it("never shows drafts, archived products or archived variants", async () => {
    const shop = await shopWithWholesale();
    await http()
      .patch(`${shop.base}/products/${shop.product.id}/variants/${shop.fiveLitre.id}`)
      .set(shop.auth)
      .send({ status: "ARCHIVED" })
      .expect(200);
    expect((await productAs(shop.shopSlug)).data.variants.map((v) => v.sku)).toEqual(["OIL-1L"]);

    await http().patch(`${shop.base}/products/${shop.product.id}`).set(shop.auth).send({ status: "DRAFT" }).expect(200);
    await http().get(`/shops/${shop.shopSlug}/products/engine-oil`).expect(404);
    const list = await http().get(`/shops/${shop.shopSlug}/products`).expect(200);
    expect(list.body.data).toEqual([]);
  });

  it("a suspended business has no public shop", async () => {
    const shop = await shopWithWholesale();
    await db.business.update({ where: { slug: shop.shopSlug }, data: { status: "SUSPENDED" } });
    await http().get(`/shops/${shop.shopSlug}`).expect(404);
  });

  it("filters by a root category including its subcategories", async () => {
    const shop = await shopWithWholesale();
    const root = (await http().post(`${shop.base}/categories`).set(shop.auth).send({ name: "Lubricants" }).expect(201)).body.data;
    const child = (
      await http().post(`${shop.base}/categories`).set(shop.auth).send({ name: "Engine", parentId: root.id }).expect(201)
    ).body.data;
    await http().patch(`${shop.base}/products/${shop.product.id}`).set(shop.auth).send({ categoryId: child.id }).expect(200);

    const res = await http().get(`/shops/${shop.shopSlug}/products?category=lubricants`).expect(200);
    expect(res.body.data).toHaveLength(1);
    await http().get(`/shops/${shop.shopSlug}/products?category=nope`).expect(404);
  });
});
