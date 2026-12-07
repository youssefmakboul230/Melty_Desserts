# Milestone 7: loyalty, reports and business operations

## Loyalty points
- Rules are edited in **Admin > Loyalty points** (stored in `business_settings.loyalty`, off by default).
- Earned when an order is **delivered**, on the products after discounts (never on delivery).
- Cancelled orders return redeemed points; refunded orders also remove the points they earned. A balance never goes below zero.
- The ledger is insert-only and unique per (order, type), so nothing is issued or reversed twice.
- Redeeming at checkout is offered only to a browser that holds the private link of an earlier order **and** types that order's phone number. A phone number alone never unlocks points. The database re-checks the amount and refuses if it changed.
- Staff with `loyalty.manage` can correct a balance with a written reason (customer page).

## Reports and receipts
- **Admin > Business reports**: sales, orders, monthly sales, best sellers, payment methods, statuses, cancellations and refunds, delivery areas, promo codes, new and returning customers, loyalty totals, stock.
- CSV downloads (UTF-8 with BOM, opens in Excel; formula injection neutralised). `reports.export` is required; the customer list also needs `customers.view`.
- A sale is an order that is confirmed or further and **not refunded**. This definition now also applies to the Sales and Profit pages.
- Printable receipt for staff and customers (browser "Save as PDF"; no PDF service or library).

## Website and business settings
- **Website content**: headline, product slider, optional promotion banner, About, footer.
- **Store settings**: open/closed (enforced by `place_order`, not only a banner), contacts and social links, policies (public `/policies` page).
- **Categories**, product display order.
- **Staff** (`staff.manage`, super admin by default): add with a temporary password, remove roles, disable accounts. Only a super admin can disable a super admin; nobody can change their own account here.
- **Activity log** (`audit.view`): read-only view of the immutable audit log.

## Database
`supabase/migrations/20261210100000_loyalty_reports.sql` (applied to the live project on 2026-12-07; function bodies verified identical to the file).

## Tests
- `tests/db/loyalty.test.ts`: earning, redemption, reversal, abuse cases, access control, reports, closed store, super admin protection.
- Browser run against the live database with temporary accounts: every new page in English and Arabic, all CSV downloads, redemption through checkout and cancellation, receipts, banner, policies, categories, staff, activity log. Temporary settings were restored.

## Not covered / leftovers
- The live database now holds two cancelled test orders for phone `+201000000987` (orders cannot be deleted by design). Remove them with the other demo data before launch.
- Turning the loyalty programme on is a business decision; it is off.
