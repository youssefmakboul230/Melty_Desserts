# Milestone 5: ERP, Products, Inventory, and Customers

## What was built
- **Admin launcher** (`/admin`): one big tile per area, shown only to people holding the matching permission. Tiles for the finance milestone (Sales, Profits, Expenses, Offers, Bundles) are visible but marked "Soon".
- **ERP System** (`/admin/erp`): the order area, one tile per stage with live counts (payment review, new, preparing, ready, out for delivery, delivered, cancelled, all orders). The existing order boards and pages now live inside it; a section bar shows where you are and links back to the launcher.
- **Catalog** (`/admin/catalog`): list with search/status filter; create (draft first, then activate); edit page with sizes and prices table (price, sale price, private cost, live margin, weight, active), add/remove sizes, photo upload (originals straight to the `product-images` bucket with the staff session, main photo, remove), bilingual details, categories, a "Ready to sell?" checklist, stock summary, safe delete (products/sizes with orders cannot be deleted; archive instead).
- **Inventory** (`/admin/inventory`): stock per size with out/low states, receive / damaged / correction (reason required where it matters) through `adjust_stock`, editable warning level (`set_low_stock_threshold`), history of recent movements with who and why.
- **Customers** (`/admin/customers`): searchable list with order count and total spent; detail page with edit, private notes, addresses and order history.
- **Costs** (new tables, finance-only): `variant_costs` (current cost per size) and `order_item_costs` (cost copied onto every order line at sale time, filled in for earlier orders when the first cost is entered). Costs are in separate tables because variants are publicly readable; a cost column there would leak margins. Permissions `finance.view` / `finance.manage` (38 permissions now); only people with them see or edit cost and margin.

## Security notes
- Every action authorizes on the server first, then runs with the staff member's own session so Row Level Security applies again. Order staff cannot edit products; support staff cannot see costs.
- Photo files are uploaded from the browser under the existing storage policy (`catalog.manage`); the server action re-checks that the path belongs to the product and has an image extension.
- Deleting a product or size that has orders is refused by the database (foreign keys) as well as by the screen.

## To apply
Migrations `20261207100000_product_costs.sql` and `20261207100100_stock_threshold.sql` (already applied to the live project; also in `supabase/all_migrations.sql`).

## Tests
`npx vitest run`: 182 passing, including costs privacy and snapshot, low-stock level, and what each catalog / inventory / customer screen does under RLS. Lint and typecheck clean.

## Known limits / next
- Screens were verified by build/typecheck/lint, RLS tests and logged-out redirects. A logged-in click-through of every screen is still to be done by the owner (or by Claude with a temporary admin account, if allowed).
- Categories have no editor yet (existing categories can be assigned to products).
- Offers (site-wide / category / product), promo-code management, bundles, sales/profit pages, expenses and charts are Milestone 5B.
