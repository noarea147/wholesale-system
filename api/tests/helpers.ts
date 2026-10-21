import request from "supertest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createContainer } from "../src/container.js";
import { createDb } from "../src/lib/db.js";
import { createLogger } from "../src/lib/logger.js";
import type { Mailer, MailMessage } from "../src/modules/mail/mailer.js";
import type { PushMessage, PushResult, PushSender } from "../src/modules/notifications/push-sender.js";
import type { MediaProvider } from "@prisma/client";
import { MediaRegistry } from "../src/modules/media/storage/media-registry.js";
import type { MediaStorage, StoredObject, UploadInstructions } from "../src/modules/media/storage/media-storage.js";
import { resizedImageUrl } from "../src/modules/media/image-urls.js";

/** Captures emails so tests can follow the links inside them. */
export class CapturingMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  /** How many upcoming sends should fail (simulates an SMTP outage). */
  failNext = 0;

  async send(message: MailMessage): Promise<void> {
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error("SMTP unavailable");
    }
    this.sent.push(message);
  }

  /** Extracts `?token=...` from the most recent email to `to`. */
  lastTokenFor(to: string): string {
    const message = [...this.sent].reverse().find((m) => m.to === to);
    const token = message?.text.match(/token=([A-Za-z0-9_-]+)/)?.[1];
    if (!token) throw new Error(`No token email found for ${to}`);
    return token;
  }
}

/** Records pushes; set `nextResult` to simulate failures or uninstalled apps. */
export class RecordingPushSender implements PushSender {
  readonly sent: PushMessage[] = [];
  nextResult: PushResult | "THROW" = { ok: true, invalidToken: false };

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    if (this.nextResult === "THROW") throw new Error("push service down");
    this.sent.push(...messages);
    return messages.map(() => this.nextResult as PushResult);
  }
}

/** In-memory media provider. `put` plays the browser uploading straight to the provider. */
export class FakeStorage implements MediaStorage {
  readonly objects = new Map<string, StoredObject>();
  readonly deleted: string[] = [];
  failDeletes = false;
  canDelete = true;

  storedKey(baseKey: string): string {
    return baseKey;
  }

  constructor(readonly provider: MediaProvider = "CLOUDINARY") {}

  async prepareUpload({ key, contentType }: { key: string; contentType: string }): Promise<UploadInstructions> {
    return this.provider === "S3"
      ? { method: "PUT", url: `https://fake-s3.test/${key}?X-Amz-Signature=fake`, headers: { "Content-Type": contentType } }
      : { method: "POST", url: "https://fake-cloudinary.test/image/upload", fileField: "file", fields: { public_id: key, signature: "fake" } };
  }

  put(key: string, object: Partial<StoredObject> = {}): void {
    this.objects.set(key, { bytes: 200_000, contentType: "image/webp", width: 1200, height: 900, ...object });
  }

  async inspect(key: string) {
    return this.objects.get(key) ?? null;
  }

  async delete(key: string) {
    if (this.failDeletes) throw new Error("provider unavailable");
    this.objects.delete(key);
    this.deleted.push(key);
  }

  publicUrl(key: string) {
    return this.provider === "S3" ? `https://media.fake-s3.test/${key}` : `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/${key}`;
  }

  resizedUrl(url: string, width: number) {
    return resizedImageUrl(this.provider, url, width);
  }
}

export const env = loadEnv();
export const db = createDb(env.DATABASE_URL);

export function buildTestApp(
  options: {
    rateLimits?: boolean;
    storages?: FakeStorage[];
    activeMedia?: MediaProvider | null;
    env?: Partial<typeof env>;
    logger?: ReturnType<typeof createLogger>;
  } = {},
) {
  const appEnv = { ...env, ...options.env };
  const logger = options.logger ?? createLogger(env);
  const mailer = new CapturingMailer();
  const pushSender = new RecordingPushSender();
  const storages = options.storages ?? [new FakeStorage("CLOUDINARY")];
  const media = new MediaRegistry(storages, options.activeMedia === undefined ? storages[0]!.provider : options.activeMedia);
  const container = createContainer({ env: appEnv, db, logger, mailer, pushSender, media });
  const app = createApp({ env: appEnv, logger, container, rateLimits: options.rateLimits ?? false });
  return { app, mailer, pushSender, storage: storages[0]!, storages, container, http: () => request(app) };
}

