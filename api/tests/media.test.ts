import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { CloudinaryStorage, cloudinarySignature } from "../src/modules/media/storage/cloudinary.storage.js";
import { S3Storage } from "../src/modules/media/storage/s3.storage.js";
import { UploadRepository } from "../src/modules/media/upload.repository.js";
import { CloudinaryUnsignedStorage } from "../src/modules/media/storage/cloudinary-unsigned.storage.js";
import { loadEnv } from "../src/config/env.js";
import { addMember, buildTestApp, db, FakeStorage, ownerWithBusiness, registerVerifiedUser, resetDatabase, uploadImage } from "./helpers.js";

const cloudinary = new FakeStorage("CLOUDINARY");
const s3 = new FakeStorage("S3");
const testApp = buildTestApp({ storages: [cloudinary, s3], activeMedia: "CLOUDINARY" });
const { http, container } = testApp;
const cleanup = (now = new Date()) => container.jobs.media.cleanup(now);

beforeEach(async () => {
  await resetDatabase();
  for (const fake of [cloudinary, s3]) {
    fake.objects.clear();
    fake.deleted.length = 0;
    fake.failDeletes = false;
  }
});
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);

async function setup() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;
  const product = (
    await http()
      .post(`${base}/products`)
      .set(auth)
      .send({ name: "Engine Oil", variants: [{ sku: "OIL", name: "1 L", price: 45_000 }] })
      .expect(201)
  ).body.data;
  return { owner, auth, base, businessId, shopSlug, product };
}

function request(s: Awaited<ReturnType<typeof setup>>, contentType = "image/webp") {
  return http().post(`${s.base}/uploads`).set(s.auth).send({ purpose: "PRODUCT_IMAGE", contentType });
}

describe("Cloudinary driver", () => {
  const config = { cloudName: "demo", apiKey: "123456", apiSecret: "abcd" };

  it("signs exactly like Cloudinary's documented example", () => {
    const params = { eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 };
    expect(cloudinarySignature(params, "abcd")).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("issues a signed upload pinned to one public_id, formats restricted, no overwrite", async () => {
    const storage = new CloudinaryStorage(config, fetch, () => 1_760_000_000_000);
    const instructions = await storage.prepareUpload({ key: "biz/products/abc", contentType: "image/webp", expiresInSeconds: 900 });
    if (instructions.method !== "POST") throw new Error("expected a POST upload");
    expect(instructions.url).toBe("https://api.cloudinary.com/v1_1/demo/image/upload");
    const { signature, api_key, ...signed } = instructions.fields;
    expect(signed).toEqual({ allowed_formats: "jpg,png,webp,avif", overwrite: "false", public_id: "biz/products/abc", timestamp: "1760000000" });
    expect(api_key).toBe("123456");
    expect(signature).toBe(cloudinarySignature(signed, "abcd"));
    expect(JSON.stringify(instructions)).not.toContain("abcd"); // the secret never leaves the server
  });

  it("inspects through the Admin API and deletes with a signed destroy", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fakeFetch = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("/resources/image/upload/biz/products/missing")) return new Response("{}", { status: 404 });
      if (url.includes("/resources/")) return Response.json({ bytes: 1234, format: "jpg", width: 800, height: 600 });
      return Response.json({ result: "not found" });
    };
    const storage = new CloudinaryStorage(config, fakeFetch);

    expect(await storage.inspect("biz/products/abc")).toEqual({ bytes: 1234, contentType: "image/jpeg", width: 800, height: 600 });
    expect(await storage.inspect("biz/products/missing")).toBeNull();
    expect(new Headers(calls[0]!.init!.headers).get("authorization")).toBe(`Basic ${Buffer.from("123456:abcd").toString("base64")}`);

    await storage.delete("biz/products/abc"); // "not found" counts as deleted
    const form = new URLSearchParams(String(calls.at(-1)!.init!.body));
    expect(calls.at(-1)!.url).toBe("https://api.cloudinary.com/v1_1/demo/image/destroy");
    expect(form.get("public_id")).toBe("biz/products/abc");
    expect(form.get("signature")).toBe(
      cloudinarySignature({ invalidate: "true", public_id: "biz/products/abc", timestamp: form.get("timestamp")! }, "abcd"),
    );
  });

  it("builds optimised and resized delivery URLs", () => {
    const storage = new CloudinaryStorage(config);
    const url = storage.publicUrl("biz/products/abc");
    expect(url).toBe("https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/biz/products/abc");
    expect(storage.resizedUrl(url, 400)).toBe("https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_400/biz/products/abc");
  });
});

