# Milestone 4: Checkout, Payments, Order Management

## What was built
- **Checkout** (`/checkout`): delivery zones + fees, free-delivery threshold, discount code, COD or InstaPay. The browser sends only variant ids and quantities; prices, stock and status are decided inside Postgres (`compute_quote`, `place_order`). Idempotency key, 5 orders/phone/hour.
- **COD**: order is `CONFIRMED` immediately. **InstaPay**: `AWAITING_PAYMENT` -> proof -> `AWAITING_PAYMENT_VERIFICATION` -> only a person with `payments.verify` (RPC `verify_payment`) can confirm -> `PAID` + `CONFIRMED`.
- **Order page** (`/order/MD-xxxxx?t=...`, private link): status timeline, InstaPay panel (link, account, exact amount, reference, instructions), screenshot upload (JPEG/PNG/WebP, 10 MB, magic-byte check, private bucket), "Send via WhatsApp" button (wa.me with prefilled text; the customer attaches the image manually).
- **Track order** (`/track`): order number + phone.
- **Admin**: orders list (filters, pagination, CSV export), order detail (status steps, notes, history, proofs via 5-minute signed links, cancellation with reason / notify choice / refund-review warning, COD collected, WhatsApp-proof hand-off), payment verification queue, settings: delivery zones, discount codes, InstaPay details.
- **Notifications**: DB trigger queues rows in `notifications` (WhatsApp channel, templates AR/EN in `message_templates`). Actual sending is Milestone 6; a queue problem can never change an order.

## Added after live testing (approved 2026-12-06)
- **Stage boards** in Admin (`/admin/queue/[stage]`: New, Preparing, Ready, Out for delivery) with a "move to next stage" button.
- **Per-order price adjustment** (remove delivery fee / extra discount), permission `orders.adjust_price`, logged; same pattern as payment verification (migration `20261206110000`).
- **Order tracking** by order number (status only) or number + phone (full details); "Track" link in the top nav.
- **Checkout redesign**: details / where to deliver (Leaflet + OpenStreetMap map, search, "use my location" with clear permission messages) / payment / note.
- **Delivery priced per km** from the shop location (migration `20261206120000`; settings in Admin -> Delivery). Live values: shop in Al Haram, Giza; minimum fee 10 EGP; 5 EGP per km; no free delivery. Fixed zones remain as an optional mode. Customer coordinates and distance are stored on the order and linked from the admin order page.
- **Fly-to-cart** animation, floating **WhatsApp** icon (bottom end, hidden on checkout/order), **Proceed to InstaPay** button on awaiting InstaPay orders, social icons in the footer, sharper share image.

## To apply
1. Run `supabase/migrations/20261206100000_checkout_orders.sql` (or the regenerated `supabase/all_migrations.sql`) in the SQL Editor.
2. Optional demo data: `supabase/seed.checkout.dev.sql` (zones marked "(Demo)" + code DEMO10).
3. Put `SUPABASE_SECRET_KEY` in `.env.local` and as a Cloudflare Worker secret.
4. In Admin: enter InstaPay details (super admin) and your real delivery zones.

## Tests
`npx vitest run`: 170 passing (DB-level checkout/payment/cancel rules on PGlite, phone/token/file helpers, admin filter helpers). `npm run lint`, `npm run typecheck`, `next build` clean.

## Known limits
- Track-by-phone has no per-IP rate limit yet (Milestone 9 hardening).
- Before launch: remove demo data (test orders MD-10001..10004, demo zones, DEMO10 code); delivery prices (10 min / 5 per km) are the owner's working numbers; the free-delivery on/off switch comes with the admin dashboard milestone.
