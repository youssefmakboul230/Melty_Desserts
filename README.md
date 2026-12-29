# Melty Desserts

E-commerce site, ERP and admin dashboard for Melty Desserts. 
- [Technical documentation](docs/ARCHITECTURE.md)
- [Deployment guide](docs/DEPLOYMENT.md)
- [Admin guide (Arabic)](docs/ADMIN-GUIDE.md)
- [Maintenance guide](docs/MAINTENANCE.md)
- [WhatsApp setup](docs/WHATSAPP-SETUP.md)
- [Order emails to the owner](docs/ORDER-EMAILS.md)
- [Shopify storefront setup (Arabic)](docs/SHOPIFY-SETUP.md): theme in `shopify-theme/`, products in `shopify/products-import.csv`, orders webhook `/api/shopify/webhook`
- [Launch status](docs/MILESTONE-10.md)
- [Project review](docs/FINAL-REVIEW.md)

## Setup
1. `npm ci`
2. `cp .env.example .env.local` (public values are prefilled; add `SUPABASE_SECRET_KEY` locally only if needed)
3. `npm run dev` → http://localhost:3000 (redirects to `/en`; Arabic at `/ar`)

## Scripts
`dev` · `build` · `lint` · `typecheck` · `test` · `smoke` (read-only check of the live site) · `backup` (data to `backups/`) · `cf:preview` (run in Cloudflare's runtime) · `cf:deploy` (Linux/CI only)

## Supabase
Project **Melty_Desserts** (ref `wysgmkxtvuexudgfnqfe`, eu-west-1), Free Plan only.
Dashboard: https://supabase.com/dashboard/project/wysgmkxtvuexudgfnqfe
The publishable key is client-safe. **Never commit** the secret key.

## Database
Migrations live in `supabase/migrations/`. How to apply them: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
`npm test` also runs the real migrations on a local Postgres (PGlite) and attacks the access rules.

## Deploy (Cloudflare Workers)
The Worker is built with OpenNext (`npm run cf:build`) and deployed with `npx wrangler deploy`.
Pushes to `main` deploy automatically through Cloudflare Workers Builds (Build command: `npm ci && npm run cf:build`, Deploy command: `npx wrangler deploy`).
Secrets go in Cloudflare (Worker > Settings > Variables and Secrets), never in git.