describe("Cloudinary unsigned test mode", () => {
  it("uploads with the preset, verifies through the public CDN, and cannot delete", async () => {
    const calls: { url: string; method?: string }[] = [];
    const cdn = async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method });
      if (url.endsWith("/missing")) return new Response(null, { status: 404 });
      return new Response(null, { status: 200, headers: { "content-length": "48213", "content-type": "image/png" } });
    };
    const storage = new CloudinaryUnsignedStorage({ cloudName: "gazprom-images", uploadPreset: "gazprom" }, cdn);

    expect(await storage.prepareUpload({ key: "biz/products/abc" })).toEqual({
      method: "POST",
      url: "https://api.cloudinary.com/v1_1/gazprom-images/image/upload",
      fileField: "file",
      fields: { upload_preset: "gazprom", public_id: "biz/products/abc" },
    });
    expect(await storage.inspect("biz/products/abc")).toEqual({ bytes: 48213, contentType: "image/png", width: null, height: null });
    expect(calls[0]).toEqual({ url: "https://res.cloudinary.com/gazprom-images/image/upload/biz/products/abc", method: "HEAD" });
    expect(await storage.inspect("biz/products/missing")).toBeNull();
    expect(storage.canDelete).toBe(false);
    await expect(storage.delete()).rejects.toThrow(/cannot delete/);
  });

  it("accounts for a folder the preset forces (as the old 'gazprom' preset does)", async () => {
    const storage = new CloudinaryUnsignedStorage({ cloudName: "gazprom-images", uploadPreset: "gazprom", presetFolder: "gazprom" });
    const key = storage.storedKey("biz/products/abc");
    expect(key).toBe("gazprom/biz/products/abc");
    const instructions = await storage.prepareUpload({ key });
    expect(instructions.method === "POST" && instructions.fields.public_id).toBe("biz/products/abc"); // the preset adds "gazprom/"
    expect(storage.publicUrl(key)).toBe("https://res.cloudinary.com/gazprom-images/image/upload/f_auto,q_auto/gazprom/biz/products/abc");
  });

  it("is refused in production", () => {
    const base = { DATABASE_URL: "postgresql://x@localhost/x", APP_URL: "https://a.test", JWT_ACCESS_SECRET: "x".repeat(40), MAIL_FROM: "a" };
    const unsigned = { MEDIA_DRIVER: "cloudinary-unsigned", CLOUDINARY_CLOUD_NAME: "gazprom-images", CLOUDINARY_UPLOAD_PRESET: "gazprom" };
    expect(() => loadEnv({ ...base, ...unsigned, NODE_ENV: "development" })).not.toThrow();
    expect(() =>
      loadEnv({ ...base, ...unsigned, NODE_ENV: "production", MAIL_DRIVER: "smtp", SMTP_HOST: "h", SMTP_USER: "u", SMTP_PASSWORD: "p", PUSH_DRIVER: "expo" }),
    ).toThrow(/not allowed in production/);
  });

  it("cleanup never claims files it cannot delete", async () => {
    const readOnly = new FakeStorage("CLOUDINARY");
    readOnly.canDelete = false;
    const app = buildTestApp({ storages: [readOnly], activeMedia: "CLOUDINARY" });
    const o = await ownerWithBusiness(app);
    const uploadId = await uploadImage(app, bearer(o.owner.accessToken), o.businessId);

    expect(await app.container.jobs.media.cleanup(hoursFromNow(48))).toEqual({ expired: 0, deleted: 0 });
    expect((await db.upload.findUniqueOrThrow({ where: { id: uploadId } })).status).toBe("READY"); // not falsely "DELETED"
  });
});

