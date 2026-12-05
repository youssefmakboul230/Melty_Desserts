# Melty Desserts: Architecture (Milestone 1)

## Stack

Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind CSS 4 · next-intl (en/ar, RTL) ·
Zod + React Hook Form · Supabase (Postgres, Auth, RLS, Storage) · Cloudflare Workers via `@opennextjs/cloudflare`.

## Layout

```
src/app/[locale]/   Pages (customer site now; /admin ERP added in later milestones)
src/app/api/        Route handlers (health, webhooks, cron endpoints)
src/i18n/           Routing, request config, navigation helpers
src/lib/            Client-safe helpers (env validation, browser/server Supabase clients)
src/server/         Server-only domain logic. Service-role client lives here ("server-only")
messages/           en.json / ar.json (a test enforces identical keys)
supabase/migrations Versioned SQL (Milestone 2+)
docs/               Architecture, decisions, deployment
```

## Rules

- Prices/totals/stock/payment state are decided server-side (Postgres RPCs in one transaction). Browser never sends a price.
- Service-role key: server only, imported solely from `src/server/`.
- Authorization is enforced twice: server actions and RLS.
- Product images are served as uploaded. `images.unoptimized = true`; no resizing/recompression.

## Verified in Milestone 1 (real runs, not assumptions)

| Check                         | Result                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `opennextjs-cloudflare build` | Passes                                                                           |
| Worker size                   | 5.0 MiB raw / **1.07 MiB gzip** (Free limit 3 MiB)                               |
| Runs in workerd (`preview`)   | `/`→`/en` redirect, `/ar` RTL, `/en` LTR, `/api/health` shows Supabase reachable |
| Typecheck / lint / unit tests | Pass                                                                             |

## Decisions and caveats

1. **`src/middleware.ts` (not `proxy.ts`).** Next 16 renames it to `proxy`, which runs on the Node runtime;
   OpenNext flags that as _experimental_ on Cloudflare. We keep the Edge `middleware` file (deprecated
   warning, but officially supported by OpenNext). Revisit when OpenNext supports Node proxy officially.
2. **Windows:** OpenNext is only "best effort" on Windows. Deploys must come from Linux CI (GitHub Actions) or WSL.
3. **No incremental cache binding** yet (it would need R2/KV; R2 is forbidden by the spec). Pages needing freshness are dynamic.
4. **CPU limit (Free: 10 ms/request)** is not yet exercised by real workloads; re-measured in M3/M4/M7. If exceeded, we stop and ask before Workers Paid.
5. **Supabase Free:** pauses after 7 days idle (mitigation: scheduled keep-alive via Cloudflare Cron, M10); no automatic backups (export-before-bulk-delete in M8).
6. **Cleanup scheduling:** Postgres cannot call the Storage API, so retention uses a Cloudflare Cron Trigger → protected endpoint → official Storage API (spec 12.6).
7. **`npm audit`:** 4 moderate, all `terser` sourcemap leak inside OpenNext's _build_ toolchain; not in runtime code; the offered fix is a downgrade. Accepted; CI fails only on high+.

## Schema (built in Milestone 2; see docs/MILESTONE-2.md)

Identity/RBAC (profiles, roles, permissions, role_permissions, user_roles) · Catalog (categories, products, *_translations,
product_variants, product_images) · Inventory (inventory, append-only inventory_movements) · Customers · Orders (orders,
order_items with price snapshots, order_status_history, idempotency_key) · Payments (payments, payment_proofs,
payment_verification_logs, refund_records) · Delivery zones · Loyalty (accounts, append-only transactions) ·
WhatsApp (conversations, messages, webhook_events unique by event id, templates) · Notifications ·
Storage governance (file_records, retention_rules, deletion_logs, cleanup_runs) · audit_logs (insert-only) ·
business_settings · website_content. Buckets: `product-images` (public), `brand-assets` (public),
`payment-proofs` + `customer-uploads` (private, signed URLs).

## Deployment

Local: `npm run dev`. Cloudflare preview: `npm run cf:preview`. Deploy (from Linux/CI): `npm run cf:deploy`.
Secrets: `wrangler secret put SUPABASE_SECRET_KEY`. Initial URL: `melty-desserts.<account>.workers.dev`.
