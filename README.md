# Melty Desserts

E-commerce site, ERP and admin dashboard for Melty Desserts. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Setup
1. `npm ci`
2. `cp .env.example .env.local` (public values are prefilled; add `SUPABASE_SECRET_KEY` locally only if needed)
3. `npm run dev` → http://localhost:3000 (redirects to `/en`; Arabic at `/ar`)

## Scripts
`dev` · `build` · `lint` · `typecheck` · `test` · `cf:preview` (run in Cloudflare's runtime) · `cf:deploy` (Linux/CI only)

## Supabase
Project **Melty_Desserts** (ref `wysgmkxtvuexudgfnqfe`, eu-west-1), Free Plan only.
Dashboard: https://supabase.com/dashboard/project/wysgmkxtvuexudgfnqfe
The publishable key is client-safe. **Never commit** the secret key.

## Milestones
1. Foundation (this) → 2. DB/Auth/RBAC/RLS → 3. Storefront → 4. Checkout/Payments/Orders → 5. ERP →
6. WhatsApp → 7. Loyalty/Reports → 8. Analytics + Storage mgmt → 9. QA/Security → 10. Production

## Database (Milestone 2)
Migrations live in `supabase/migrations/`. Apply them in the Supabase SQL Editor and verify; step-by-step in [docs/MILESTONE-2.md](docs/MILESTONE-2.md).
`npm test` runs 78 tests, including 60 that execute the real migrations on a local Postgres (PGlite) and attack the RLS/business rules.

## Deploy (Cloudflare Workers)
The Worker is built with OpenNext (`npm run cf:build`) and deployed with `npx wrangler deploy`.
Pushes to `main` deploy automatically through Cloudflare Workers Builds (Build command: `npm ci && npm run cf:build`, Deploy command: `npx wrangler deploy`).
Secrets go in Cloudflare (Worker > Settings > Variables and Secrets), never in git.
