# Commerce platform

Online shops for businesses that also sell in their own stores: one catalogue with retail and trade
(wholesale) prices, stock per store and warehouse, delivery orders routed to the nearest store, cash on
delivery or payment at pickup, automatic invoices. French and English.

| Part | What it is | Stack |
|---|---|---|
| [`api/`](api/README.md) | The only place with business rules and data. REST + realtime socket, background worker. | Node 22, Express 5, PostgreSQL 16, Prisma |
| [`sdk/`](sdk/README.md) | Typed client generated from the API's contract, used by both apps. | TypeScript, no dependencies |
| [`web/`](web/README.md) | Shops for customers, accounts, the business dashboard, platform admin. | Next.js 16, React 19, Tailwind 4 |
| [`seller/`](seller/README.md) | Phone app for store staff: order desk with push notifications. | Expo SDK 58 (React Native) |

Documentation: [roadmap](docs/ROADMAP.md) · [operations runbook](docs/OPERATIONS.md) ·
[security review](docs/SECURITY.md) · [launch checklist](docs/LAUNCH.md).

## Run it locally

Needs Node 22 (20.19+), PostgreSQL 16, and for the phone app Expo tooling.

```bash
# API (http://localhost:4100) and worker
cd api && cp .env.example .env && npm install && npm run db:migrate
npm run dev            # one terminal
npm run dev:worker     # another

# Web (http://localhost:3100)
cd web && cp .env.example .env.local && npm install && npm run dev

# A demo shop to click through (after signing up on the web app and verifying the email)
cd sdk && npm install && npm run seed:demo -- --api http://localhost:4100 --email you@example.com --password '…'

# Phone app
cd seller && npm install && EXPO_PUBLIC_API_URL=http://<LAN IP>:4100 npx expo start
```

Production-like stack in Docker: `POSTGRES_PASSWORD=… docker compose up -d --build` (see the runbook).

## Tests

| | Command | What it proves |
|---|---|---|
| API | `cd api && npm run ci` | Typecheck, ~400 tests against PostgreSQL (races, money, tenant isolation on every route, security findings), build |
| SDK | `cd sdk && npm run ci` | Compile-time contract checks; the real API driven through the SDK; every route called at least once |
| Web | `cd web && npm run typecheck && npm run e2e` | Translations complete; browser tests (Chrome, desktop and phone) against the real API and a production build |
| Seller | `cd seller && npm run typecheck && npm test && npm run bundle` | Types, order-desk rules, real Android/iOS bundles |

CI (`.github/workflows/platform.yml`) runs all of them plus the Docker image builds.

## How the code is organised

API: `routes → controller (validates with zod) → service (rules, transactions) → repository (queries) → DTO`.
Everything a client can call is listed in `api/src/contracts.ts`; changing an endpoint means updating that
table and running `npm run contracts` — the tests refuse to pass until the SDK copy matches.
