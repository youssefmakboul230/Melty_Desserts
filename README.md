# Melty_Desserts

## Supabase

This repo is linked to the Supabase project **Melty_Desserts**
(ref `wysgmkxtvuexudgfnqfe`, region `eu-west-1`).

- Dashboard: https://supabase.com/dashboard/project/wysgmkxtvuexudgfnqfe
- API URL: https://wysgmkxtvuexudgfnqfe.supabase.co

To connect locally, copy `.env.example` to `.env`. The URL and publishable key are
client-safe and already filled in. Add the secret key only to your local `.env` or
your host's environment settings, never to git.

## Deploy (Cloudflare Workers)
The site is served from `public/` as Workers static assets (see `wrangler.jsonc`).
Pushes to `main` deploy automatically once the repo is connected in Cloudflare Workers Builds.
Secrets go in Cloudflare (Worker > Settings > Variables and Secrets), never in git.
