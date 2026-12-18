# Melty Desserts — upgrade report (SEO, tracking, analytics, hardening)

Status key: **Done** = built, tested, live · **Needs your action** = code is ready, a manual step is yours · **Not done** = said so plainly.

## 1. What was added

| Area | Status | Notes |
|---|---|---|
| SEO foundation | Done | Titles/descriptions per page and language, canonical + hreflang (en/ar/x-default), JSON-LD (Organization, WebSite, Product, Breadcrumb), dynamic sitemap, robots (admin/api/cart/checkout/order/track blocked). No fake ratings or reviews. |
| Google visibility | Needs your action | Search Console: add `https://melty-eg.com`, verify (set `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`), submit `sitemap.xml`, request indexing for `/en` and `/ar`. A new domain takes days to weeks; ranking for the word "melty" is not guaranteed. |
| Meta Pixel | Done | Loads only after consent. PageView, ViewContent, Search, AddToCart, InitiateCheckout, AddPaymentInfo, Purchase. CSP now allows it (it was being blocked before). |
| Meta Conversions API | Done, send untested | Outbox table, retries (1/4/16/64 min), dedup with the browser event by shared `event_id`, hashed customer data, IP/UA wiped after sending. COD: Purchase on order; InstaPay: Purchase only when payment is confirmed. Test once with `META_TEST_EVENT_CODE` in Events Manager. See `docs/META-TRACKING.md`. |
| First-party analytics | Done once the migration is applied | Tables `site_events`, `site_live`; collection endpoint `/api/a`; browser tracker with consent, DNT/GPC respected, bots dropped, rate-limited, idempotent event ids, 180-day retention. |
| Admin dashboard `/admin/traffic` | Done once the migration is applied | Visitors, visits, page views, bounce, new vs returning, daily chart, sources (last touch + first touch), campaigns, referrers, top pages, products (views → carts), searches, funnel, devices, countries, retention, "online now" + latest activity (auto-refresh 30 s), date filters (Cairo days). Order value comes from the real `orders` table, never from the browser. |
| GA4-ready | Done (off) | Set `NEXT_PUBLIC_GA4_ID`; loads only after consent, same events. |
| Domain | Done | `melty-eg.com` canonical; workers.dev pages redirect. |
| Crash / "big m + skip to content" | Fixed (cause is probable, not proven) | Not reproducible in a real browser audit (desktop + mobile, every header control). The symptom matches a page opened without its stylesheet during a deploy. Added automatic one-time reload when a page asks for files that no longer exist. |
| Order rate limit | Done | 15 → 40 per hour per address (mobile networks share addresses). DB still limits per phone. |

## 2. Many customers at once
- `place_order` runs in one transaction and locks the stock rows in a fixed order, so two buyers cannot take the same last item and cannot deadlock. Covered by existing database tests.
- A repeated tap on "Place order" reuses the same idempotency key → one order.
- 60 simultaneous page requests against the live site all returned 200 (≈3 s each). I did **not** create test orders on the live shop.

## 3. Performance (Lighthouse, mobile, live site)
Performance 74 · Accessibility 96 · Best practices 100 · SEO 92. CLS 0, TBT 90 ms, FCP 1.1 s.
**LCP 8.6 s** — caused by product photos served as ~1.1 MB original PNGs (our rule is to never alter originals). Fix options: upload smaller WebP copies as the displayed image, or enable Cloudflare Image Transformations. Not changed because it touches the "originals untouched" decision.

## 4. Security review
- RLS on all new tables, no policies: only the server can read/write; dashboard functions are `security definer`, guarded by `is_trusted_context()`, executable by `service_role` only (tested for anon and signed-in users).
- No secrets in the browser; Meta token and service key are server-side only. CSP tightened to exactly the hosts used.
- `npm audit` (production): 4 moderate findings, all in build tooling (`terser` via `@opennextjs/cloudflare`); not reachable at runtime.
- Collection endpoint: strict validation, 16 KB cap, 20 events per batch, per-address limiter, no IP/UA stored.

## 5. Tests
386 automated tests pass (including new database tests for analytics and unit tests for source detection, validation, rate limit, Cairo day boundaries), lint and typecheck clean, production build succeeds.

## 6. Environment variables
`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_META_PIXEL_ID`, `META_ACCESS_TOKEN` (secret), `META_PIXEL_ID`, `META_TEST_EVENT_CODE` (optional), `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` (optional), `NEXT_PUBLIC_GA4_ID` (optional). See `.env.example`.

## 7. Your manual steps
1. Apply `supabase/migrations/20261220100000_site_analytics.sql` (new tables only, nothing existing changes) — until then `/admin/traffic` shows a setup note and no visits are stored.
2. Search Console (above).
3. Supabase Auth Site URL / Redirect URLs → `https://melty-eg.com`.
4. Meta: domain verification; one Purchase test with a test event code.
5. Decide on product-photo sizes (section 3).
6. Returns policy text is still empty (not invented).
7. WhatsApp API is inactive (the number is on the WhatsApp Business app).

## 8. Final status
Ready to launch for ordering. Tracking: Pixel live, CAPI live but the first real send is untested. Analytics: ready, waits for step 7.1.
