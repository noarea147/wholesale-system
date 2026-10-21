# Security review — API

Date: 2026-10-19. Scope: `platform/api` (all modules through Step 9). Method: code review against the
checklist below, automated sweeps, and an attack-style test for every finding (`tests/security-review.test.ts`).
Each fix was mutation-checked: removing it makes its test fail.

## Findings fixed in this review

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Access logs recorded full URLs; the invitation preview and guest invoice links carry tokens in the query string | Request log serializer keeps only id, method and the URL with `token`/`signature`/`api_key`… redacted; no headers logged | finding 1 |
| 2 | Brute force limited per IP only: a password-guessing attack spread over many IPs, or reset-email flooding, was not slowed per account | Failed logins limited per account (10 / 15 min, failures only), reset emails per address (3 / h), on top of the per-IP limits | finding 2 |
| 3 | No cache directive on responses with personal data (browsers on shared computers) | `Cache-Control: no-store` on every API response; the public catalogue opts into `public, max-age=60` | finding 3 |
| 4 | Proxy depth hard-coded to 1: behind CDN + load balancer every client shares one IP for rate limiting | `TRUST_PROXY_HOPS` setting | finding 4 |
| 5 | Refresh-token reuse detection fired on honest clients: a response lost on the network (mobile), or a page left during a refresh (web), made the next refresh look like theft and signed the user out everywhere | A token exchanged ≤ 30 s ago may be retried while its login is still active; logout and security revocations (password/email change, logout everywhere, theft) end that grace. Browser tabs serialise refreshes (SDK, Web Locks) | `auth.test.ts` refresh rotation |

Earlier steps fixed (and test): role self-escalation, password-hash leaks, tenant data leaks, price tampering,
oversell, double checkout, stale-role races, time-zone shifted deadlines, tokens stored in clear text.

## Checklist (verified)

**Authentication & sessions**
- argon2id passwords (legacy bcrypt verified once, upgraded at login); 10–128 chars.
- Access JWT 15 min, HS256 pinned, secret ≥ 32 chars validated at boot; user status, role and session re-read from the database on every request.
- Refresh tokens: random 256-bit, stored hashed, rotated on use, reuse revokes the whole login; httpOnly + SameSite=Strict + Secure (production) cookie scoped to `/auth`.
- Same response for unknown email and wrong password (timing equalised); "forgot password" never reveals whether an account exists.
- One-time tokens (verify, reset, email change, invitations): random, hashed at rest, expiring, single use (conditional update).

**Authorisation & tenancy**
- Every `/businesses/:businessId/…` route behind `requireBusinessRole`; non-members get 404. **Automated sweep** discovers all business routes from the source and attacks each as another business's owner (73 routes; new routes included automatically).
- Composite foreign keys `(business_id, id)`: the database refuses cross-business links.
- Staff limited to assigned locations in the services; role re-read under lock for sensitive changes.
- Platform admins: the first one via CLI (`npm run admin:grant`); then admins grant and remove admin rights in
  the console — never their own, never the last admin (checked under a row lock, so two admins removing
  each other at once leave one). Admins cannot suspend themselves or another admin (remove the rights first).
- **Support access:** a platform admin who is not a member of a business acts in it with owner rights,
  suspended businesses included. The admin's role and status are re-read on every request, so removing the
  rights ends access at the next click. The dashboard shows a banner; every change is audited under the
  admin's own name; the admin is never added as a member. Non-admin non-members still get 404.

**Input & output**
- Every request body, param and query parsed with zod; body schemas are strict (unknown fields rejected — no mass assignment). Sweep: no `req.body` access without `parse`.
- Only safe SQL: tagged-template raw queries (parameterised); no `$queryRawUnsafe` in application code.
- `__proto__` keys are dropped by the validator (checked).
- Errors: typed codes; unexpected errors return a generic 500 with a request ID; internals never reach clients.
- Spreadsheet export neutralises formula injection.
- Body limits: JSON 100 kB, CSV 2 MB; uploads go straight to the provider and are verified there (size, real type).

**Data protection**
- DTOs whitelist output fields (never a database row). Secrets redacted from logs and error reports (Sentry event content verified with the real SDK).
- Email outbox erases message content once final (no reusable links at rest). Account deletion anonymises personal data.
- Append-only, database-enforced: stock ledger, order lines and history, invoices, commission ledger, audit log.

