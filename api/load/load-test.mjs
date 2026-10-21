// Load test: seeds a shop through the API, measures the hot paths, then audits correctness.
//
//   node load/load-test.mjs <api base url> <database url of THAT api (dedicated, disposable)>
//
// Each request carries a random X-Forwarded-For so per-IP rate limits behave as for many customers.
import { randomUUID } from "node:crypto";
import autocannon from "autocannon";
import pg from "pg";

const [BASE = "http://localhost:4300", DATABASE_URL] = process.argv.slice(2);
if (!DATABASE_URL) throw new Error("usage: node load/load-test.mjs <base url> <database url>");
const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();

const randomIp = () => `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`;
async function api(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", "x-client-type": "mobile", "x-forwarded-for": randomIp(), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json?.data;
}

// ── Seed ──
const email = `load-owner-${Date.now()}@example.com`;
const PASSWORD = "correct-horse-battery";
let { accessToken } = await api("POST", "/auth/register", { email, password: PASSWORD, fullName: "Load Owner" });
await db.query("UPDATE users SET email_verified_at = now() AT TIME ZONE 'UTC' WHERE email = $1", [email]);
const business = await api("POST", "/businesses", { name: `Load Shop ${Date.now()}`, currency: "TND" }, accessToken);
const base = `/businesses/${business.id}`;
const location = await api("POST", `${base}/locations`, { type: "POINT_OF_SALE", name: "Tunis", code: "TUN", addressLine: "Rue 1", city: "Tunis", country: "TN", latitude: 36.8, longitude: 10.18 }, accessToken);
const variants = [];
const productSlugs = [];
for (let i = 0; i < 20; i++) {
  const product = await api("POST", `${base}/products`, {
    name: `Engine Oil ${i}`,
    description: "Fully synthetic engine oil for modern petrol and diesel engines.",
    variants: [
      { sku: `OIL-${i}-1L`, name: "1 L", price: 45_000 },
      { sku: `OIL-${i}-5L`, name: "5 L", price: 190_000 },
    ],
  }, accessToken);
  await api("PATCH", `${base}/products/${product.id}`, { status: "ACTIVE" }, accessToken);
  variants.push(...product.variants.map((v) => v.id));
  productSlugs.push(product.slug);
}
const scarce = variants.pop(); // flash-sale item: only SCARCE_UNITS exist
const SCARCE_UNITS = 300;
await api("POST", `${base}/locations/${location.id}/stock/receipts`, { lines: variants.map((variantId) => ({ variantId, quantity: 1_000_000 })) }, accessToken);
await api("POST", `${base}/locations/${location.id}/stock/receipts`, { lines: [{ variantId: scarce, quantity: SCARCE_UNITS }] }, accessToken);
const shop = business.slug;
console.log(`seeded ${productSlugs.length} products, ${variants.length} variants in shop "${shop}"\n`);

const delivery = { type: "DELIVERY", address: "12 Rue de Marseille", city: "Tunis", latitude: 36.84, longitude: 10.2 };
const basket = { lines: [{ variantId: variants[0], quantity: 2 }, { variantId: variants[3], quantity: 1 }], fulfilment: delivery };

// ── Scenarios ──
async function run(title, options) {
  const result = await autocannon({ url: BASE, duration: 10, connections: 50, ...options });
  const ok = result["2xx"];
  return {
    scenario: title,
    "req/s": Math.round(result.requests.average),
    "p50 ms": result.latency.p50,
    "p99 ms": result.latency.p99,
    ok,
    "non-2xx": result.non2xx,
    errors: result.errors + result.timeouts,
  };
}

const withIp = (request) => (req) => ({ ...req, ...request, headers: { ...req.headers, ...request.headers, "x-forwarded-for": randomIp() } });
const json = { "content-type": "application/json" };

