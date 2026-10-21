# Web app

One Next.js app for everyone who uses a browser:

| Path | Who | What |
|---|---|---|
| `/shops/:slug` … | Customers | Catalogue, search, product, cart, checkout (delivery with map pin, or pickup), order tracking, trade-account application. Signed-in trade customers see their own prices. |
| `/login`, `/register`, `/verify-email`, `/reset-password`, `/confirm-email-change`, `/invitations/accept` | Everyone | Accounts and the pages the emails link to. |
| `/account` … | Signed-in people | Profile, security, orders and invoices, notifications, referral earnings, trade applications. |
| `/dashboard` … | Business teams | Live order desk, products, stock and transfers, stores, trade customers and price lists, promo codes, partners, invoices, team, settings, activity. What each person sees follows their role. |
| `/admin` | Platform admins | Figures, suspending businesses and users, audit log. |
| `/legal/*` | Everyone | Terms of use and privacy policy. |

## Settings (runtime)

`API_URL` (server → API), `PUBLIC_API_URL` (browser → API), `PLATFORM_NAME`, `OPERATOR_NAME`,
`CONTACT_EMAIL`, `MEDIA_UPLOAD_ORIGINS` (where browsers upload images: Cloudinary/S3), `TIME_ZONE`.
Templates: `.env.example` (development), `.env.production.example`. One image serves every environment:
nothing is baked in at build time.

## Rules of this codebase

- **Talk to the API only through `@commerce/sdk`** (`useApi()` in client components, `serverApi()` in
  server components). Server components make public calls only; sessions live in the browser.
- **Every visible text is in `messages/en.json` and `messages/fr.json`.** Keys are type-checked against
  English; `npm run typecheck` fails if French misses a key or a placeholder.
- **Money is integer minor units.** Display with `<Price>`; read inputs with `parseAmount` (exact, no floats).
- **Forms use `useAction`**: pending state, a translated message, and field errors from the API.
- Security headers live in `next.config.ts` and `src/proxy.ts` (per-request CSP nonce). Pages with
  tokens in the URL rely on `Referrer-Policy: no-referrer`.

## Tests

`npm run typecheck` then `npm run e2e`: Playwright starts the API on a fresh `commerce_web_test`
database, builds and starts this app, seeds a shop, and runs the journeys in Chrome on desktop and
phone sizes. Any browser error, console error or blocked request (CSP) fails the test.
Locally Playwright drives the installed Google Chrome; `E2E_SKIP_BUILD=1` reuses the last build.
