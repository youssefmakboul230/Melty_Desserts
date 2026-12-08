# Maintenance guide

## Every week
- `npm run backup`, then move the new folder in `backups/` to a private place (an external disk, for example). It contains customer data and payment screenshots: never upload it anywhere public.
- Admin → التخزين والبيانات: check the file and database gauges.
- `npm run smoke`

## Every month
- Admin → التخزين والبيانات → مدة الاحتفاظ والتنضيف: review what is due, preview before deleting.
- Cloudflare → Worker → Metrics and Logs: look for errors and "exceeded CPU" results.
- Supabase → Advisors: look for new security warnings.
- `npm audit` and, if you update packages, run every check before pushing.

## Free plan limits
| Limit | What happens | What to do |
|---|---|---|
| 1 GB files, 500 MB database | Uploads fail when full | Clean up; keep an eye on the gauges |
| Supabase pauses after about a week idle | Site cannot load data | Supabase dashboard → Restore. With `CRON_SECRET` set, the scheduled job keeps it active |
| No automatic backups | Lost data cannot be recovered | Weekly backup above |
| Built-in email is heavily limited and delivers only to project team members | Staff "forgot password" mail may not arrive | Reset the password from Supabase → Authentication → Users |
| Workers: 10 ms CPU, 3 MB code | Errors under load | Report it before choosing any paid plan |

## Restoring from a backup
There is no one-click restore. The folder holds each table as JSON, the list of staff accounts (without passwords) and every file with its original name and path. For lost rows or files, restore only what is missing, and test on a separate project first. A full rebuild means: run the migrations on a new project, upload the files, import the tables, recreate staff accounts.

## When something is wrong
1. Open `/api/health` on the website. `"database":"unreachable"` or `"supabase":"unreachable"` means check Supabase (paused or an outage).
2. Cloudflare → Worker → Logs: search for `server_error`. Each entry shows the page, the message and a reference code (the same code the visitor sees).
3. Started right after a release: roll back (see [DEPLOYMENT.md](DEPLOYMENT.md)).
4. WhatsApp messages not going out: Admin → واتساب shows the connection state; check the secrets and the Meta account.
5. A staff member left or lost a phone: Admin → الإعدادات → الموظفين → إيقاف, then change their password in Supabase.
6. A secret may have leaked: create a new one at its source (Supabase API keys, Meta token, App secret, `CRON_SECRET`), update Cloudflare, delete the old one.