/**
 * Empties EVERY application table (read from the database, so new tables are included automatically).
 * Truncating only the roots with CASCADE is not enough: outbox_emails and audit_events have no
 * foreign keys by design (they outlive what they describe) and would leak between tests.
 */
export async function resetDatabase(): Promise<void> {
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.name}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

let counter = 0;
export function uniqueEmail(prefix = "user"): string {
  counter += 1;
  return `${prefix}${counter}-${Date.now()}@example.com`;
}

export const PASSWORD = "correct-horse-battery";

type Http = ReturnType<typeof buildTestApp>["http"];

/** Registers through the API (as a mobile client, so tokens come back in the body). */
export async function registerUser(http: Http, overrides: { email?: string; fullName?: string } = {}) {
  const email = overrides.email ?? uniqueEmail();
  const res = await http()
    .post("/auth/register")
    .set("X-Client-Type", "mobile")
    .send({ email, password: PASSWORD, fullName: overrides.fullName ?? "Test User" });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    email,
    userId: res.body.data.user.id as string,
    accessToken: res.body.data.accessToken as string,
    refreshToken: res.body.data.refreshToken as string,
  };
}

export async function registerVerifiedUser(app: ReturnType<typeof buildTestApp>, overrides = {}) {
  const user = await registerUser(app.http, overrides);
  const token = app.mailer.lastTokenFor(user.email);
  await app.http().post("/auth/email/verify").send({ token }).expect(200);
  return user;
}

/** Owner with a verified email and one business. Returns what most catalog tests need. */
export async function ownerWithBusiness(app: ReturnType<typeof buildTestApp>, currency = "TND") {
  const owner = await registerVerifiedUser(app);
  const res = await app
    .http()
    .post("/businesses")
    .set("Authorization", `Bearer ${owner.accessToken}`)
    .send({ name: `Shop ${uniqueEmail("b")}`, currency });
  if (res.status !== 201) throw new Error(`create business failed: ${JSON.stringify(res.body)}`);
  return { owner, businessId: res.body.data.id as string, shopSlug: res.body.data.slug as string };
}

/**
 * Adds a member the real way: the owner invites, the member follows the emailed link and accepts.
 * `ownerAuth` is the inviter's Authorization header object.
 */
export async function addMember(
  app: ReturnType<typeof buildTestApp>,
  ownerAuth: { Authorization: string },
  businessId: string,
  member: { email: string; accessToken: string },
  role: "OWNER" | "MANAGER" | "STAFF",
) {
  const invited = await app.http().post(`/businesses/${businessId}/invitations`).set(ownerAuth).send({ email: member.email, role });
  if (invited.status !== 201) throw new Error(`invite failed: ${invited.status} ${JSON.stringify(invited.body)}`);
  const token = app.mailer.lastTokenFor(member.email);
  const accepted = await app.http().post("/invitations/accept").set("Authorization", `Bearer ${member.accessToken}`).send({ token });
  if (accepted.status !== 200) throw new Error(`accept failed: ${accepted.status} ${JSON.stringify(accepted.body)}`);
}

/** Uploads an image through the real flow (request → provider → complete) and returns its ID. */
export async function uploadImage(
  app: ReturnType<typeof buildTestApp>,
  auth: { Authorization: string },
  businessId: string,
  object: Partial<StoredObject> = {},
): Promise<string> {
  const requested = await app
    .http()
    .post(`/businesses/${businessId}/uploads`)
    .set(auth)
    .send({ purpose: "PRODUCT_IMAGE", contentType: object.contentType ?? "image/webp" });
  if (requested.status !== 201) throw new Error(`upload request failed: ${JSON.stringify(requested.body)}`);
  const upload = await db.upload.findUniqueOrThrow({ where: { id: requested.body.data.upload.id } });
  (app.storages.find((s) => s.provider === upload.provider) ?? app.storage).put(upload.key, object);
  const done = await app.http().post(`/businesses/${businessId}/uploads/${upload.id}/complete`).set(auth);
  if (done.status !== 200) throw new Error(`upload complete failed: ${JSON.stringify(done.body)}`);
  return upload.id;
}