describe("S3-compatible driver", () => {
  it("presigns a PUT bound to the bucket, key and content type (works offline)", async () => {
    const storage = new S3Storage({
      bucket: "media",
      region: "auto",
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "secret",
      endpoint: "https://account.r2.cloudflarestorage.com",
      forcePathStyle: true,
      publicBaseUrl: "https://media.example.com/",
    });
    const instructions = await storage.prepareUpload({ key: "biz/products/abc.webp", contentType: "image/webp", expiresInSeconds: 900 });
    if (instructions.method !== "PUT") throw new Error("expected a PUT upload");
    const url = new URL(instructions.url);
    expect(url.origin + url.pathname).toBe("https://account.r2.cloudflarestorage.com/media/biz/products/abc.webp");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("host");
    expect(instructions.headers).toEqual({ "Content-Type": "image/webp" });
    expect(storage.publicUrl("biz/products/abc.webp")).toBe("https://media.example.com/biz/products/abc.webp");
  });
});

describe("upload flow", () => {
  it("request → upload to the provider → complete → ready with optimised URLs", async () => {
    const s = await setup();
    const res = await request(s).expect(201);
    expect(res.body.data.instructions).toMatchObject({ method: "POST", fileField: "file" });
    expect(res.headers["cache-control"]).toBe("no-store");
    const upload = await db.upload.findUniqueOrThrow({ where: { id: res.body.data.upload.id } });
    expect(upload.key).toBe(`${s.businessId}/products/${upload.id}`);

    const early = await http().post(`${s.base}/uploads/${upload.id}/complete`).set(s.auth).expect(422);
    expect(early.body.error.code).toBe("UPLOAD_NOT_FOUND");

    cloudinary.put(upload.key, { bytes: 350_000, contentType: "image/jpeg", width: 1600, height: 1200 });
    const done = await http().post(`${s.base}/uploads/${upload.id}/complete`).set(s.auth).expect(200);
    expect(done.body.data).toMatchObject({
      status: "READY",
      bytes: 350_000,
      width: 1600,
      url: `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/${upload.key}`,
      thumbnailUrl: `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_400/${upload.key}`,
    });
    await http().post(`${s.base}/uploads/${upload.id}/complete`).set(s.auth).expect(200); // idempotent
  });

  it("rejects oversized or non-image files and deletes them at the provider", async () => {
    const s = await setup();
    for (const object of [{ bytes: 11 * 1024 * 1024 }, { contentType: "application/pdf" }]) {
      const upload = (await request(s).expect(201)).body.data.upload;
      const key = (await db.upload.findUniqueOrThrow({ where: { id: upload.id } })).key;
      cloudinary.put(key, object);
      const res = await http().post(`${s.base}/uploads/${upload.id}/complete`).set(s.auth).expect(422);
      expect(res.body.error.code).toBe("UPLOAD_REJECTED");
      expect(cloudinary.deleted).toContain(key);
      expect((await db.upload.findUniqueOrThrow({ where: { id: upload.id } })).status).toBe("REJECTED");
    }
  });

  it("only accepts image types, only for managers, and only when configured", async () => {
    const s = await setup();
    expect((await request(s, "image/gif").expect(422)).body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
    expect((await request(s, "text/html").expect(422)).body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");

    const staff = await registerVerifiedUser(testApp);
    await addMember(testApp, s.auth, s.businessId, staff, "STAFF");
    await http().post(`${s.base}/uploads`).set(bearer(staff.accessToken)).send({ purpose: "PRODUCT_IMAGE", contentType: "image/png" }).expect(403);

    const unconfigured = buildTestApp({ storages: [new FakeStorage()], activeMedia: null });
    const o = await ownerWithBusiness(unconfigured);
    const res = await unconfigured
      .http()
      .post(`/businesses/${o.businessId}/uploads`)
      .set(bearer(o.owner.accessToken))
      .send({ purpose: "PRODUCT_IMAGE", contentType: "image/png" })
      .expect(503);
    expect(res.body.error.code).toBe("MEDIA_NOT_CONFIGURED");
  });

  it("another business cannot complete or use someone else's upload", async () => {
    const s = await setup();
    const other = await setup();
    const uploadId = await uploadImage(testApp, s.auth, s.businessId);
    await http().post(`${other.base}/uploads/${uploadId}/complete`).set(other.auth).expect(404);
    await http()
      .put(`${other.base}/products/${other.product.id}/images`)
      .set(other.auth)
      .send({ images: [{ uploadId }] })
      .expect(422);
  });

  it("shows images on the storefront with thumbnails", async () => {
    const s = await setup();
    const uploadId = await uploadImage(testApp, s.auth, s.businessId);
    await http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [{ uploadId, alt: "Front" }] }).expect(200);
    await http().patch(`${s.base}/products/${s.product.id}`).set(s.auth).send({ status: "ACTIVE" }).expect(200);

    const shown = (await http().get(`/shops/${s.shopSlug}/products/engine-oil`).expect(200)).body.data.images;
    expect(shown).toEqual([
      {
        url: expect.stringMatching(/f_auto,q_auto\//),
        thumbnailUrl: expect.stringMatching(/f_auto,q_auto,c_limit,w_400\//),
        alt: "Front",
        width: 1200,
        height: 900,
      },
    ]);
  });

  it("gives the dashboard each image's upload, so it can keep, reorder or drop images", async () => {
    const s = await setup();
    const first = await uploadImage(testApp, s.auth, s.businessId);
    const second = await uploadImage(testApp, s.auth, s.businessId);
    await http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [{ uploadId: first }, { uploadId: second }] }).expect(200);

    const managed = (await http().get(`${s.base}/products/${s.product.id}`).set(s.auth).expect(200)).body.data.images;
    expect(managed.map((i: { uploadId: string }) => i.uploadId)).toEqual([first, second]);
    // Reorder and drop using those IDs.
    const after = (await http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [{ uploadId: second }] }).expect(200)).body.data.images;
    expect(after.map((i: { uploadId: string }) => i.uploadId)).toEqual([second]);
    // The public shop does not expose internal IDs.
    await http().patch(`${s.base}/products/${s.product.id}`).set(s.auth).send({ status: "ACTIVE" }).expect(200);
    const shown = (await http().get(`/shops/${s.shopSlug}/products/engine-oil`).expect(200)).body.data.images;
    expect(shown[0]).not.toHaveProperty("uploadId");
  });
});

