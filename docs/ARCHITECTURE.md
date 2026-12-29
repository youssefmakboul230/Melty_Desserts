# Melty Desserts: technical documentation

## Stack
Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind CSS 4 · next-intl (English and Arabic, RTL) · Zod ·
Supabase Free (Postgres, Auth, Row Level Security, Storage) · Cloudflare Workers Free through `@opennextjs/cloudflare`.

## Layout
```
src/app/[locale]/(site)/   Shop: home, shop, product, offers, cart, checkout, order, track
src/app/[locale]/admin/    Admin and ERP (everything under (protected) needs a staff sign-in)
src/app/api/               health · whatsapp/webhook · whatsapp/process · maintenance
src/server/                Server-only logic and server actions; the secret-key client lives here
src/lib/                   Pure helpers, safe for the browser
src/components/            UI (store/ and admin/)
src/middleware.ts          Language routing and admin session
src/instrumentation.ts     One structured log line per server error
cloudflare/worker.mjs      Worker entry: HTTPS redirect and the scheduled job
messages/                  en.json, ar.json (a test keeps their keys identical)
supabase/migrations/       The database, as ordered SQL files
scripts/                   smoke test, backup, helpers
tests/                     Vitest; tests/db runs the real migrations on a local Postgres (PGlite)
```

## Rules the code relies on
- Prices, totals, discounts, stock and payment state are decided in Postgres functions inside one transaction. The browser never sends a price.
- Row Level Security is deny-by-default. Permissions are checked in the server action **and** in the database.
- The secret key is used only in `src/server/`.
- Product pictures are served exactly as uploaded: no resizing or recompression.
- Financial records, verification logs, stock movements, loyalty transactions and audit logs are never deleted by the application.

## Data model
Staff and permissions (profiles, roles, permissions, role_permissions, user_roles) · catalogue (categories, products,
translations, variants, images, bundles, offers) · inventory and its append-only movements · customers · orders, items with
price snapshots, status history · payments, proofs, verification logs, refunds · delivery zones and distance pricing ·
discount codes · loyalty · expenses · WhatsApp conversations, messages, events, templates, notification queue ·
storage governance (file records, retention rules, deletion and cleanup logs) · rate limits · audit log · settings and content.

Storage buckets: `product-images` and `brand-assets` are public; `payment-proofs` and `customer-uploads` are private and
reachable only through short-lived signed links.

## Main flows
- **Checkout:** server action → `compute_quote` / order function in Postgres. A per-form idempotency key makes repeated submits return the same order.
- **Cash on delivery:** confirmed immediately. **InstaPay:** waits for payment → customer uploads the screenshot straight to private storage with a one-file link → server checks the real file type and size → staff with `payments.verify` confirm or reject.
- **Status:** confirmed → preparing → ready → out for delivery → delivered. Cancelling keeps the record and returns the stock.
- **WhatsApp:** order events queue a notification; `/api/whatsapp/process` sends it. Incoming messages arrive at the signed webhook and are de-duplicated by event id.
- **Scheduled job:** every minute the Worker calls one of four endpoints in turn (order emails, WhatsApp, Meta, maintenance) with `CRON_SECRET`, so each runs every 4 minutes. One job per run, and small batches, keep a run under the free plan's 50 outgoing calls. Maintenance does its work once a day: usage snapshot, analytics clean-up and enabled retention rules.
- **Page cache (`cloudflare/cache.mjs`):** public shop pages are kept for all visitors in Cloudflare's cache: fresh for 1 minute, served while refreshing for up to 5, and used for up to 24 hours only if the site or database is failing. So a price or photo changed in the admin can take a minute or so to show; checkout always uses the live price and stock. Never kept: orders, tracking, search, admin, sign-in, or anything asked for by signed-in staff. A deploy starts a new cache. The `x-melty-cache` header says what happened.
- **Photos:** `/img/...` serves product photos through the same cache, so Supabase's monthly transfer allowance is hardly used.
- **Analytics ceiling:** `site_events` and `site_live` silently stop accepting rows when very large, so a flood can never fill the database and block orders.

## Configuration
| Name | Where | Secret |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `wrangler.jsonc` vars **and** `.env.production` (a test keeps them equal) | No |
| `SUPABASE_SECRET_KEY` | Cloudflare secret; `.env.local` for development | Yes |
| `CRON_SECRET` | Cloudflare secret | Yes |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Cloudflare secrets | Yes |
| `WHATSAPP_API_VERSION` | optional, default `v26.0` | No |

## Decisions and limits
1. `src/middleware.ts` is kept instead of Next 16 `proxy.ts`, which OpenNext treats as experimental on Cloudflare.
2. No Next.js incremental cache (it needs R2 or KV); the Worker's own page cache above does that job.
3. Workers Free allows 3 MB compressed code and 10 ms CPU per request. Do not move to a paid plan without the owner's approval.
4. Supabase Free: 500 MB database, 1 GB files, no automatic backups, pauses after about a week without activity.
5. `npm audit` reports moderate `terser` advisories inside the build tooling only; accepted.

Security assessment: [MILESTONE-9.md](MILESTONE-9.md).
