# Milestone 3: Customer storefront (final report)

## Applied on the live database (by the owner)
`20261205110000_storefront_support.sql` (`variant_stock_status`, default website content) and `supabase/seed.dev.sql` (demo data, labelled "(Demo)/(تجريبي)"; remove with `supabase/remove_demo_data.sql` before launch).
Verified read-only: 8 products, 11 variants, 4 categories, 7 content rows; anon can execute only `has_permission` and `variant_stock_status`.

## Delivered
- Bilingual storefront (Arabic RTL / English LTR): home, shop (search, category, sale-only, sort), category pages, product page (variants, stock, gallery, add to cart), cart, about, contact, 404 and error pages.
- SEO: per-page metadata, hreflang alternates, sitemap, robots, Product JSON-LD (escaped).
- Cart stores only variant id + quantity; prices and stock are re-read from the server every time. Checkout re-validates in Milestone 4.
- Original image quality preserved (no re-compression; lazy load + explicit aspect ratio).
- Website content (hero, intro, why-us, about, footer) is data-driven; editing UI comes in Milestone 7.

## Verification
| Check | Result |
|---|---|
| lint, typecheck | clean |
| automated tests | 101 pass (incl. seed, status stock function, grant allow-list, cart/pricing/search logic) |
| OpenNext build | OK. Worker 6.7 MiB, 1.43 MiB gzipped (Free limit 3 MiB). No paid plan needed |
| Workers runtime (workerd preview) | all routes 200, unknown product 404 |
| Visual (Chrome, 390px + desktop, AR + EN) | no horizontal overflow; RTL correct |
| Live data | shop/search/sale/sort, product page, add to cart, server-priced cart verified |
| Supabase security advisor | 0 errors; see findings |

## Bugs found and fixed in this milestone
- Mobile menu rendered inside the blurred header (fixed-position trapped) → now a portal to `<body>`.
- Cart race: a stale pricing response could drop items added in another tab → signature check.
- Duplicate weight text on product page ("250 g: 250 g") → shown only when the label lacks it.
- React-compiler lint violations (setState in effects, impure render) → external store / derived state.

## Security findings
| # | Finding | Severity | Status |
|---|---|---|---|
| F-04 | No CSP header | Low | Open → Milestone 9 |
| F-05 | No custom login rate limit | Low | Open → Milestone 4/9 |
| F-06 | Advisor "anon/authenticated can execute SECURITY DEFINER": `has_permission`, `variant_stock_status` (anon) | Info | Accepted: intentional. `has_permission` is required by RLS policies; `variant_stock_status` returns only in/low stock and max 20 units, bounded to 100 ids |
| F-07 | Advisor: RLS enabled without policy on `order_access_tokens`, `whatsapp_webhook_events` | Info | Intentional deny-all; server (service role) only |
| F-08 | Leaked-password protection disabled | Low | Pro-plan feature; mitigated by our 10+ char complexity rule |
| F-03 | `npm audit` moderate (terser in OpenNext build tooling) | Info | Accepted, build-time only |

No Critical or High findings open. This is automated testing and review, not a penetration test (planned in Milestone 9).

## Known limitations
- Catalog capped at 500 products, filtered in memory (server pagination → M9).
- Cart shows subtotal only; delivery fees, discounts, checkout and payments are Milestone 4 (button disabled with a note).
- Header uses a text wordmark; an SVG logo is needed for crisp scaling.
- Product images are placeholders until real photos are uploaded (admin upload UI arrives with the ERP in M5).
- Desktop RTL not re-screenshotted with live data; category/English pages verified via HTML only.

## Needed from the owner
Real product photos, names, descriptions, prices; WhatsApp number, phone, social links; SVG logo; decision on custom SMTP before launch (Supabase Free allows 2 auth emails/hour).
