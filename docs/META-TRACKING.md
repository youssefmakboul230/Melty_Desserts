# Meta Pixel and Conversions API

## What is sent, and when
| Event | From | When |
|---|---|---|
| PageView | browser | each public page, after the visitor accepted the cookie banner |
| ViewContent / Search / AddToCart / RemoveFromCart / InitiateCheckout / AddPaymentInfo | browser | as the visitor acts. Values come from database-priced data |
| **Purchase** | browser **and** server, same `event_id` | see the policy below |

There is no cookie banner: tracking is on by default and a visitor can switch it off from "Turn off visit tracking" in the footer. Browsers sending Do Not Track / Global Privacy Control are never tracked. Admin pages are never tracked.

## Purchase policy (how to read Meta Ads reports)
- **Cash on Delivery:** Purchase when the website order is created. It is skipped if the order is cancelled before it was sent.
- **InstaPay:** Purchase **only when staff confirm the payment**. Creating the order or uploading a receipt is not a purchase.
- Staff-created and WhatsApp orders are not sent (they are not website conversions).
- Value = the order total stored in the database (delivery included), currency EGP.
- `event_id` = `purchase_<order number>`. The database has `unique (order_id, event_name)`, so an order can never produce two Purchases, however often its status changes, the page is refreshed or a request is retried.
- Consequence: InstaPay Purchases appear in Meta after staff confirm, not when the customer ordered. Orders cancelled **after** a COD Purchase was sent are not taken back.

## Reliability
The order is saved first; Meta is called afterwards. If Meta is down, the order still succeeds. Failed events are retried after 1, 4, 16 and 64 minutes (5 attempts), by the scheduled job every 2 minutes (`/api/meta/process`, same `CRON_SECRET` as WhatsApp). Events older than 48 hours are dropped.
IP and browser data kept for matching are erased as soon as the event is sent or skipped.

## Setup
1. Apply `supabase/migrations/20261219100000_meta_capi.sql` (Supabase SQL Editor), **before** deploying the code.
2. Cloudflare > Worker > Settings > Variables and secrets: add secret `META_ACCESS_TOKEN`.
3. Optional variables: `META_PIXEL_ID`, `META_API_VERSION` (default v26.0), `META_TEST_EVENT_CODE`.

## Testing in Events Manager
1. Events Manager > Pixel > **Test events** > copy the test code (`TEST12345`). Set it as `META_TEST_EVENT_CODE`, redeploy.
2. Open the site, accept cookies, place a COD order. In Test events you should see **Purchase twice, once Browser and once Server**, and the server one marked **Deduplicated**.
3. Check value, currency EGP, and the Event match quality.
4. Place an InstaPay order: no Purchase yet. Confirm its payment in Admin: a **Server** Purchase appears.
5. **Remove `META_TEST_EVENT_CODE`** before real traffic. Test events are not counted in campaigns.
6. Admin SQL check: `select status, count(*) from meta_events group by 1;` (PENDING/FAILED rows older than a few minutes mean a problem, see `last_error`).
