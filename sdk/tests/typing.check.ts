/**
 * Compile-time checks (`npm run typecheck`): the contract must REJECT these mistakes.
 * Each @ts-expect-error fails the build if the line it guards ever starts compiling.
 */
import { createClient, type CustomerOrder, type PlacedOrder, type Route } from "../src/index";
import { Http } from "../src/http";

const http = new Http({ baseUrl: "http://x", platform: "web", fetch, headers: {} }, null);
const client = createClient({ baseUrl: "http://x" });

const basket = { lines: [], fulfilment: { type: "PICKUP" as const, locationId: "l" }, contact: { name: "n", phone: "p" } };

export async function checks() {
  // Routes must exist.
  // @ts-expect-error — typo in the path
  await http.data("GET /businesses/:businessId/product", { params: { businessId: "b" } });
  // @ts-expect-error — wrong method for this path
  await http.data("DELETE /businesses/:businessId", { params: { businessId: "b" } });

  // Path parameters are required, by name.
  // @ts-expect-error — missing params
  await http.data("GET /businesses/:businessId");
  // @ts-expect-error — misspelled parameter
  await http.data("GET /businesses/:businessId", { params: { businessID: "b" } });

  // Bodies are required and typed.
  // @ts-expect-error — no body
  await http.data("POST /auth/login", {});
  // @ts-expect-error — unknown field
  await http.data("POST /auth/login", { body: { email: "a@b.c", password: "x", admin: true } });

  // Required headers and queries.
  // @ts-expect-error — checkout without an idempotency key
  await http.data("POST /shops/:shopSlug/checkout", { params: { shopSlug: "s" }, body: basket });
  // @ts-expect-error — preview needs ?token
  await http.data("GET /invitations/preview");

  // The response kind must match the route.
  // @ts-expect-error — a list route is not a `data` route
  await http.data("GET /me/orders");
  // @ts-expect-error — a 204 route has no data
  await http.data("DELETE /users/me", { body: { password: "x" } });

  // Results are typed from the contract.
  const placed: PlacedOrder = await client.shop("s").checkout(basket, "key-12345");
  const order: CustomerOrder = placed.order;
  // @ts-expect-error — fields that do not exist
  void order.internalNote;
  // @ts-expect-error — pages are { items, nextCursor }
  void (await client.me.orders.list()).data;

  const route: Route = "GET /shops/:shopSlug";
  void route;
}
