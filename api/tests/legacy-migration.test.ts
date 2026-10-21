import bcrypt from "bcryptjs";
import { MongoClient, ObjectId } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bindRepositories } from "../src/container.js";
import { createTransactionRunner } from "../src/lib/transaction.js";
import {
  cloudinaryPublicId,
  coordinates,
  legacyPrice,
  locationCode,
  productDescription,
  productStatus,
  referralCode,
  splitAddress,
  variantSku,
} from "../src/modules/legacy/legacy-mapping.js";
import { LegacyMigrator } from "../src/modules/legacy/legacy-migrator.js";
import { MongoLegacySource } from "../src/modules/legacy/mongo-legacy-source.js";
import { MediaRegistry } from "../src/modules/media/storage/media-registry.js";
import { buildTestApp, db, FakeStorage, ownerWithBusiness, resetDatabase } from "./helpers.js";

describe("legacy mapping rules", () => {
  it("converts products, prices and SKUs", () => {
    expect(variantSku("oil-5w30", "5 L")).toBe("OIL-5W30-5-L");
    expect(legacyPrice(45.5, "TND")).toBe(45_500);
    expect(legacyPrice("45", "TND")).toBe(45_000);
    expect(legacyPrice(-1, "TND")).toBeNull();
    expect(legacyPrice(undefined, "TND")).toBeNull();
    expect(productStatus("PUBLISHED", true)).toBe("ACTIVE");
    expect(productStatus("PUBLISHED", false)).toBe("DRAFT");
    expect(productStatus("DELETED", true)).toBe("ARCHIVED");
    expect(productDescription({ _id: "x", subtitle: "5W-30", description: "Synthetic", specification: "API SN" })).toBe(
      "5W-30\n\nSynthetic\n\nSpecification:\nAPI SN",
    );
  });

  it("converts locations and checkout points", () => {
    expect(locationCode("Shop Sousse Centre")).toBe("SHOP-SOUSSE-CENTRE");
    expect(coordinates({ coordinates: [10.18, 36.8] })).toEqual({ latitude: 36.8, longitude: 10.18 });
    expect(coordinates({ coordinates: [0, 0] })).toBeNull();
    expect(coordinates({ coordinates: [200, 10] })).toBeNull();
    expect(splitAddress("12 Rue de Marseille, Tunis")).toEqual({ line: "12 Rue de Marseille, Tunis", city: "Tunis" });
    expect(referralCode("cp-0042")).toBe("CP0042");
    expect(referralCode("x")).toBeNull();
  });

  it("extracts Cloudinary public IDs, ignoring transformations and versions", () => {
    const cloud = "gazprom-images";
    expect(cloudinaryPublicId(`https://res.cloudinary.com/${cloud}/image/upload/v1712345678/gazprom/oil.jpg`, cloud)).toBe("gazprom/oil");
    expect(cloudinaryPublicId(`https://res.cloudinary.com/${cloud}/image/upload/w_400,c_fill/v1/products/oil.png`, cloud)).toBe("products/oil");
    expect(cloudinaryPublicId("https://res.cloudinary.com/other/image/upload/v1/oil.jpg", cloud)).toBeNull();
    expect(cloudinaryPublicId("caroil.png", cloud)).toBeNull();
  });
});

// ─────────────── Integration: real MongoDB → real PostgreSQL ───────────────

const MONGO_URL = "mongodb://localhost:27017";
const LEGACY_DB = `legacy_migration_test_${process.pid}`;
const OLD_PASSWORD = "MyOldPassword1";

let mongo: MongoClient | null = null;
try {
  const client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 1500 });
  await client.connect();
  mongo = client;
} catch {
  mongo = null; // no local MongoDB: the integration tests below are skipped
}

const cloudinary = new FakeStorage("CLOUDINARY");
const testApp = buildTestApp({ storages: [cloudinary], activeMedia: "CLOUDINARY" });