**Platform**
- helmet headers; CORS restricted to configured origins with credentials; `X-Powered-By` off.
- Outbound HTTP only to fixed hosts (Expo, Cloudinary, S3 endpoint) with server-generated paths: no SSRF.
- Realtime socket requires a valid access token; joins only the user's own room; nothing broadcast.
- Configuration validated at boot; unsafe drivers (console mail/push, unsigned Cloudinary) refused in production.
- CI runs the full suite plus `npm audit --omit=dev --audit-level=critical`.

## Web app and seller app

- **Content-Security-Policy with a per-request nonce** (`web/src/proxy.ts`): only scripts rendered by the
  server run; `connect-src` limited to the API (and its socket) and the configured media upload origins;
  `frame-ancestors 'none'`, `object-src 'none'`, `base-uri`/`form-action 'self'`. Browser tests fail on any
  CSP violation or console error.
- `Referrer-Policy: no-referrer` everywhere (order, reset, verification and invitation links carry tokens);
  `X-Content-Type-Options`, HSTS, a restrictive `Permissions-Policy` (geolocation for the checkout map only).
- No session data in JavaScript-readable storage on the web: the refresh token is an httpOnly cookie on the
  API; the access token lives in memory. `localStorage` holds only the cart, a referral code and guest order
  links (the same capability as the emailed link). Phone: the refresh token is in the Keychain/Keystore.
- Post-login redirects accept same-site paths only (`safeNext`; `//evil.com` is refused — browser-tested).
- React escapes all output; there is no `dangerouslySetInnerHTML`. Robots exclude accounts, dashboards and
  token pages.
- Signing out on the seller app also unregisters the phone's push token.
- Map tiles are the one place a referrer is sent: `strict-origin` (origin only, never a path or token),
  because OpenStreetMap refuses requests without one.
- Optional error tracking (Sentry) on the web: no automatic collection; cookies, headers and bodies
  dropped; token parameters redacted from URLs, messages and breadcrumbs.

## Added with returns, amendments and the shop extras

- **Order amendments** go through a database-enforced path: amounts and lines of an order can change only
  inside a transaction that declared an amendment, only while the order is open, quantities only; every
  amendment is recorded append-only with before/after and the reason (tested by bypassing the API).
- **Credit notes** are append-only, numbered per year (`AV-2026-000001`), never exceed what was invoiced
  (cumulative rounding, so partial returns add up exactly), and take back the partner's commission.
- **Contact form**: rate limited per IP; every customer-typed value is escaped in the email; the customer's
  address is only a Reply-To (never a sender), single-line name (no header injection); reply address
  erased with the message once delivered.
- **Fitment import** (vehicle finder): same all-or-nothing validation and formula-injection protection as
  the catalog spreadsheet; manager role; 4 MB limit.
- **Saved addresses** belong to one user (every query filters by owner); erased on account deletion, when
  orders are also stripped of name, phone, email and exact address. Issued invoices keep the buyer's name
  (accounting law); the privacy page says so.
- **Public shop directory** lists name and address (slug) of active shops only.

## Accepted risks and follow-ups

| Item | Why accepted now | When to revisit |
|---|---|---|
| The broad per-IP flood limit is per API instance | The sensitive limits (sign-in, reset, checkout, contact) are shared in PostgreSQL (`RATE_LIMIT_STORE=postgres`) | If floods appear: a limit at the proxy/CDN |
| Per-account login limit can briefly lock out a user targeted by an attacker (15 min) | Standard trade-off; the account itself is never at risk | If abused: add CAPTCHA after N failures |
| Registration reveals that an email is taken (`EMAIL_TAKEN`) | Industry standard UX; rate limited | — |
| No breached-password check | Length policy + argon2id | Optional: HaveIBeenPwned k-anonymity check at signup |
| Prisma 6 CLI advisory (`deepmerge-ts`) | CLI runs only for migrations | Prisma 7 + Node ≥ 20.19 upgrade |
| Reset / verification links carry the token in the URL | Required for email links | Done: the web app sends `Referrer-Policy: no-referrer` |
| Refresh retry grace (30 s): a thief who replays a stolen refresh token within 30 s of the owner's refresh is not detected (later replays are) | Without it, honest users on flaky networks get signed out; same trade-off as Auth0/Okta "reuse interval" | If abuse appears in the logs: shorten the window |
| An admin account can change any business (support access) | Required to operate the platform; audited, banner, rights removable at once | Protect admin accounts: few admins, strong passwords; add two-factor sign-in for admins before scaling the team |
| Guest order links derive from `JWT_ACCESS_SECRET` | Lets retries return the same link | Rotating the secret invalidates guest links (documented in OPERATIONS.md) |
