# Order emails to the owner

Every new order (website, WhatsApp/admin orders typed by staff, Shopify) is emailed to the owner in Arabic: items with sizes and choices, prices, delivery, discounts, total, customer, address, map link, note, payment and a link to the order in Admin. InstaPay orders are emailed when placed, marked as waiting for payment.

## Setup (once)
1. Open a free account at resend.com **with the same address that should receive the emails**. Without a verified domain, Resend delivers only to the account's own address.
2. Resend > API Keys > Create API Key, permission **Sending access**. Copy the key.
3. Cloudflare > Workers > melty-desserts > Settings > Variables and Secrets: add two entries of type **Secret** (plain text variables are removed by the next deploy):
   - `RESEND_API_KEY`: the key
   - `ORDER_EMAIL_TO`: the address
4. Place a test order. If the email is in Spam, mark it "Not spam".

To send to other or several addresses, verify `melty-eg.com` in Resend, then set `ORDER_EMAIL_FROM` (for example `Melty Desserts <orders@melty-eg.com>`) and put the addresses in `ORDER_EMAIL_TO`, separated by commas.

## How it works
`src/server/email/order-emails.ts` runs right after an order is saved, without making the customer wait, and again every 4 minutes from the scheduled job (`/api/email/process`). It emails orders from the last 48 hours that have no `owner_order_email` row in `notifications`. That row is unique per order, so an order is not emailed twice. A failed send never affects the order; it is retried after 1, 5, 15 and 60 minutes, then hourly until the order is 48 hours old.

Resend's free plan allows 100 emails a day and 3,000 a month.

## Nothing arrives?
Look at the latest rows: `select status, attempts, last_error, created_at from notifications where template_key = 'owner_order_email' order by created_at desc limit 10;`
- No rows: a secret is missing.
- `http_401...`: the API key is wrong. `http_403...`: `ORDER_EMAIL_TO` is not the Resend account's own address and no domain is verified. `http_429...`: the daily limit is used up.
