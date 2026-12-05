# Milestone 2: Database, Authentication, Security Foundation

## How to apply the database (you do this; nothing has been applied to your Supabase project)

1. Supabase Dashboard → **SQL Editor** → New query.
2. Paste the contents of [`supabase/all_migrations.sql`](../supabase/all_migrations.sql) and **Run**.
   (It is the 6 files in `supabase/migrations/`, concatenated in order. Regenerate with `npm run db:combine`.)
3. Run [`supabase/post_apply_checks.sql`](../supabase/post_apply_checks.sql). **Every row must say PASS.**
4. Dashboard → Authentication → Users → **Add user** (tick *Auto Confirm User*) with your own email + a strong password.
5. Edit the email in [`supabase/bootstrap_super_admin.sql`](../supabase/bootstrap_super_admin.sql) and run it. This is the only way to create the first Super Admin; afterwards only a Super Admin can grant roles.
6. Dashboard settings I cannot change for you:
   - Authentication → URL Configuration → add `http://localhost:3000/**` (and later the workers.dev / .com URLs) to **Redirect URLs**. Password-reset links only work for allow-listed URLs.
   - Authentication → Sign In / Providers → Email → set **minimum password length to 10**.
   - Authentication → Rate Limits: keep the defaults or tighten them.
   - (Leaked-password protection is a Pro feature; not used. Our own rule requires 10+ chars with upper/lower/number.)
7. Tell me when done. I will then run Supabase's security advisor and generate TypeScript types from the live schema.

## What was built

| Area | Delivered |
|---|---|
| Schema | 43 tables, enums, 6 migrations. Catalog (variant-based), inventory + movements, customers, carts, orders (+items, history, notes, access tokens), payments ledger, payment proofs, verification logs, loyalty, WhatsApp, notifications, storage governance, settings, content, audit log |
| Auth | Staff email/password sign-in, sign-out, forgot/reset password, session refresh, server-validated identity |
| RBAC | 6 roles, 35 permissions, `has_permission()` enforced in RLS **and** in server code (`requirePermission`) |
| RLS | Enabled on every table; explicit grants; default deny |
| Audit | Insert-only `audit_logs` (even service role/superuser cannot edit/delete/truncate); 21 audit triggers on business-critical tables |
| Storage | 4 buckets (2 public, 2 private), size and MIME limits, policies |
| Headers | HSTS, nosniff, frame deny, referrer, permissions policy, `no-store` on admin/api/auth |

## Rules enforced inside the database (cannot be bypassed from the app)

- **COD** orders can only be inserted as `CONFIRMED`. **InstaPay** orders can only start `AWAITING_PAYMENT`/`UNPAID`.
- An InstaPay order **cannot** become `PAID` or `CONFIRMED` unless a payment-verification record exists, written **by a real signed-in user holding `payments.verify`, in the same transaction**. The service role, webhooks, order managers and admins cannot write one.
- A screenshot/proof submission can only move an order to `AWAITING_PAYMENT_VERIFICATION`.
- Status transitions follow a fixed machine; `DELIVERED`/`CANCELLED` are terminal.
- Cancelling requires `orders.cancel` and a reason, records who/when, keeps the order, and forces `REFUND_REVIEW` if an InstaPay payment had been received. Only `payments.refund_record` can mark it refunded.
- Order totals, line prices, snapshots and payment method are immutable. Orders and lines can never be deleted.
- Stock changes only through `adjust_stock()` (row lock, cannot go negative, every change logged). Products with order history cannot be deleted.
- Loyalty points: one EARN/REDEEM per order (unique index); ledger and balances not user-writable.
- Duplicate checkout (idempotency key), duplicate WhatsApp events, and duplicate proof images are rejected by unique constraints.
- Privilege escalation: new signups get **no** role; only `staff.manage` can grant roles, only a Super Admin can grant/revoke Super Admin, the last Super Admin cannot be removed, users cannot change their own `is_active`.

## Test evidence (all run locally on every `npm test`)

78 automated tests: 60 database tests against the **real migration files** (PGlite = real Postgres engine, with a stub of Supabase's `auth`/`storage`/roles), plus unit tests.
These are **automated tests and code review**. They are **not** a penetration test; dynamic testing against the deployed app happens in Milestone 9.

Limits of this evidence: PGlite is not Supabase itself. Platform specifics (real `auth.role()`, real `storage.objects`, PostgREST) are only proven after you apply the SQL and run `post_apply_checks.sql`; I will also run Supabase's advisors then.

## Security findings from this milestone's own testing

| # | Title | Severity | Component | Status |
|---|---|---|---|---|
| F-01 | Order Manager role could read payment-proof screenshots (`payments.view` seeded too broadly) | Medium | RBAC seed | **Fixed**, retested (test: "only payment reviewers…") |
| F-02 | Functions inherited PostgreSQL's default `EXECUTE` for PUBLIC, so internal functions were callable by anon | High | Function privileges | **Fixed** (explicit revoke + allow-list), retested (structure test) |
| F-03 | `npm audit`: 4 moderate (`terser` sourcemap leak inside OpenNext's build toolchain) | Informational | Build tooling | Accepted (not in runtime; fix is a downgrade). CI fails only on high+ |
| F-04 | CSP header not yet set | Low | Headers | Open, scheduled for Milestone 9 (needs nonce strategy after storefront exists) |
| F-05 | No application-level rate limiting on sign-in | Low | Auth | Mitigated by Supabase Auth built-in limits; custom limiter planned with checkout (M4) |

No Critical/High findings are open.

## Decisions you may want to change

- `admin` role deliberately **lacks** `staff.manage`, `settings.manage_sensitive` (InstaPay details) and `database.cleanup`; only Super Admin has them.
- `order_manager` cannot see payment proofs (least privilege). Only Finance and Admin can.
- Loyalty defaults are seeded **disabled** (`earn_points_per_egp = 1`, 1000 points = 10 EGP, min 1000, max 50% of order). All editable in settings later.
- Retention rules are seeded **disabled** (payment proofs 90 days, customer uploads 90 days) so nothing is ever auto-deleted until you turn it on.
- Private-file uploads (proofs, WhatsApp media) and all deletions of private files go through server code (service role) that validates, authorizes and logs. Browsers never write to private buckets.
