import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, resetDatabase } from "./helpers.js";
import { discoverRoutes } from "./route-discovery.js";

/**
 * Security net: every business-scoped route must refuse a signed-in user of ANOTHER business.
 * Routes are discovered from the source (mounts in app.ts + routes files), so a new route is
 * covered the day it is added — no list to keep in sync.
 */

/** Business-scoped routes, lower-case methods for supertest. */
function discoverTenantRoutes() {
  return discoverRoutes()
    .filter((route) => route.path.startsWith("/businesses/:businessId"))
    .map((route) => ({ method: route.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete", path: route.path }));
}

const testApp = buildTestApp();
const routes = discoverTenantRoutes();

let attacker: { accessToken: string };
let victimBusinessId: string;

beforeAll(async () => {
  await resetDatabase();
  attacker = (await ownerWithBusiness(testApp)).owner; // owns a business of their own
  victimBusinessId = (await ownerWithBusiness(testApp)).businessId;
});
afterAll(() => db.$disconnect());

describe("tenant isolation", () => {
  it("discovers the business-scoped routes", () => {
    expect(routes.length).toBeGreaterThan(60); // guards against the discovery silently breaking
  });

  it.each(routes.map((route) => [`${route.method.toUpperCase()} ${route.path}`, route] as const))(
    "%s refuses another business's member",
    async (_label, route) => {
      const url = route.path.replace(":businessId", victimBusinessId).replace(/:\w+/g, () => randomUUID());
      const res = await testApp
        .http()
        [route.method](url)
        .set("Authorization", `Bearer ${attacker.accessToken}`)
        .set("Content-Type", "application/json")
        .send({});
      expect([403, 404], `${route.method.toUpperCase()} ${url} answered ${res.status}`).toContain(res.status);
    },
  );
});
