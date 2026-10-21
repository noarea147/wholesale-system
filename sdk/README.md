# @commerce/sdk

Typed client for the commerce API, used by the web shop, the business dashboard and the seller app.
No runtime dependencies; runs in browsers, Node (SSR) and React Native.

## Usage

```ts
import { createClient, isApiError } from "@commerce/sdk";

// Browser: the refresh token stays in an httpOnly cookie.
const api = createClient({ baseUrl: "https://api.example.com" });
await api.session.restore();                 // once at start-up: resumes a previous sign-in

// React Native: the refresh token goes to secure storage.
const api = createClient({
  baseUrl: "https://api.example.com",
  platform: "mobile",
  tokenStore: { get: () => SecureStore.getItemAsync("rt"), set: (t) => (t ? SecureStore.setItemAsync("rt", t) : SecureStore.deleteItemAsync("rt")) },
});

// Server rendering: one client per request, public calls only.
const shop = createClient({ baseUrl: process.env.API_URL! }).shop("huiles-du-sahel");
const { items, nextCursor, pricing } = await shop.products({ limit: 24 });
```

The client is grouped like the API:

| | |
|---|---|
| `api.auth` | register, login, logout, email verification/change, password reset/change |
| `api.me` | profile, own orders and invoices, notifications, push devices, referral earnings, trade applications |
| `api.shop(slug)` | catalogue, quote, checkout, guest order links, trade application |
| `api.businesses` / `api.business(id)` | everything a business manages: team, catalog, uploads, prices, customers, stock, transfers, order desk, promotions, referrals, invoices, audit log |
| `api.invitations` | preview and accept a team invitation |
| `api.admin` | platform administration |
| `api.session` | `restore()`, `signedIn`, `onChange(listener)` |

## Behaviour you can rely on

- **Errors**: API errors throw `ApiError` (`status`, stable `code` such as `OUT_OF_STOCK`, `details`, `requestId`);
  no answer at all throws `NetworkError`. `isApiError(e, "PROMO_INVALID")` narrows.
- **Sessions**: an expired access token is renewed once and the call repeated. Concurrent calls share
  one renewal, also across browser tabs (Web Locks). Being offline never signs anyone out; only the
  API refusing the session does (`session.onChange` reports `"signedOut"`).
- **Checkout** takes an idempotency key: make one per checkout attempt and reuse it on retry, so a
  lost response never places a second order. Keep the returned `accessToken` with a guest's order.
- **Images** go straight to the media provider: `business(id).uploadImage(file, type)` → `products.setImages`.

## The contract

Every route, with its inputs and answers, is in `src/contracts.ts`, generated from the API's services
and validation schemas (`npm run contracts` in `platform/api`). Calls are typed from it: a wrong path,
missing parameter, body or header does not compile. The API's tests fail while this file is stale or
misses a route.

## Tests

`npm run ci`: compile-time contract checks (`tests/typing.check.ts`), then end-to-end tests that start
the real API on a fresh `commerce_sdk_test` database and go through it like the apps do. The run fails
if any API route was never called through the SDK (set `SDK_SKIP_ROUTE_COVERAGE=1` when running a
single file). Needs the API's dependencies installed (`npm ci` in `platform/api`) and PostgreSQL.
