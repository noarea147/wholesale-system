# Operations runbook

Everything here was run for real at least once (see the notes); commands are copy-pasteable.

## Architecture in production

| Process | Command (same image) | Scale |
|---|---|---|
| API (HTTP + realtime socket) | `node dist/server.js` (default) | 1+ instances behind a load balancer |
| Worker (dispatch timeouts, push, email retries, media cleanup) | `node dist/worker.js` | 1+ (work is claimed with `FOR UPDATE SKIP LOCKED`) |
| Migrations | `npx prisma migrate deploy` | once per release, **before** API and worker |

PostgreSQL 16 is the only stateful dependency. Images live at the media provider (Cloudinary/S3).

> Running more than one API instance: set `RATE_LIMIT_STORE=postgres` (the production template does) so
> the sign-in, password-reset, checkout and contact limits are shared by every instance. The broad
> per-IP flood limit stays in memory on purpose (cheap, per instance). The worker deletes expired rows.

## Deploying a release

```bash
# Build (CI builds the same image on every push: .github/workflows/api.yml)
docker build -t commerce-api:<version> api/

# 1. migrate (fails fast, no traffic yet)
docker run --rm --env-file api/.env.production -e DATABASE_URL=… commerce-api:<version> npx prisma migrate deploy
# 2. roll out API and worker
# 3. traffic only after GET /health/ready answers 200
```

- `GET /health/live` — process is up (use for restarts).
- `GET /health/ready` — database reachable **and every migration in this image applied** (use for traffic).
  A new image against an old schema reports `"migrations": "pending"` with the list, and stays out of rotation.

Locally, the whole stack: `POSTGRES_PASSWORD=… docker compose up -d --build` from `platform/`
(settings in `api/.env.production`, template `api/.env.production.example`).

*Verified:* the Dockerfile steps were replayed natively (clean `npm ci` → generate → build →
`npm prune --omit=dev`), then migrations, API and worker ran from the pruned tree in production mode
against an empty database. The Docker image itself is built and smoke-tested by CI (this Mac's
macOS 12 cannot run the installed Docker Desktop).

## Configuration

`loadEnv()` validates everything at startup and refuses to boot with a readable list of problems.
Production refuses console mail/push drivers and the test-only `cloudinary-unsigned` media driver.

Prisma Client also reads a `.env` file from the working directory for any variable not already set.
The image never contains one (`.dockerignore`); outside Docker, do not leave a development `.env`
next to a production process — the boot check above catches the dangerous settings, not all of them.

## Backups and restore

```bash
# Backup (custom format: compressed, restorable table by table)
pg_dump --format=custom --no-owner --file=commerce-$(date +%F).dump "$DATABASE_URL"

# Restore into a NEW database, check it, then switch the application over
createdb commerce_restored
pg_restore --no-owner --exit-on-error -d commerce_restored commerce-YYYY-MM-DD.dump
```

- Schedule a daily backup, keep 7 daily + 4 weekly + 12 monthly, store off-site, encrypted.
- **Test a restore every month** (a backup that was never restored is a hope, not a backup).
- After restoring, `GET /health/ready` against the restored database must report `migrations: ok`.

*Verified:* a dump of the dev database restored into a fresh database with identical migrations (9),
tables (34), protective triggers (8 — append-only ledgers, frozen order amounts) and CHECK constraints (45).

## Secrets rotation

| Secret | How | Effect |
|---|---|---|
| `JWT_ACCESS_SECRET` | change, restart API + worker | all access tokens invalid (clients refresh); **guest order links change** (they are derived from it) — resend links if needed |
| SMTP password | change at provider, update env, restart | queued emails retry automatically |
| Cloudinary / S3 keys | create new key, deploy, then revoke the old one | no downtime |
| Database password | add new password, deploy, remove old | — |

Refresh tokens are stored hashed; to sign everyone out, revoke all sessions:
`UPDATE sessions SET revoked_at = now() AT TIME ZONE 'UTC' WHERE revoked_at IS NULL;`

## Platform administrators

```bash
docker run --rm --env-file … commerce-api:<version> node dist/scripts/grant-admin.js someone@example.com
docker run --rm --env-file … commerce-api:<version> node dist/scripts/grant-admin.js someone@example.com --revoke
```
Every grant/revoke is in the audit log (`admin.granted_via_cli`). Use the command for the **first** admin;
after that, admins manage admin rights in the console (`/admin` → Users → a person → Make admin).

The console (`/admin`) covers: figures and what needs attention; businesses (details, suspend/restore, open
the business's dashboard with support access); users (details, suspend/restore, sign out everywhere, verify
email, send a password reset, admin rights); every order on the platform; the email queue (retry waiting
emails); the audit log. Every action asks for a reason and is recorded with the admin's name.

## Migrating the old Gazprom data

See `api/README.md` → "Migrating the old Gazprom data". Always `--dry-run` first.

## Web app

`docker compose` builds `web/Dockerfile` (context `platform/`) and starts it on `WEB_PORT` (3000). It reads
its settings at runtime from `web/.env.production` (template `web/.env.production.example`): one image for
every environment. The container's health check fetches `/login`. Put it behind the same TLS proxy as the
API; the API's `CORS_ORIGINS` and `APP_URL` must name the web app's public address.