describe.skipIf(!mongo)("legacy migration (real MongoDB)", () => {
  const ids = {
    category: new ObjectId(),
    customer: new ObjectId(),
    operator: new ObjectId(),
    pos: new ObjectId(),
    defaultPos: new ObjectId(),
  };

  beforeAll(async () => {
    const legacy = mongo!.db(LEGACY_DB);
    await legacy.dropDatabase();
    const hash = await bcrypt.hash(OLD_PASSWORD, 10);
    await legacy.collection("categories").insertOne({ _id: ids.category, name: "Engine Oil", description: "Oils", icon: "oil.svg" });
    await legacy.collection("products").insertMany([
      {
        title: "Premium 5W-30",
        slug: "premium-5w-30",
        subtitle: "Synthetic",
        description: "Long life",
        specification: "API SN",
        volumes: [
          { volume: "1l", price: 45, status: "inStock" },
          { volume: "5l", price: 190.5, status: "outOfStock" },
          { volume: "", price: 1 },
        ],
        image: "https://res.cloudinary.com/gazprom-images/image/upload/v1712345678/gazprom/premium.jpg",
        status: "PUBLISHED",
        category: ids.category,
      },
      { title: "Old Product", slug: "old-product", volumes: [{ volume: "1l", price: 10 }], image: "caroil.png", status: "DELETED" },
    ]);
    await legacy.collection("users").insertMany([
      { _id: ids.customer, fullName: "Amira Ben Ali", email: "Amira@Example.com", password: hash, phone: "+216 20 123 456", role: "user", isVerified: true },
      { _id: ids.operator, fullName: "Sami Shop", email: "sami@example.com", password: hash, role: "business", isVerified: false },
      { fullName: "No Email", email: "not-an-email", password: hash },
    ]);
    await legacy.collection("pointofsales").insertMany([
      {
        _id: ids.pos,
        name: "Shop Sousse",
        address: "Avenue Habib Bourguiba, Sousse",
        publicPhone: "+216 73 000 000",
        user: ids.operator,
        location: { type: "Point", coordinates: [10.63, 35.82] },
        isVerified: true,
      },
      { _id: ids.defaultPos, name: "defaultPoinOfSale" },
      { name: "Nowhere", location: { type: "Point", coordinates: [0, 0] } },
    ]);
    await legacy.collection("checkoutpoints").insertOne({
      owner: ids.operator,
      partner: ids.customer,
      checkoutPointUniqueId: "cp-0042",
      linkedPointOfSale: ids.pos,
      points: 17,
    });
    await legacy.collection("orders").insertMany([{ fullName: "A" }, { fullName: "B" }]);
    await legacy.collection("admins").insertOne({ email: "admin@gazpromneft-oil.tn" });
  });

  afterAll(async () => {
    await mongo?.db(LEGACY_DB).dropDatabase();
    await mongo?.close();
    await db.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase();
    cloudinary.objects.clear();
    cloudinary.put("gazprom/premium", { bytes: 84_000, contentType: "image/jpeg", width: 800, height: 800 });
  });

  async function migrate(dryRun: boolean) {
    const source = await MongoLegacySource.connect(MONGO_URL, LEGACY_DB);
    try {
      const migrator = new LegacyMigrator(
        source,
        createTransactionRunner(db, bindRepositories, { timeoutMs: 120_000 }),
        new MediaRegistry([cloudinary], "CLOUDINARY"),
      );
      return await migrator.run({ businessSlug: business.shopSlug, dryRun, cloudinaryCloudName: "gazprom-images", country: "TN" });
    } finally {
      await source.close();
    }
  }

  let business: Awaited<ReturnType<typeof ownerWithBusiness>>;

  it("a dry run reports the full plan and writes nothing", async () => {
    business = await ownerWithBusiness(testApp);
    const report = await migrate(true);
    expect(report).toMatchObject({ dryRun: true, products: { created: 2 }, variants: { created: 3, skipped: 1 }, users: { created: 2 } });
    expect(await db.product.count()).toBe(0);
    expect(await db.user.count()).toBe(1); // only the owner created by the test
  });

  it("migrates catalogue, shops, customers with their old passwords, and checkout points", async () => {
    business = await ownerWithBusiness(testApp);
    const report = await migrate(false);

    expect(report).toMatchObject({
      categories: { created: 1 },
      products: { created: 2 },
      variants: { created: 3, skipped: 1 },
      images: { linked: 1, notOnCloudinary: 1 },
      locations: { created: 1, skipped: 2 },
      users: { created: 2, skipped: 1, mustResetPassword: 0 },
      referralCodes: { created: 1 },
      notMigrated: { orders: 2, admins: 1, checkoutPointPoints: [{ code: "CP0042", points: 17 }] },
      invites: [{ email: "sami@example.com", locationCode: "SHOP-SOUSSE" }],
    });

    const oil = await db.product.findFirstOrThrow({
      where: { slug: "premium-5w-30" },
      include: { variants: { orderBy: { position: "asc" } }, category: true, images: { include: { upload: true } } },
    });
    expect(oil).toMatchObject({ status: "ACTIVE", description: "Synthetic\n\nLong life\n\nSpecification:\nAPI SN" });
    expect(oil.category?.slug).toBe("engine-oil");
    expect(oil.variants.map((v) => [v.sku, v.price])).toEqual([
      ["PREMIUM-5W-30-1L", 45_000],
      ["PREMIUM-5W-30-5L", 190_500],
    ]);
    expect(oil.images[0]!.upload).toMatchObject({ key: "gazprom/premium", status: "READY", bytes: 84_000 });
    expect((await db.product.findFirstOrThrow({ where: { slug: "old-product" } })).status).toBe("ARCHIVED");

    const shop = await db.location.findFirstOrThrow({ where: { code: "SHOP-SOUSSE" } });
    expect(shop).toMatchObject({ type: "POINT_OF_SALE", city: "Sousse", latitude: 35.82, longitude: 10.63, status: "ACTIVE" });
    expect(await db.referralCode.findFirstOrThrow({ where: { code: "CP0042" } })).toMatchObject({ commissionBps: 0, locationId: shop.id });

    // Customers can sign in with their OLD password; the bcrypt hash is upgraded on the way.
    const login = await testApp.http().post("/auth/login").send({ email: "amira@example.com", password: OLD_PASSWORD }).expect(200);
    expect(login.body.data.user).toMatchObject({ fullName: "Amira Ben Ali", emailVerified: true });
    const upgraded = await db.user.findUniqueOrThrow({ where: { email: "amira@example.com" } });
    expect(upgraded.passwordHash.startsWith("$argon2id$")).toBe(true);
    await testApp.http().post("/auth/login").send({ email: "amira@example.com", password: OLD_PASSWORD }).expect(200);
    await testApp.http().post("/auth/login").send({ email: "amira@example.com", password: "wrong-password" }).expect(401);

    // Customers join the shop's customer list; the old shop operator does not become staff by himself.
    const customers = await db.businessCustomer.findMany({ include: { user: true } });
    expect(customers.map((c) => c.user.email)).toEqual(["amira@example.com"]);
    expect(await db.membership.count({ where: { user: { email: "sami@example.com" } } })).toBe(0);
  });

  it("re-running is safe: nothing is duplicated and existing accounts are not touched", async () => {
    business = await ownerWithBusiness(testApp);
    await migrate(false);
    await testApp.http().post("/auth/login").send({ email: "amira@example.com", password: OLD_PASSWORD }).expect(200); // upgrades hash
    const hashAfterLogin = (await db.user.findUniqueOrThrow({ where: { email: "amira@example.com" } })).passwordHash;

    const second = await migrate(false);
    expect(second).toMatchObject({ products: { created: 0, updated: 2 }, variants: { created: 0, updated: 3 }, users: { created: 0, alreadyExisted: 2 } });
    expect(await db.variant.count()).toBe(3);
    expect(await db.location.count()).toBe(1);
    expect(await db.referralCode.count()).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { email: "amira@example.com" } })).passwordHash).toBe(hashAfterLogin);
  });
});
