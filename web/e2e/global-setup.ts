import { execSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@commerce/sdk";
import pg from "pg";

/**
 * The whole stack for browser tests: the API on a fresh `commerce_web_test` database, a production
 * build of this app, and a seeded shop (written to e2e/.seed.json for the tests).
 */

const WEB = join(import.meta.dirname, "..");
const API = join(WEB, "../api");
export const API_PORT = 4210;
export const WEB_PORT = 3210;
const API_URL = `http://localhost:${API_PORT}`;
const WEB_URL = `http://localhost:${WEB_PORT}`;
export const SEED_FILE = join(import.meta.dirname, ".seed.json");
export const PASSWORD = "correct-horse-battery";

function apiTestEnv(): Record<string, string> {
  const file = existsSync(join(API, ".env.test")) ? ".env.test" : ".env.test.example";
  const env: Record<string, string> = {};
  for (const line of readFileSync(join(API, file), "utf8").split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) env[match[1]!] = match[2]!.replace(/^"(.*)"$/, "$1");
  }
  return env;
}

async function waitFor(url: string, child: ChildProcess, name: string, seconds = 60) {
  let exited = false;
  child.once("exit", () => (exited = true));
  for (let i = 0; i < seconds * 4; i++) {
    if (exited) throw new Error(`${name} exited during start-up`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${name} did not start in ${seconds} s`);
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await once(child, "exit");
}

export default async function globalSetup() {
  const env = apiTestEnv();
  const databaseUrl = new URL(env.DATABASE_URL!);
  databaseUrl.pathname = "/commerce_web_test";

  const admin = new pg.Client({ connectionString: Object.assign(new URL(databaseUrl), { pathname: "/postgres" }).toString() });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS "commerce_web_test" WITH (FORCE)');
  await admin.query('CREATE DATABASE "commerce_web_test"');
  await admin.end();
  execSync("npx prisma migrate deploy", { cwd: API, env: { ...process.env, DATABASE_URL: databaseUrl.toString() }, stdio: "ignore" });

  const api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: API,
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...process.env,
      ...env,
      DATABASE_URL: databaseUrl.toString(),
      PORT: String(API_PORT),
      LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? "silent",
      CORS_ORIGINS: WEB_URL,
      APP_URL: WEB_URL,
      // Emails stay in the outbox (no SMTP server listens there), where tests read their links.
      MAIL_DRIVER: "smtp",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: "9",
      SMTP_USER: "test",
      SMTP_PASSWORD: "test",
    },
  });
  await waitFor(`${API_URL}/health/ready`, api, "API");

  if (!process.env.E2E_SKIP_BUILD) execSync("npx next build", { cwd: WEB, stdio: "inherit", env: { ...process.env, API_URL } });
  const web = spawn("npx", ["next", "start", "--port", String(WEB_PORT)], {
    cwd: WEB,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, API_URL, PUBLIC_API_URL: API_URL, PLATFORM_NAME: "Souk Test", NODE_ENV: "production" },
  });
  await waitFor(`${WEB_URL}/login`, web, "web app");

  writeFileSync(SEED_FILE, JSON.stringify({ apiUrl: API_URL, databaseUrl: databaseUrl.toString(), ...(await seed(databaseUrl.toString())) }, null, 2));

  return async () => {
    await stop(web);
    await stop(api);
  };
}

/** A ready-to-sell shop: owner, two stores, three products in stock, a promo code. */
async function seed(databaseUrl: string) {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const store = { value: null as string | null, get: async () => store.value, set: async (v: string | null) => void (store.value = v) };
  const owner = createClient({ baseUrl: API_URL, platform: "mobile", tokenStore: store });
  const ownerEmail = "owner@huiles.example";
  const user = await owner.auth.register({ email: ownerEmail, password: PASSWORD, fullName: "Sami Owner" });
  await db.query("UPDATE users SET email_verified_at = now() AT TIME ZONE 'UTC' WHERE id = $1", [user.id]);

  const business = await owner.businesses.create({ name: "Huiles du Sahel", currency: "TND" });
  const manage = owner.business(business.id);
  const tunis = await manage.locations.create({
    type: "POINT_OF_SALE", name: "Tunis Centre", code: "TUN", addressLine: "1 Avenue Habib Bourguiba", city: "Tunis", country: "TN", latitude: 36.8, longitude: 10.18, phone: "+216 71 000 001",
  });
  const marsa = await manage.locations.create({
    type: "POINT_OF_SALE", name: "La Marsa", code: "MRS", addressLine: "5 Rue de la Plage", city: "La Marsa", country: "TN", latitude: 36.88, longitude: 10.32,
  });
  const oils = await manage.categories.create({ name: "Engine oils" });
  const fluids = await manage.categories.create({ name: "Fluids" });
  const products = [
    await manage.products.create({ name: "Engine Oil 5W-30", description: "Fully synthetic engine oil for petrol and diesel engines.", categoryId: oils.id, variants: [{ sku: "OIL-530-1L", name: "1 L", price: 45_000 }, { sku: "OIL-530-5L", name: "5 L", price: 190_000 }] }),
    await manage.products.create({ name: "Brake Fluid DOT 4", description: "High boiling point brake fluid.", categoryId: fluids.id, variants: [{ sku: "BF-DOT4-500", name: "500 ml", price: 18_000 }] }),
    await manage.products.create({ name: "Coolant G12", description: "Long-life coolant, ready to use.", categoryId: fluids.id, variants: [{ sku: "COOL-G12-5L", name: "5 L", price: 32_000 }] }),
  ];
  for (const product of products) {
    await manage.products.update(product.id, { status: "ACTIVE" });
    for (const location of [tunis, marsa]) {
      await manage.stock.receive(location.id, { lines: product.variants.map((v) => ({ variantId: v.id, quantity: 500 })) });
    }
  }
  await manage.promotions.create({ code: "WELCOME10", kind: "PERCENT", value: 1_000 });
  await db.end();
  return { ownerEmail, businessId: business.id, shop: business.slug, locations: { tunis: tunis.id, marsa: marsa.id } };
}
