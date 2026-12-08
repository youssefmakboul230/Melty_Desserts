# Deployment guide

## Normal release
1. `npm run typecheck && npm run lint && npm test`
2. Commit and push to `main`. Cloudflare Workers Builds deploys in a few minutes (build: `npm ci && npm run cf:build`, deploy: `npx wrangler deploy`).
3. `npm run smoke` (read-only check of the live site).

Deploy only through Workers Builds: a build made on a developer computer copies `.env.local` into the server bundle.

## Database changes
1. Add a new file in `supabase/migrations/` (never edit an applied one) and run the tests.
2. Take a backup (`npm run backup`), then run the file in Supabase → SQL Editor. Apply it **before** pushing code that needs it.
3. SQL run in the editor is not recorded in Supabase's migration history, so the files in git are the record.

## Rollback
- Code: Cloudflare → Workers → melty-desserts → Deployments → roll back to the previous version, then revert the commit in git.
- Database: there is no automatic undo. Write a corrective migration; restore data from a backup only if rows were lost.

## Setting up from nothing
1. Create a Supabase project (Free). Run the files in `supabase/migrations/` in name order (or `supabase/all_migrations.sql`).
2. Authentication: add your user, then run `supabase/bootstrap_super_admin.sql` with your email.
3. Authentication → Sign In / Providers: turn **off** "Allow new users to sign up". URL Configuration: set Site URL and Redirect URLs to the website address.
4. Put the project URL, publishable key and website address in `wrangler.jsonc` and `.env.production`.
5. Cloudflare: connect the GitHub repository with Workers Builds using the commands above.
6. Worker → Settings → Variables and Secrets: add `SUPABASE_SECRET_KEY` and `CRON_SECRET` (a long random string) as **secrets**.
7. WhatsApp: [WHATSAPP-SETUP.md](WHATSAPP-SETUP.md).

## Moving to your own domain
Buying a domain costs money; nothing else changes in price.
1. Add the domain to Cloudflare, then Worker → Settings → Domains & Routes → add it. HTTPS is issued automatically.
2. Change `NEXT_PUBLIC_SITE_URL` in `wrangler.jsonc` **and** `.env.production`, then push.
3. Supabase → Authentication → URL Configuration: new Site URL and Redirect URLs.
4. Meta → WhatsApp → Configuration: new webhook address `/api/whatsapp/webhook`.
5. `npm run smoke -- https://your-domain`

## Launch checklist
- [ ] `CRON_SECRET` set in Cloudflare (`npm run smoke` stops showing the note about it)
- [ ] First backup taken and stored somewhere private
- [ ] Test orders, test screenshots and old test accounts removed
- [ ] Real products, prices, photos and stock entered; demo products archived
- [ ] InstaPay details, delivery pricing and zones, store contact details reviewed
- [ ] WhatsApp connected and a real test order received on your phone (or customers told it is not active yet)
- [ ] One real cash order and one real InstaPay order completed end to end
- [ ] Owner's final approval
