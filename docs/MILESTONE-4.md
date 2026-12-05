# Milestone 4: Checkout, Payments, Order Management

## What was built
- **Checkout** (`/checkout`): delivery zones + fees, free-delivery threshold, discount code, COD or InstaPay. The browser sends only variant ids and quantities; prices, stock and status are decided inside Postgres (`compute_quote`, `place_order`). Idempotency key, 5 orders/phone/hour.
- **COD**: order is `CONFIRMED` immediately. **InstaPay**: `AWAITING_PAYMENT` -> proof -> `AWAITING_PAYMENT_VERIFICATION` -> only a person with `payments.verify` (RPC `verify_payment`) can confirm -> `PAID` + `CONFIRMED`.
- **Order page** (`/order/MD-xxxxx?t=...`, private link): status timeline, InstaPay panel (link, account, exact amount, reference, instructions), screenshot upload (JPEG/PNG/WebP, 10 MB, magic-byte check, private bucket), "Send via WhatsApp" button (wa.me with prefilled text; the customer attaches the image manually).
- **Track order** (`/track`): order number + phone.
- **Admin**: orders list (filters, pagination, CSV export), order detail (status steps, notes, history, proofs via 5-minute signed links, cancellation with reason / notify choice / refund-review warning, COD collected, WhatsApp-proof hand-off), payment verification queue, settings: delivery zones, discount codes, InstaPay details.
- **Notifications**: DB trigger queues rows in `notifications` (WhatsApp channel, templates AR/EN in `message_templates`). Actual sending is Milestone 6; a queue problem can never change an order.

## To apply
1. Run `supabase/migrations/20261206100000_checkout_orders.sql` (or the regenerated `supabase/all_migrations.sql`) in the SQL Editor.
2. Optional demo data: `supabase/seed.checkout.dev.sql` (zones marked "(Demo)" + code DEMO10).
3. Put `SUPABASE_SECRET_KEY` in `.env.local` and as a Cloudflare Worker secret.
4. In Admin: enter InstaPay details (super admin) and your real delivery zones.

## Tests
`npx vitest run`: 158 passing (DB-level checkout/payment/cancel rules on PGlite, phone/token/file helpers, admin filter helpers). `npm run lint`, `npm run typecheck`, `next build` clean.

## Known limits
- Track-by-phone has no per-IP rate limit yet (Milestone 9 hardening).
- Not yet exercised against the live database (needs steps 1-3 above).