const results = [];
results.push(await run("catalogue (20 products)", { requests: [{ method: "GET", path: `/shops/${shop}/products?limit=20`, setupRequest: withIp({}) }] }));
results.push(await run("product page", { requests: [{ method: "GET", path: `/shops/${shop}/products/${productSlugs[5]}`, setupRequest: withIp({}) }] }));
results.push(await run("checkout quote", { requests: [{ method: "POST", path: `/shops/${shop}/checkout/quote`, setupRequest: withIp({ headers: json, body: JSON.stringify(basket) }) }] }));
// A fixed amount (not a duration) so every response is counted: the audit compares them with the database.
const checkout = await run("checkout (places orders)", {
  amount: 1000,
  requests: [
    {
      method: "POST",
      path: `/shops/${shop}/checkout`,
      setupRequest: (req) =>
        withIp({
          headers: { ...json, "idempotency-key": randomUUID() },
          body: JSON.stringify({ ...basket, contact: { name: "Load Buyer", phone: "+216 20 000 000" } }),
        })(req),
    },
  ],
});
results.push(checkout);
const flashSale = await run(`flash sale (${SCARCE_UNITS} units, 1000 buyers)`, {
  amount: 1000,
  requests: [
    {
      method: "POST",
      path: `/shops/${shop}/checkout`,
      setupRequest: (req) =>
        withIp({
          headers: { ...json, "idempotency-key": randomUUID() },
          body: JSON.stringify({ lines: [{ variantId: scarce, quantity: 1 }], fulfilment: delivery, contact: { name: "Fan", phone: "+216 20 000 001" } }),
        })(req),
    },
  ],
});
results.push(flashSale);
results.push(
  await run("login (argon2id)", {
    connections: 10,
    requests: [{ method: "POST", path: "/auth/login", setupRequest: withIp({ headers: json, body: JSON.stringify({ email, password: PASSWORD }) }) }],
  }),
);
console.table(results);

// ── Correctness after the storm ──
const { rows: [orders] } = await db.query(
  "SELECT count(*)::int AS n, min(number) AS lo, max(number) AS hi, count(DISTINCT number)::int AS distinct_numbers FROM orders WHERE business_id = $1",
  [business.id],
);
const { rows: [reserved] } = await db.query(
  "SELECT coalesce(sum(reserved),0)::int AS units FROM stock_levels WHERE business_id = $1 AND variant_id <> $2",
  [business.id, scarce],
);
const { rows: [flash] } = await db.query(
  "SELECT reserved, on_hand AS \"onHand\" FROM stock_levels WHERE business_id = $1 AND variant_id = $2",
  [business.id, scarce],
);
const audit = {
  "orders in database": orders.n,
  "successful checkout responses": checkout.ok + flashSale.ok,
  "order numbers": `${orders.lo}…${orders.hi}`,
  "numbers without gaps or duplicates": orders.n === 0 || (orders.distinct_numbers === orders.n && orders.hi - orders.lo + 1 === orders.n),
  "units reserved": reserved.units,
  "units ordered (3 per order)": checkout.ok * 3,
  "flash sale sold": flashSale.ok,
  "flash sale reserved / on hand": `${flash.reserved} / ${flash.onHand}`,
};
console.table([audit]);
const checks = {
  "every successful response is exactly one order": orders.n === checkout.ok + flashSale.ok,
  "order numbers have no gaps or duplicates": audit["numbers without gaps or duplicates"],
  "reserved stock equals ordered units": reserved.units === checkout.ok * 3,
  "flash sale sold every unit, none twice": flashSale.ok === SCARCE_UNITS && flash.reserved === SCARCE_UNITS,
  "flash sale refused everyone else": flashSale["non-2xx"] === 1000 - SCARCE_UNITS,
};
const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
const consistent = failed.length === 0;
if (!consistent) console.log("\nFailed checks:", failed);
console.log(consistent ? "\nCORRECTNESS: OK" : "\nCORRECTNESS: FAILED");
await db.end();
process.exit(consistent ? 0 : 1);