- `SITE_URL`: the web app's public address. `/robots.txt` points to `/sitemap.xml`, an index of one
  sitemap for the platform's pages and one per active shop (its home, contact page and products).
- `SENTRY_DSN` / `SENTRY_ENVIRONMENT` (optional): browser and server errors to Sentry. Automatic collection
  is off; URLs are scrubbed of tokens; the CSP allows only the DSN's host.
- The checkout map uses OpenStreetMap tiles, which require a referrer: tiles are requested with
  `strict-origin` (the site's origin only). For heavy traffic, switch to a commercial tile provider
  (OSM's tile policy forbids heavy use).

## Languages

People are written to in their language (French, English or Arabic): accounts take it from the browser
or phone at sign-up and change it in their profile or with the language switcher; a guest order keeps the
language it was placed in. `DEFAULT_LOCALE` (API, default `fr`) applies when a request names no supported
language. Arabic pages and the seller app read right to left; numbers keep Western digits.

Invoices and credit notes are printed in the business's **document language** (Settings → Invoices:
French or English; an Arabic-speaking owner starts with French). The PDFs embed DejaVu Sans, so names in
any script print correctly. The order history (routing notes) is written in the same language.

## Seller app

Built and published with EAS (see `seller/README.md`); the API address is fixed at build time
(`EXPO_PUBLIC_API_URL`), so staging and production are separate builds. Pushes go through Expo:
`PUSH_DRIVER=expo` and `EXPO_ACCESS_TOKEN` on the API and worker.

## Demo data

`cd sdk && npm run seed:demo -- --api <url> --email <verified account> --password <…>` creates a complete
demo shop through the API (stores, products, stock, promo code, price list). For staging and demos only.

## Monitoring

**Error tracking.** Set `SENTRY_DSN` (and `RELEASE`, e.g. the git SHA) on the API and the worker.
Only unexpected errors are reported (never 4xx), with request ID, method, route pattern and user ID.
Nothing else leaves the server: no request bodies, headers, cookies or IPs; token-like query parameters
are redacted. Empty `SENTRY_DSN` = reporting off.

**Metrics.** Set `METRICS_TOKEN` (≥ 32 chars) to enable `GET /metrics` (Prometheus format); the scraper
sends `Authorization: Bearer <token>`. Without the token the endpoint answers 404.

| Metric | Suggested alert |
|---|---|
| `http_requests_total{status="5xx"}` | rate > 1 % of requests for 5 min |
| `http_request_duration_seconds` | p99 > 1 s for 10 min |
| `outbox_oldest_pending_email_seconds` | > 600 (worker stopped or mail provider down) |
| `outbox_emails_failed`, `push_notifications_failed` | increases (look at the worker log) |
| `orders_overdue_for_confirmation` | > 0 for 5 min (worker not re-routing) |
| `orders_escalated` | > 0 (a manager must handle these orders) |
| `/health/ready` | not 200 for 1 min |

## Capacity (load test)

`npm run load:test -- <api url> <database url>` seeds a shop through the API, runs each scenario with
50 concurrent clients (random client IPs, so per-IP limits behave as in real traffic), then audits the
database. Use a **dedicated, disposable** database.

Measured 2026-10-19: one API process (production build) on a 4-core iMac, with PostgreSQL and the load
generator on the same machine — a pessimistic setup.

| Scenario | Throughput | p50 | p99 |
|---|---|---|---|
| Catalogue page (20 products) | ~400 req/s | 120 ms | 220 ms |
| Product page | ~780 req/s | 61 ms | 130 ms |
| Checkout quote | ~890 req/s | 54 ms | 110 ms |
| Checkout (orders placed, one shop) | ~100 orders/s | 460 ms | 770 ms |
| Flash sale: 1000 buyers, 300 units | 250 req/s | 100 ms | 590 ms |
| Login (argon2id, 10 clients) | ~22 req/s | 450 ms | 640 ms |

Correctness audit after the run (all passed): every successful checkout is exactly one order; order numbers
1…1300 without gaps or duplicates; reserved stock equals ordered units; the flash sale sold exactly
300 units and refused the other 700 with `OUT_OF_STOCK`; zero 5xx, zero errors in the API log.

Notes:
- Orders of **one** shop are placed one at a time (the order-number counter row is locked for the
  transaction), ~10 ms each → ~100 orders/s, i.e. ~360,000 orders/hour per shop. Different shops
  do not wait for each other.
- Login is deliberately slow (argon2id); its cost is per CPU core. The per-IP and per-account limits
  keep it from being used to exhaust the CPU.
- First scaling steps if needed: more API instances behind the load balancer (with
  `RATE_LIMIT_STORE=postgres`), then a CDN in front of the public catalogue (`max-age=60`).

## Known follow-ups

- `deepmerge-ts` advisory comes from the Prisma 6 CLI (used only to run migrations). Fixed by Prisma 7,
  which also requires Node ≥ 20.19 — plan the upgrade together.

## Background jobs (worker)

Each tick: re-route overdue orders, low-stock alerts (an item at or below its reorder level alerts that
location's team once, and again only after it recovered), push delivery, email retries, expired
rate-limit rows. All are safe to run on several workers at once.