describe("cleanup (worker)", () => {
  it("expires abandoned uploads", async () => {
    const s = await setup();
    const upload = (await request(s).expect(201)).body.data.upload;
    expect(await cleanup()).toEqual({ expired: 0, deleted: 0 });
    expect(await cleanup(hoursFromNow(1))).toEqual({ expired: 1, deleted: 0 });
    expect((await db.upload.findUniqueOrThrow({ where: { id: upload.id } })).status).toBe("EXPIRED");
    const late = await http().post(`${s.base}/uploads/${upload.id}/complete`).set(s.auth).expect(409);
    expect(late.body.error.code).toBe("UPLOAD_CLOSED");
  });

  it("deletes images nothing uses after 24 hours, keeps the ones in use", async () => {
    const s = await setup();
    const used = await uploadImage(testApp, s.auth, s.businessId);
    const unused = await uploadImage(testApp, s.auth, s.businessId);
    await http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [{ uploadId: used }] }).expect(200);

    expect(await cleanup(hoursFromNow(23))).toEqual({ expired: 0, deleted: 0 });
    expect(await cleanup(hoursFromNow(25))).toEqual({ expired: 0, deleted: 1 });
    expect((await db.upload.findUniqueOrThrow({ where: { id: unused } })).status).toBe("DELETED");
    expect((await db.upload.findUniqueOrThrow({ where: { id: used } })).status).toBe("READY");

    // Removing the image from the product makes it eligible.
    await http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [] }).expect(200);
    expect(await cleanup(hoursFromNow(25))).toEqual({ expired: 0, deleted: 1 });
  });

  it("if the provider is down, nothing is marked deleted and it retries later", async () => {
    const s = await setup();
    const unused = await uploadImage(testApp, s.auth, s.businessId);
    cloudinary.failDeletes = true;
    expect((await cleanup(hoursFromNow(25))).deleted).toBe(0);
    expect((await db.upload.findUniqueOrThrow({ where: { id: unused } })).status).toBe("READY");
    cloudinary.failDeletes = false;
    expect((await cleanup(hoursFromNow(25))).deleted).toBe(1);
  });

  it("cleanup cannot take an image an attach has already locked (deterministic interleaving)", async () => {
    const s = await setup();
    const uploadId = await uploadImage(testApp, s.auth, s.businessId);

    // An attach transaction locks the upload, then — while it is still open — cleanup runs on
    // another connection, then the attach finishes. This is exactly the dangerous interleaving.
    const cleanedMidway = await db.$transaction(async (tx) => {
      expect(await new UploadRepository(tx).lockReadyForAttach(s.businessId, [uploadId])).toEqual([uploadId]);
      const result = await cleanup(hoursFromNow(25));
      await tx.productImage.create({ data: { businessId: s.businessId, productId: s.product.id, uploadId } });
      return result;
    });

    expect(cleanedMidway.deleted).toBe(0);
    expect((await db.upload.findUniqueOrThrow({ where: { id: uploadId } })).status).toBe("READY");
    expect(cloudinary.deleted).toEqual([]);
  });

  it("attaching an image while cleanup deletes it never leaves a product pointing at a deleted file", async () => {
    for (let round = 0; round < 5; round++) {
      const s = await setup();
      const uploadId = await uploadImage(testApp, s.auth, s.businessId);
      const [attach] = await Promise.all([
        http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [{ uploadId }] }),
        cleanup(hoursFromNow(25)),
      ]);
      const upload = await db.upload.findUniqueOrThrow({ where: { id: uploadId } });
      const attached = await db.productImage.count({ where: { uploadId } });
      if (attach.status === 200) expect({ status: upload.status, attached }).toEqual({ status: "READY", attached: 1 });
      else expect({ status: upload.status, attached, code: attach.body.error.code }).toEqual({ status: "DELETED", attached: 0, code: "UPLOAD_NOT_READY" });
      await resetDatabase();
    }
  });
});

