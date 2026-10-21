# Launch checklist

What must be true before real customers use the platform. Items marked **(you)** need an account,
a secret or a decision from the operator; everything else is in the code and verified by CI.

## 1. Infrastructure

- [ ] **(you)** A server or container host with Docker, and a managed (or backed-up) PostgreSQL 16.
- [ ] **(you)** Domains with TLS: e.g. `shop.example.com` (web) and `api.example.com` (API).
      Same parent domain for both, so the sign-in cookie works (`SameSite=Strict`).
- [ ] Reverse proxy / load balancer in front: set `TRUST_PROXY_HOPS` to the number of proxies.
- [ ] `docker compose up -d --build` with `api/.env.production` and `web/.env.production` filled from the
      templates. Migrations run first; `/health/ready` must answer 200 before traffic is sent.
- [ ] Backups: nightly `pg_dump` (see OPERATIONS.md) **and one restore drill on the real host**.

## 2. Secrets and accounts **(you)**

| Setting | Where | Why |
|---|---|---|
| `JWT_ACCESS_SECRET` | api | Signs sessions. ≥ 48 random bytes, never reused across environments. |
| `POSTGRES_PASSWORD` | compose | Database. |
| `SMTP_*`, `MAIL_FROM` | api | Verification, password reset, order emails. Set SPF, DKIM and DMARC for the sending domain or emails land in spam. |
| `CLOUDINARY_API_KEY` / `_SECRET` (or `S3_*`) | api | Product images. Without them, shops work but cannot upload photos. Add the upload origin to the web's `MEDIA_UPLOAD_ORIGINS`. |
| `EXPO_ACCESS_TOKEN`, `PUSH_DRIVER=expo` | api | Push notifications to the seller app. |
| `EAS_PROJECT_ID`, FCM service account, Apple developer account | seller build | Publishing the phone app with push. |
| `SENTRY_DSN` (optional) | api, web | Error reports (the web app also reports browser errors). |
| `SITE_URL` | web | Public address for the sitemap. |
| `RATE_LIMIT_STORE=postgres` | api | Already in the production template; required as soon as there are 2+ API instances. |
| `METRICS_TOKEN` (optional) | api | Prometheus scraping. |
| Old Gazprom MongoDB access | migration | Only if the old customers and catalogue are moved over (`npm run migrate:legacy`, dry run first). |

The test-only `MEDIA_DRIVER=cloudinary-unsigned` is refused in production; disable the old `gazprom`
unsigned upload preset in Cloudinary and delete its two test images once real keys are in place.

## 3. Content and legal **(you)**

- [ ] `OPERATOR_NAME`, `CONTACT_EMAIL`, `PLATFORM_NAME` on the web app.
- [ ] **Have a lawyer review `/legal/terms` and `/legal/privacy`** (texts in `web/messages/*.json`,
      `legal.*`). They describe what the system really does (data, sharing, retention, cookies) but are
      not legal advice. Check local requirements (Tunisia: INPDP declaration for personal data processing).
- [ ] Each business fills Settings → Invoices (legal name, tax ID, address, VAT rate, invoice language)
      before its first completed order: invoices are numbered and cannot be edited afterwards.
- [ ] **(you)** Have a native speaker proofread the Arabic texts (`web/messages/ar.json`, the seller app's
      `src/lib/i18n.ts`, the API's email and notification texts) — they were written by machine.
- [ ] **(you)** Tunisian stamp duty (timbre fiscal) on invoices is not implemented: confirm with an
      accountant whether your shops need it.

## 4. Staging rehearsal

- [ ] Deploy to a staging copy with its own database and secrets.
- [ ] `npm run seed:demo` (in `sdk/`) against staging; walk through: sign up, verify email, order as a
      guest (delivery and pickup), confirm and complete it from the dashboard and from the seller app,
      receive the push, download the invoice, cancel an order, apply for a trade account, approve it.
- [ ] Also: change an order's quantities, return goods for a credit note (download it as the customer),
      open the sales report, set a reorder level and see the low-stock alert, import a vehicle list and
      use the finder, send a contact message, save an address.
- [ ] Check an email of each kind arrives (not in spam) in French, English and Arabic.
- [ ] Submit `https://<site>/sitemap.xml` in Google Search Console.
- [ ] Load test against staging: `npm run load:test` in `api/` (dedicated database only).

## 5. Monitoring and on-call

- [ ] Alerts from OPERATIONS.md → Monitoring: 5xx rate, p99 latency, email backlog, failed pushes,
      overdue/escalated orders, `/health/ready`.
- [ ] Someone receives the alerts and knows the runbook (deploy, roll back, restore, rotate secrets).
- [ ] Platform admin account: `npm run admin:grant -- <email>` on the server.

## 6. Day one

- [ ] Onboard the first business together: stores with map pins and opening hours (orders are routed by
      them), products and stock, team invitations, the seller app installed on store phones with
      notifications allowed.
- [ ] Watch the order desk and the metrics during the first days; escalated orders need a manager.
