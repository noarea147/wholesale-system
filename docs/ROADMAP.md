# Commerce Platform — Roadmap

Multi-business commerce platform (B2C + wholesale) with local-store order routing.
Rebuilt from the `gazprom-*` prototype: we keep the domain ideas, not the code.

## Architecture decisions

| Decision | Choice | Why |
|---|---|---|
| Shape | Modular monolith + one worker process | One deployable, clear module boundaries. Split a module out only when it has its own scaling or failure profile. |
| Layers | `routes → controller → service → repository → db` | Controller: HTTP only. Service: business rules. Repository: queries only. |
| Language | TypeScript (strict) | Types catch contract drift between layers and apps. |
| Database | PostgreSQL + Prisma | Transactions for stock/money/order state; relational integrity. |
| Jobs | A polling worker using `FOR UPDATE SKIP LOCKED` (Phase 5) | Safe with several workers, no queue product needed. Revisit (pg-boss/BullMQ) only if job types multiply. |
| Money | Integer minor units + ISO currency per business | No float rounding. TND has 3 decimals, EUR 2. |
| Auth | Short-lived JWT access (15 min) + rotating opaque refresh token (hashed in DB, reuse detection) | Revocable sessions, no 180-day bearer tokens. |
| Validation | zod at the controller edge, typed DTOs inward | Nothing unvalidated reaches a service. |
| Errors | Typed `AppError`s, one error middleware, one response envelope | Real HTTP status codes; internals never leak. |

### When something becomes a separate service
- **Worker** (Phase 5, same codebase, separate process): dispatch timeouts and push notifications. (Emails are still sent by the API right after commit.)
- **Realtime gateway**: only if socket load needs its own scaling. Until then it lives in the API process.
- Nothing else is split until there is a measured reason.

## Response envelope

```json
{ "data": { ... } }                                       // success
{ "data": [ ... ], "meta": { "nextCursor": "..." } }      // lists
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }
```

## Phases

### Phase 0 — Foundation ✅
Repo, strict TS, env validation, logger with request IDs, error model, Prisma, health check, tests against a real database.

### Phase 1 — Identity & access ✅
- Users (customers and staff share one account type), platform role `USER | ADMIN`.
- Register / login / logout / refresh with rotation and token-reuse detection.
- Email verification + password reset: random tokens, SHA-256 hashed at rest, expiry, single use, all sessions revoked on reset.
- Rate limiting on auth endpoints, no account enumeration.
- Businesses (tenants) + memberships `OWNER | MANAGER | STAFF`; `requireBusinessRole` guard.
- Profile update with an explicit field allowlist (fixes the old role-escalation hole).

### Phase 2 — Catalog + retail/wholesale pricing ✅
- Categories (two levels), products, variants (SKU unique per business, options, retail price, compare-at price), statuses `DRAFT | ACTIVE | ARCHIVED`, https image URLs, cursor pagination, name/SKU search.
- **One catalog, two audiences.** Price lists hold quantity tiers per variant; a `BusinessCustomer` links a user to a business and optionally to a price list.
- `resolveUnitPrice` (pure) is the only pricing rule: highest reached tier applies, below the first tier → retail, **never above retail**. Checkout must call it.
- Public shop at `/shops/:slug` with optional auth: retail for everyone, tiers for the signed-in wholesale customer of *that* shop. Personalised responses are `Cache-Control: private, no-store`.
- Tenant tables use composite foreign keys `(business_id, id)`, so the database rejects cross-business links. CHECK constraints reject negative prices and zero-quantity tiers.
- Deferred: signed direct uploads (Phase 8, with the dashboard) and Postgres full-text search (when catalogs outgrow `ILIKE`).

