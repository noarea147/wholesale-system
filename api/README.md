# API

Express 5 + TypeScript + PostgreSQL (Prisma). See [../docs/ROADMAP.md](../docs/ROADMAP.md) for phases and decisions.

## Run it

```bash
cp .env.example .env            # then set JWT_ACCESS_SECRET (command is in the file)
npm install
npm run db:migrate              # creates/updates the schema in DATABASE_URL
npm run dev                     # API + realtime socket on http://localhost:4100
npm run dev:worker              # background worker (order dispatch timeouts, push delivery)
npm test                        # uses .env.test → commerce_test database
TEST_LOG_LEVEL=error npm test   # same, but shows server-side errors
```

## Layout

```
src/
  config/env.ts          env parsed + validated once at startup (fails fast)
  lib/                   db, logger, errors, crypto, transaction runner — no business logic
  http/                  validation helper, request context accessors, Express type augmentation
  middleware/            request id, auth guards, rate limits, error handler
  modules/<name>/
    <name>.routes.ts       URL → guard(s) → controller method. Nothing else.
    <name>.controller.ts   parse input (zod) → call service → send response. No business rules.
    <name>.service.ts      business rules. Knows nothing about HTTP or Prisma.
    <name>.repository.ts   database queries only. No rules.
    <name>.schemas.ts      zod input schemas
    <name>.dto.ts          the exact shape returned to clients
  container.ts           wires everything together (the only place that does)
  app.ts / server.ts     HTTP app / process entry with graceful shutdown
```

## Rules of the codebase

1. **Validate at the edge.** Every `req.body` / `req.params` / `req.query` goes through `parse(schema, …)`. Schemas are `strictObject`, so unknown fields are rejected, not ignored.
2. **Never return a database row.** Map it through a `toXDto` function.
3. **Throw `AppError`s for expected failures.** Anything else becomes a logged 500 with a request ID; internals never reach the client.
4. **Multi-step writes go through `transaction(...)`.** If two requests can race, lock or use a conditional update, and write a test that races them.
5. **Tenant data is reached only through `/businesses/:businessId/...` behind `requireBusinessRole`.** Non-members get 404.
6. **Roles and account status come from the database on every request**, never from the token.
7. **Money is an integer in minor units** (from Phase 2 on).
8. **Raw SQL times go through `utc()`** (and `now() AT TIME ZONE 'UTC'`); never compare a `timestamp` column with `timestamptz`.
9. **Side effects (notifications) are written inside the transaction** that causes them; delivery happens after commit.
10. **Routers are mounted with `mount(app, pattern, router)`** (route patterns for metrics and error reports).
11. **A new or changed route updates the contract**: add it to `Endpoints` in `src/contracts.ts`, run
    `npm run contracts` (regenerates `platform/sdk/src/contracts.ts`), then add the SDK call. The test suite
    fails until the contract lists exactly the real routes and the SDK copy is current.

## Media (images)

Uploads go straight from the browser/app to the provider; the API only signs and verifies.

```
POST /businesses/:id/uploads            { purpose: "PRODUCT_IMAGE", contentType: "image/webp" }
  → { upload, instructions }            POST multipart (Cloudinary) or PUT raw file (S3) to instructions.url
POST /businesses/:id/uploads/:uploadId/complete   → verified at the provider → READY (url, thumbnailUrl)
PUT  /businesses/:id/products/:productId/images   { images: [{ uploadId, alt }] }
```

| Provider | Set |
|---|---|
| Cloudinary | `MEDIA_DRIVER=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| S3-compatible (AWS, R2, MinIO) | `MEDIA_DRIVER=s3`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL`, plus `S3_ENDPOINT`/`S3_REGION` for non-AWS |

**Switching provider:** change `MEDIA_DRIVER` and keep the previous provider's variables. Existing images keep
their URLs (each upload records its provider); new ones go to the new provider; the worker still cleans up unused
files wherever they live. Adding a provider = one class implementing `MediaStorage` + one line in `media-registry.ts`.

## Migrating the old Gazprom data

```bash
# 1. create the receiving business in the new platform (owner signs up, creates it), note its slug
# 2. always dry-run first and read the report
npm run migrate:legacy -- --mongo-url "mongodb://…" --mongo-db <old db> --business <slug> --dry-run
# 3. apply
npm run migrate:legacy -- --mongo-url "mongodb://…" --mongo-db <old db> --business <slug>
```

Old customers sign in with their old passwords. Old point-of-sale operators are listed in the report under
`invites`: send them invitations — nobody is added to a business without accepting.

## Response format

```json
{ "data": ... }
{ "error": { "code": "MACHINE_READABLE", "message": "Human readable", "details": [...] } }
```

## Auth for clients

| | Web | Mobile (`X-Client-Type: mobile`) |
|---|---|---|
| Access token | response body, keep in memory | response body |
| Refresh token | httpOnly `refresh_token` cookie (path `/auth`) | response body → secure storage |
| Refresh | `POST /auth/refresh` (cookie sent automatically) | `POST /auth/refresh` with `{ refreshToken }` |

Refresh tokens rotate on every use. Replaying an old one is treated as theft and revokes the whole login, so
clients serialise refresh calls (the SDK does, across browser tabs too). The one exception: a token exchanged
in the last 30 seconds may be presented again (a response lost on the network), as long as that login is
still active. Use `@commerce/sdk` (`platform/sdk`) rather than calling these endpoints by hand.
