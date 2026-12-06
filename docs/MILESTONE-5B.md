# Milestone 5B: Sales, Profit, Expenses, Offers, Bundles

## What was built
- **Sales** (`/admin/sales`): total sales, order count, average order, products-only vs delivery fees; sales-per-day and orders-per-day charts; best sellers; latest orders. Period picker: today / 7 days / 30 days / this month / last month / custom. Days follow Cairo time.
- **Profit** (`/admin/profit`, `finance.view`): revenue (after discounts, without delivery), cost of products, gross profit, expenses, net profit; most profitable / best selling / most ordered; per-product table with margin. Order lines that have no cost yet are flagged and counted, so a missing cost never looks like free profit. Delivery fees are shown separately and never counted as product profit.
- **Expenses** (`/admin/expenses`): add/delete costs by type (ads, packaging, couriers, ingredients, salaries, rent, other) with a note, per period, total and by-type chart. Needs `finance.manage` to change.
- **Offers** (`/admin/offers`, `catalog.manage`): percent off everything, one category or one product, optional start/end (typed in Cairo time), on/off switch, status (live / scheduled / ended / off). The customer gets the best single price among list price, size sale price and the best offer; offers never stack. The storefront, cart and checkout all use the same rule (database function `compute_quote` and the TypeScript mirror are tested against each other).
- **Bundles** (`/admin/bundles`): pick up to 6 sizes with quantities and set one price. Created as a draft product (add photo, then activate); the description lists what is inside; a suggested cost (sum of the parts) is stored when costs are known.
- **Promo codes**: the existing page is now linked from the Offers & bundles section.
- **Free delivery switch** in Settings > Delivery: on/off checkbox; off means delivery is always charged (the amount is stored only while on).
- Launcher tiles for the five new areas are live (no more "Soon"), with a section bar for each group.

## Database (migration `20261208100000_offers_bundles_expenses_reports.sql`, applied live)
`offers`, `bundle_items` (surrogate id key: a composite key with two foreign keys made PostgREST embeds ambiguous, regression test added), `expenses`, `offer_percent()`, updated `compute_quote`, and security-definer reports `report_sales_daily`, `report_products`, `report_summary` that check `finance.view` / `reports.view` themselves. Sales = orders in CONFIRMED, PREPARING, READY_FOR_DELIVERY, OUT_FOR_DELIVERY, DELIVERED. Order-level discounts are allocated to lines in proportion.

## Tests
- `npx vitest run`: 202 passing (offers pricing and RLS, expenses, bundles, reports, range/Cairo time helpers, pricing mirror). Lint and typecheck clean.
- Logged-in browser run (temporary super-admin): tiles, every sales period incl. custom and junk input, profit, expense add / total / counted in profit / delete / negative blocked, offer create -> storefront price changes -> turn off -> price returns, scheduled offer has no effect yet, invalid scope and end-before-start rejected, bundle create -> items + description -> delete, Arabic pages, free-delivery switch behaviour (not saved on live), logged-out access blocked. 0 failures.

## Known limits
- Charts are plain SVG (no library). Reports read live orders; the demo orders MD-10001..10004 are included until removed before launch.
- Product costs must be entered (Catalog > product > Sizes) for profit to be exact.
