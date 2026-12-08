# Milestone 8: Storage & Data Management and Customer Analytics

## What was added
| Page | Permission | What it does |
|---|---|---|
| `/admin/storage` | `storage.view` | File and database usage against the Supabase Free limits (1 GB / 500 MB), configurable 70% / 85% warnings, usage trend, upload failures, browse / search / filter / sort with previews, single and bulk delete |
| `/admin/storage/cleanup` | `storage.view` | Retention rules, preview, exclusions, manual run, database cleanup with a backup download, history |
| `/admin/analytics` | `analytics.view` | Segments, sortable customer list, repeat rate, lifetime value, buying times, CSV export, editable segment rules |
| customer page | `analytics.view` | Buying pattern of that customer |

Actions need their own permission: `storage.delete`, `storage.configure`, `storage.cleanup`, `database.cleanup` (super admin only). Seeing or deleting payment screenshots also needs `payments.view`.

## Safety rules
- Files are deleted only through the Storage API; the database records a deletion only for objects the API reports as removed.
- Payment evidence that is not settled (under review, waiting for a new screenshot, unpaid, refund review) and pictures of open conversations cannot be deleted by staff or by retention rules. The owner (super admin) can delete them by hand after an extra confirmation; the deletion log records the override, and the order and payment records stay.
- Files still in use need a second confirmation. Product photos are never removed by retention rules.
- Orders, payment records, verification results and audit history stay after a file is deleted.
- All retention rules start switched off.
- Database cleanup removes only processed webhook events (30 days), sent or skipped notifications of finished orders (90), upload failure notes (90) and abandoned carts (60).

## Definitions
- Analytics counts confirmed-or-later orders that were not refunded.
- Lifetime value = product money after discounts, to date. No delivery fees, no forecast.
- "Orders a month" appears after 30 days of history; seasonal comparison needs a year.

## Scheduled cleanup
Supabase `pg_cron` cannot remove stored files through the Storage API, so the existing Cloudflare cron calls `POST /api/maintenance`, which does its work once a day (usage record, then enabled retention rules). It needs the `CRON_SECRET` secret in Cloudflare; without it nothing runs automatically and the manual button still works.

## Database
Migration: `supabase/migrations/20261211100000_analytics_storage.sql`. Apply it **before** deploying this code.