describe("switching providers", () => {
  it("new uploads go to the new provider; old images keep working and are cleaned up where they live", async () => {
    const s = await setup();
    const old = await uploadImage(testApp, s.auth, s.businessId); // Cloudinary
    const oldUnused = await uploadImage(testApp, s.auth, s.businessId);
    await http().put(`${s.base}/products/${s.product.id}/images`).set(s.auth).send({ images: [{ uploadId: old }] }).expect(200);

    // Same database, server restarted with MEDIA_DRIVER=s3 and Cloudinary still configured.
    const switched = buildTestApp({ storages: [cloudinary, s3], activeMedia: "S3" });
    const fresh = await switched.http().post(`${s.base}/uploads`).set(s.auth).send({ purpose: "PRODUCT_IMAGE", contentType: "image/png" }).expect(201);
    expect(fresh.body.data.instructions.method).toBe("PUT");
    const freshUpload = await db.upload.findUniqueOrThrow({ where: { id: fresh.body.data.upload.id } });
    expect(freshUpload).toMatchObject({ provider: "S3", key: `${s.businessId}/products/${freshUpload.id}.png` });
    s3.put(freshUpload.key, { contentType: "image/png" });
    await switched.http().post(`${s.base}/uploads/${freshUpload.id}/complete`).set(s.auth).expect(200);

    await switched
      .http()
      .put(`${s.base}/products/${s.product.id}/images`)
      .set(s.auth)
      .send({ images: [{ uploadId: old }, { uploadId: freshUpload.id }] })
      .expect(200);
    const product = (await switched.http().get(`${s.base}/products/${s.product.id}`).set(s.auth).expect(200)).body.data;
    expect(product.images.map((image: { url: string }) => new URL(image.url).host)).toEqual(["res.cloudinary.com", "media.fake-s3.test"]);

    await switched.container.jobs.media.cleanup(hoursFromNow(25));
    const oldUnusedKey = (await db.upload.findUniqueOrThrow({ where: { id: oldUnused } })).key;
    expect(cloudinary.deleted).toContain(oldUnusedKey);
  });
});