### Phase 3 — Locations & inventory ✅
- Locations of type `WAREHOUSE` or `POINT_OF_SALE`, each with its own stock. Points of sale must have coordinates (enforced in code and by a CHECK constraint). `sellsOnline` decides whether a location's stock counts for the online shop.
- Owners and managers reach every location; STAFF only the locations they are assigned to (`/locations/:id/members`).
- `StockLevel (onHand, reserved)` per location and variant; `available = onHand − reserved`.
- `StockLedger` is the only way stock changes: each operation is one conditional SQL update plus one append-only `StockMovement` row, in the same transaction. Lines are processed in variant order (no deadlocks).
- Receipts (staff at their location), stock counts / write-offs (managers), transfers `IN_TRANSIT → RECEIVED | CANCELLED` (stock leaves on dispatch, lands on receipt, returns on cancel; the destination's staff confirm receipt).
- `reserve`, `release`, `consumeReserved` are ready for Phase 4 orders.
- Database guarantees: no negative stock, reserved never above on-hand, ledger cannot be edited or deleted.
- Storefront shows `inStock` per variant (never quantities).
- Deferred to Phase 5 (they belong to dispatch): opening hours and delivery radius.

### Phase 4 — Checkout & orders (cash on delivery / pay at pickup) ✅
- **No server cart.** The client keeps the basket; `POST /shops/:slug/checkout/quote` prices it and `POST /shops/:slug/checkout` places it. Both run the same plan from the database (prices via `resolveUnitPrice`, flat delivery fee with optional free-delivery threshold, stock check), so client-sent prices are impossible.
- **Fulfilment:** `DELIVERY` → cash on delivery from the nearest active, online-selling location that has *every* line; `PICKUP` → pay at the chosen point of sale. Orders are never split.
- **Guest checkout** like the old system (name + phone, optional email). Guests get an order link token (HMAC of the order ID) to track or cancel; signed-in users also see `/me/orders` and join the shop's customer list on first order. Blocked customers cannot order.
- **One transaction per order:** stock reservation, sequential per-shop order number, line snapshots (name, SKU, unit and retail price), first history event. If another order took the stock between planning and reserving, checkout re-plans (up to 3 times), possibly at the next-nearest location.
- **Idempotency-Key required:** a retry returns the same order and link; the same key with a different basket is refused. `expectedTotal` refuses to charge a total the customer did not see.
- **Lifecycle** (`order-state.ts`): `PENDING → CONFIRMED → READY_FOR_PICKUP | OUT_FOR_DELIVERY → COMPLETED`, or `CANCELLED`. Cancel releases stock, complete turns the reservation into a sale and marks the cash as paid. Customers may cancel only while pending; staff must give a reason, which the customer sees. Staff notes stay internal.
- **Database guarantees:** total = subtotal + delivery fee; line total = unit price × quantity; payment method matches fulfilment; completed ⇒ paid; amounts and terms immutable after checkout; lines and history append-only.
- Prices are tax-inclusive; a VAT breakdown arrives with invoices (Phase 7).

### Phase 5 — Dispatch & notifications ✅
- **Per-business setting** `orderConfirmationMinutes` (default 5) and `timezone`; per-location `openingHours` (weekly, DST-safe) and `deliveryRadiusKm`.
- **Deadline = N minutes of the location's opening time**, so night orders wait for the morning instead of timing out.
- **Worker** (`npm run worker`, same codebase): re-routes PENDING delivery orders whose deadline passed to the next nearest *untried* location that has everything, is ever open and reaches the address; reservation moves with the order. When none is left — or for pickup orders (the customer chose the shop) — the order is **escalated** to managers. Each location is tried once: no loops. Orders are claimed with `FOR UPDATE SKIP LOCKED`, so parallel workers never double-move.
- **Staff `reject`** (delivery only, reason required) re-routes immediately; **manager `reassign`** sends a pending order to any location with stock (resolves escalations).
- **Notifications** are written in the same transaction as the change (inbox `GET /me/notifications`), announced via Postgres `LISTEN/NOTIFY`, and pushed to the owner's Socket.io room (token-authenticated, never broadcast). The worker delivers Expo pushes with exponential backoff and drops uninstalled devices.
- Who is told: new order → owners, managers and staff of that location; re-route / escalation → owners and managers; status changes → the signed-in customer.
- Raw SQL compares times through `utc()` — the dev database runs in Africa/Tunis and a naïve `timestamptz` comparison was shifting deadlines by an hour.
- Not yet: guest status updates by SMS/email (guests follow their order link), manual "pause location".

## Path to production (from here on, one step at a time)

### Step 6 — Accounts & operations essentials ✅
- **Invitations are the only way into a business** (direct "add member" removed: it attached people without consent and revealed which emails have accounts). One open invitation per address (partial unique index); resend replaces, revoke kills; 7-day expiry; only the invited address can accept, which also verifies it.
- **Email outbox:** every email is written in the transaction that causes it, sent right after commit, retried by the worker (1, 2, 4, 8 min; 5 attempts). Content is erased once final, so the database never holds a usable verification/reset link.
- **Order emails** to the contact address (guests included) when the shop confirms, readies, dispatches, completes or cancels — with the tracking link and the cancel reason.
- **Email change** (password + confirmation from the new mailbox; all sessions end; the old address is told). **Account deletion** (password; refused while sole owner; personal data erased, anonymous husk keeps history valid; email reusable).
- **Audit log** (append-only, same transaction as the change): invitations, joins/role changes/removals, business settings, customer price list/blocking, price-list tiers, location staff, account deletion, all admin actions. Owners read theirs at `/businesses/:id/audit-log`.
- **Platform admin** (`/admin`): search businesses and users, suspend/restore with a mandatory reason, 30-day stats per currency, global audit log. Cannot moderate itself or other admins. Admin rights only via `npm run admin:grant -- <email> [--revoke]` (shell access required).
- Container simplified: one `bindRepositories()` and one transaction runner for all services.

### Step 7 — Wholesale & growth ✅
- **Trade-account applications:** a signed-in, verified customer applies (company, tax ID, phone); managers are notified and approve (assigning a price list, recording company details for invoices) or reject with a reason; the applicant is emailed and notified. One pending application per customer and shop (partial unique index); a decision is final.
- **Minimums:** `minOrderQuantity` per variant (everyone), `minOrderAmount` per price list (wholesale orders, goods after discount). Checked at quote and checkout.
- **Promo codes:** percent or fixed, optional minimum spend, validity window, total cap, once-per-customer (requires an account). Redemption is taken under the promotion's row lock inside the checkout transaction; cancelling returns it. Money terms are fixed once created. The database enforces `total = subtotal − discount + delivery`, `0 ≤ discount ≤ subtotal` and the cap.
- **Referral codes (old "checkout points") pay money:** commission in basis points of goods after discount (delivery excluded), **frozen on the order at checkout**, **earned only when the order completes**. Optional point of sale: delivery orders with the code go there when it can serve them. Self-referral refused. Partners see balances at `/me/referrals`; managers record payouts (never above the balance, serialised per code). Append-only ledger, one commission per order (partial unique index).
- **Invoices (standard):** issued inside the completing transaction; numbered per business and calendar year with no gaps (`2026-000001`); seller legal name + tax ID; buyer company + tax ID for trade customers; tax-inclusive prices with VAT extracted per line and summarised per rate (19% default, per-product overrides); discount spread proportionally; delivery as its own line; invoice total asserted equal to the order total. VAT rates are frozen at checkout. Stored as an append-only snapshot, rendered to PDF on demand for managers, the signed-in customer, and the guest order link.
- Not included: Tunisian stamp duty (timbre fiscal). Credit notes: see Step 12.

### Step 8 — Media & data ✅
**8a · Media ✅**
- `MediaStorage` interface with two drivers: **Cloudinary** (active) and **S3-compatible** (AWS S3, Cloudflare R2, MinIO, Backblaze). `MEDIA_DRIVER` picks where new uploads go; every upload records its provider, so switching never breaks existing images.
- Direct-to-provider uploads: the API issues a 15-minute signed permission for exactly one key (Cloudinary: signed `public_id`, formats limited to JPEG/PNG/WebP/AVIF, no overwrite; S3: presigned PUT bound to key and content type), then verifies at the provider what actually arrived (≤ 10 MB, real image type) — otherwise deleted and REJECTED.
- Product images reference READY uploads of the same business (composite foreign key); arbitrary links are refused. Cloudinary URLs use `f_auto,q_auto` plus a 400px thumbnail.
- Worker cleanup: abandoned uploads expire; images used by no product are deleted at their provider after 24 h. Attaching locks the upload (`FOR SHARE`) so cleanup can never delete an image mid-attach.
- Fixed on the way: empty `KEY=` values in `.env` (e.g. `S3_ENDPOINT=`) made the server refuse to boot; they now mean "not set".

- Test-only `MEDIA_DRIVER=cloudinary-unsigned` (old `gazprom` preset, folder `gazprom`): verified live against the real `gazprom-images` account. Refused in production; cleanup never claims files it cannot delete.

**8b · CSV catalog import/export ✅**
- `GET /businesses/:id/catalog/export.csv`, `POST /businesses/:id/catalog/import[?dryRun=true]` (text/csv, ≤ 2 MB, ≤ 5,000 rows). One row per variant; prices as human decimals (`45.000`) parsed exactly as text.
- All-or-nothing: every problem reported at once with row and column; categories and SKU ownership checked before writing; one transaction; the ACTIVE-needs-an-active-variant rule enforced. Creates/updates only — nothing is deleted.
- Spreadsheet formula injection neutralised on export and reversed on import, so export → import → export is byte-identical.
- Bulk jobs get a long transaction timeout (Prisma's 5 s default made a 5,000-row import fail; it takes ~14 s).

**8c · Legacy migration tool ✅** — `npm run migrate:legacy -- --mongo-url … --mongo-db … --business <slug> [--dry-run]`
- Reads the old MongoDB (never writes to it) and migrates into one business in a single transaction: categories; products (old volumes → variants, PUBLISHED/DRAFT/DELETED → ACTIVE/DRAFT/ARCHIVED); points of sale → locations; customers **with their old passwords** (bcrypt verified, upgraded to argon2id at next login); checkout points → referral codes (0 % until a rate is set); Cloudinary images → verified uploads.
- Re-runnable (natural keys, existing accounts never overwritten); the dry run executes the same transaction and rolls back.
- Report lists what was skipped and why, old point-of-sale operators to **invite** as staff, and what is deliberately not migrated (old orders, old admin accounts, checkout-point "points").
- Tested against a real MongoDB with documents shaped like the old models.

### Step 9 — Operations hardening ✅
- ✅ **Tenant-isolation sweep:** every `/businesses/:businessId/…` route is discovered from the source and called as a member of another business; all must refuse (73 routes today, new ones covered automatically). Removing one guard makes it fail.
- ✅ **Health:** `/health/live` (process) and `/health/ready` (database + every shipped migration applied); before rate limiting, not logged.
- ✅ **Container:** multi-stage Dockerfile (non-root, health check; one image = API, worker, migration job), `docker-compose.yml` (postgres → migrate → api + worker), `api/.env.production.example`. Prisma CLI is a runtime dependency so the image can migrate. Build replayed natively and run in production mode; the Docker build itself is verified by CI.
- ✅ **CI** (`.github/workflows/api.yml`): PostgreSQL in a non-UTC time zone + MongoDB services; typecheck, all tests, build, runtime-dependency audit; Docker image build and smoke test. Tests run from the committed `.env.test.example`.
- ✅ **Runbook** (`docs/OPERATIONS.md`): deploy, health, configuration, backups (restore drill done: identical migrations, tables, triggers and CHECK constraints), secret rotation, admins, legacy migration.
- ✅ `csv-parse` upgraded past an advisory (we did not use the affected option). Known: `deepmerge-ts` via Prisma 6 CLI → Prisma 7 + Node ≥ 20.19 upgrade.
- ✅ **Error tracking** (Sentry, optional): unexpected errors from API, worker and crashes, with request ID and route pattern; no bodies, headers, cookies or IPs; token query parameters redacted (verified on the real SDK's outgoing event).
- ✅ **Metrics** (`/metrics`, Prometheus, token-protected): request rate/latency by route pattern, outbox/push/dispatch backlog gauges; suggested alerts in the runbook.
- ✅ **Load test** (`npm run load:test`): catalogue, product, quote, checkout, flash sale and login under 50 concurrent clients, followed by a database audit (no lost or duplicate orders, gap-free numbers, exact stock, no oversell). Results in the runbook.
- ✅ **Security review** (`docs/SECURITY.md`): 4 findings fixed and tested (tokens in access logs, per-account brute-force limits, `no-store` caching, configurable proxy depth); checklist and accepted risks recorded.

### Step 10 — Apps ✅
- ✅ **10a Typed API client** (`platform/sdk`, no runtime dependencies; browser, SSR, React Native).
  - The API's contract (`api/src/contracts.ts`) is derived from the services and zod schemas, and lists every
    route in an `Endpoints` table. A generator (`npm run contracts`) expands it into plain types for the SDK;
    the API suite fails if the copy is stale or the table misses/invents a route (122 routes).
  - SDK calls are typed by route key: a wrong path, parameter, body, header or response kind does not compile
    (checked by `sdk/tests/typing.check.ts`).
  - Sessions: web = httpOnly cookie, mobile = secure token store; one renewal shared by concurrent calls and
    across tabs (Web Locks); offline never signs out.
  - End-to-end tests start the real API and run the shop, order desk, wholesale, dispatch, team, catalog,
    stock, account and admin journeys through the SDK; the run fails if any route was never called.
  - Found and fixed on the way: metrics/error-report route labels contained business IDs for tenant
    routes (Express `baseUrl` holds the real path → explicit mount patterns); a refresh retried after a lost
    response signed the user out (→ 30 s retry grace, see SECURITY.md); `JsonValue`/`unknown` fields in
    responses got precise types (notification links, opening hours); promotion dates must be ISO 8601 with
    a time zone.
- ✅ **10b Web shop** (`platform/web`, Next.js 16, French/English, no locale in URLs): catalogue with categories and
  search (server-rendered), product page with options and trade prices, cart shared across tabs, checkout with
  delivery (map pin, "use my location") or pickup, live quote, promo and referral codes, idempotent ordering
  with expected total; order tracking for guests (link) and accounts; sign-up/in, email verification, password
  reset, email change, invitations; account pages (profile, security, orders, invoices, notifications,
  referral earnings, trade applications); terms and privacy pages.
- ✅ **10c Business dashboard** (same app): live order desk (socket alerts, countdowns, escalations, pass on,
  reassign), products (options, images, publish/archive, CSV import with dry run and export), categories, stock
  per location (receive, count), movements, transfers, stores (map pin, opening hours, staff), trade customers
  and applications, price lists with quantity breaks, promo codes, partners with payouts, invoices, team and
  roles, settings, activity log; platform admin. Navigation follows the role.
- ✅ **10d Seller app** (`platform/seller`, Expo SDK 58): sign-in, business picker, order desk (to confirm / in
  progress / done), order detail with the next step, call, map, pass on, cancel; live updates and push
  notifications (Expo), opened on tap; French/English from the phone.
- Security and quality: strict CSP with a per-request nonce, `no-referrer`, no framing, safe post-login
  redirects; every page has a title; browser tests fail on any console error or CSP violation (they caught a
  missing `now` for relative times); a translation check keeps French complete.
- Found and fixed on the way: product images had no upload IDs (could not be reordered/removed); stock
  movements had no names; emails and notifications were English-only → each recipient now gets their own
  language (users' and orders' `locale`, `DEFAULT_LOCALE`).

### Step 11 — Launch (ready; operator items open)
- ✅ Web Docker image (standalone, runtime configuration) and compose service; CI jobs for the web (browser
  tests) and the seller app (types, unit tests, Expo checks, real bundles).
- ✅ Demo shop seeder for staging and demos (`sdk`: `npm run seed:demo`).
- ✅ Go-live checklist: [`docs/LAUNCH.md`](LAUNCH.md) — infrastructure, secrets, legal review, staging rehearsal,
  monitoring, day one.
- ⏳ Operator items (secrets, domains, store accounts, legal review): see LAUNCH.md.

### Step 12 — Closing the gaps ✅
- **Documents in the business's language** (French/English), embedded Unicode font (DejaVu Sans).
- **Order amendments** (quantities of open orders; grow before preparation if stock allows, shrink after),
  enforced by the database, recorded, customer emailed; promo re-applied to the new basket.
- **Returns and credit notes**: partial or full, restock or write off, delivery refundable once, exact
  cumulative rounding, commission reversal, customer and guest PDF.
- **Sales report** (from invoices and credit notes, days in the business's time zone, by store, best
  sellers, outcomes) and **low-stock alerts** (reorder level per item, alert per store, worker job).
- **Routing messages** written in each reader's language.
- **Contact form** per shop (to owners and managers, Reply-To the customer).
- **Saved addresses** (address book, default filled in at checkout, "save this address").
- **Vehicle finder** replacing the old scraped oil guide: each business imports its own fitment
  spreadsheet (make, model, engine, years, SKU, note); customers pick their vehicle and see what fits.
- **Shop directory and sitemaps**; **web error tracking** (Sentry, optional); **shared rate limits**
  (PostgreSQL) for running several API instances.
- **Arabic** everywhere people read: web (right to left), seller app, emails, notifications. Documents
  stay French/English.
- Browser tests added for all of it plus promo codes, transfers and platform administration; found and
  fixed on the way: the checkout map's tiles were blocked by OpenStreetMap (no referrer sent).
- Deliberately **not built**: online card payment (cash only by decision), platform subscriptions
  (needs a pricing model), custom domains per shop (depends on hosting).
