import { randomUUID } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";
import { createClient, type Client, type TokenStore } from "../src/index";

export const apiUrl = inject("apiUrl");
/** Direct database access, only for what a test must arrange or inspect (e.g. emailed links). */
export const db = new pg.Pool({ connectionString: inject("databaseUrl"), max: 2 });

export const PASSWORD = "correct-horse-battery";

export function uniqueEmail(label = "user"): string {
  return `${label}-${randomUUID().slice(0, 8)}@example.com`;
}

export class MemoryTokenStore implements TokenStore {
  value: string | null = null;
  async get() {
    return this.value;
  }
  async set(value: string | null) {
    this.value = value;
  }
}

/**
 * What a browser does with cookies, for Node's fetch: stores Set-Cookie and sends matching cookies
 * (path-scoped) back. Shared between clients = tabs of one browser.
 */
export class CookieJar {
  private readonly cookies = new Map<string, { value: string; path: string }>();

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input : input.url);
    const headers = new Headers(init?.headers);
    const matching = [...this.cookies].filter(([, c]) => url.pathname.startsWith(c.path)).map(([name, c]) => `${name}=${c.value}`);
    if (matching.length > 0) headers.set("cookie", matching.join("; "));
    const response = await fetch(input, { ...init, headers });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(";").map((part) => part.trim());
      const [name, ...value] = pair!.split("=");
      const path = attributes.find((a) => a.toLowerCase().startsWith("path="))?.slice(5) ?? "/";
      const expired = attributes.some((a) => /^expires=Thu, 01 Jan 1970/i.test(a));
      if (expired || value.join("=") === "") this.cookies.delete(name!);
      else this.cookies.set(name!, { value: value.join("="), path });
    }
    return response;
  };

  has(name: string): boolean {
    return this.cookies.has(name);
  }
}

export function webClient(jar = new CookieJar(), fetchFn: typeof fetch = jar.fetch): Client {
  return createClient({ baseUrl: apiUrl, platform: "web", fetch: fetchFn });
}

export function mobileClient(store = new MemoryTokenStore(), fetchFn?: typeof fetch): Client {
  return createClient({ baseUrl: apiUrl, platform: "mobile", tokenStore: store, ...(fetchFn ? { fetch: fetchFn } : {}) });
}

/** A signed-in user with a verified email (needed to create a business). */
export async function signedInUser(label = "user", client: Client = mobileClient()) {
  const email = uniqueEmail(label);
  const user = await client.auth.register({ email, password: PASSWORD, fullName: `Test ${label}` });
  await db.query("UPDATE users SET email_verified_at = now() AT TIME ZONE 'UTC' WHERE id = $1", [user.id]);
  return { client, email, user };
}

/** The token in the newest email to `to` whose link contains `pathPart` (e.g. "reset-password"). */
export async function emailedToken(to: string, pathPart: string): Promise<string> {
  const { rows } = await db.query<{ text: string | null }>(
    "SELECT text FROM outbox_emails WHERE \"to\" = $1 ORDER BY created_at DESC",
    [to],
  );
  for (const { text } of rows) {
    const match = text && new RegExp(`${pathPart}[^\\s]*[?&]token=([A-Za-z0-9_-]+)`).exec(text);
    if (match) return match[1]!;
  }
  throw new Error(`No email to ${to} with a ${pathPart} link`);
}

/** A business with one online point of sale, ready to sell. */
export async function shopWithStock(owner: Client) {
  const business = await owner.businesses.create({ name: `Shop ${randomUUID().slice(0, 6)}`, currency: "TND" });
  const manage = owner.business(business.id);
  const location = await manage.locations.create({
    type: "POINT_OF_SALE",
    name: "Tunis Centre",
    code: "TUN",
    addressLine: "1 Avenue Habib Bourguiba",
    city: "Tunis",
    country: "TN",
    latitude: 36.8,
    longitude: 10.18,
  });
  const product = await manage.products.create({
    name: "Engine Oil 5W-30",
    description: "Fully synthetic engine oil.",
    variants: [
      { sku: `OIL-1L-${randomUUID().slice(0, 4)}`, name: "1 L", price: 45_000 },
      { sku: `OIL-5L-${randomUUID().slice(0, 4)}`, name: "5 L", price: 190_000 },
    ],
  });
  await manage.products.update(product.id, { status: "ACTIVE" });
  await manage.stock.receive(location.id, { lines: product.variants.map((v) => ({ variantId: v.id, quantity: 100 })) });
  return { business, manage, location, product, shop: business.slug, variants: product.variants };
}

/** Adds a team member the way a business does: invitation email → the person signs up and accepts. */
export async function addMember(manage: ReturnType<Client["business"]>, role: "STAFF" | "MANAGER") {
  const email = uniqueEmail(role.toLowerCase());
  await manage.invitations.send({ email, role });
  const client = mobileClient();
  const user = await client.auth.register({ email, password: PASSWORD, fullName: `Team ${role}` });
  await client.invitations.accept(await emailedToken(email, "/invitations/accept"));
  return { client, user, email };
}
