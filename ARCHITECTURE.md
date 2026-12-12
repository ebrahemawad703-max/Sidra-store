# SIDRA – Agricultural Store Management Platform
Architecture & database design (v0.2)

## 1. Status

| Part | State |
|---|---|
| Architecture (this file) | Written |
| Database schema, business logic, RLS, seed, tax/service, cost separation, dashboard RPCs (`supabase/migrations/0001–0006`) | Written, **not yet executed** on a real Postgres (no database in the authoring environment). Run them in order in a fresh Supabase project and fix any errors before building on them. |
| Next.js app: config, RTL shell, login, permission-aware sidebar, dashboard | Written; syntax-checked only (dependencies could not be installed offline), **not built or run** |
| POS screen + printable invoice | Written, **not built or run** |
| Products, inventory, customers, suppliers, finance, CRM, reports screens | **Not started** |
| Automated tests | **Not started** |

Nothing here should be called "production-ready" until the SQL has been run, the workflow tests in §9 pass, and the app has been exercised against real data.

## 2. Stack

- **Next.js (App Router) + TypeScript + Tailwind**, RTL by default (`<html dir="rtl" lang="ar">`), Arabic font such as Cairo or IBM Plex Sans Arabic, `Intl` with `ar-EG` / `Africa/Cairo`.
- **Supabase**: Postgres, Auth (email + password), Storage (product images, field photos), RLS.
- **PWA**: web manifest + service worker (app shell and product list cached; sales are *not* queued offline in v1, see §8).
- **Validation**: Zod schemas shared by forms and server actions. **Charts**: Recharts. **Invoices/reports**: print-optimised HTML (`@media print`, A4 and 80 mm thermal) with "Save as PDF".
- Deployment: Vercel (or any Node host) + Supabase project in a region close to Egypt.

## 3. Core design decisions

1. **Business rules live in the database, not the UI.** Selling, purchasing, returning, adjusting stock and recording money are Postgres functions (`create_sale`, `receive_purchase`, `return_sale`, `adjust_stock`, `record_party_payment`, `record_expense`, `reverse_transaction`, `close_day`). They run in one transaction, check permissions, and are the *only* write path to stock and money tables (INSERT/UPDATE/DELETE are revoked from clients). A bug or a second client (mobile app, import script) cannot bypass the rules.
2. **Batches are the unit of stock.** `product_batches` holds quantity, cost and expiry per receipt. Product stock = sum of its batches.
3. **FEFO:** a sale consumes batches ordered by earliest expiry, then oldest receipt, with row locks to prevent double-selling. **Expired batches are never sold.**
4. **Real profit:** each sale line stores the batch(es) it consumed and their cost in `sale_item_allocations`. Gross profit = revenue − actual batch cost, net of returns (`v_sale_profit`).
5. **Append-only money and stock:** `stock_movements`, `financial_transactions`, `ledger_entries`, `audit_log` reject UPDATE/DELETE via trigger. Corrections are new rows (`reverse_transaction`, sales returns, stock adjustments with a mandatory reason).
6. **Negative stock** is blocked by default. A user with `inventory.allow_negative` can sell below zero; the shortfall goes to a per-product `NEG-BUFFER` batch and is netted off automatically by the next purchase.
7. **Tax and service charge** are optional per invoice with variable rates. `settings` holds the default on/off state and rate (`service`, `tax`); the cashier can switch either off, and any rate other than 0 or the default needs the `pos.change_rates` permission. Calculation: `net = subtotal − discount`, `service = net × service%`, `tax = (net [+ service]) × tax%` (service is included in the tax base when `tax.applies_to_service` is true), `total = net + service + tax`. The rates and amounts are stored on each sale, so later rate changes never alter old invoices. Revenue and profit **exclude tax**; `v_tax_summary` shows tax collected (net of returns) and service charged per day. Returns refund tax and service proportionally.
8. **Customer/supplier balances** come from `ledger_entries` (customer: + = they owe us; supplier: + = we owe them). Cash/bank movement is separate in `financial_transactions`, so "debts" and "cash flow" are both exact.
9. **Agricultural advisory:** recommendations are free text typed by a person. The database refuses to mark one `approved` unless the approver is an active user flagged `is_specialist` and holds `crm.approve_recommendation`. The system never computes doses or tank mixes.

## 4. Data model (summary)

```
auth.users 1─1 profiles(role, is_specialist, is_active)
permissions ─< role_permissions >─ role ;  user_permissions (per-user grant/deny overrides)

manufacturers ─< products ─< product_batches ─< stock_movements
products 1─1 product_costs (reference cost; needs inventory.view)
suppliers ─< purchases ─< purchase_items >─ product_batches
customers ─< sales ─< sale_items ─< sale_item_allocations >─ product_batches
sales ─< sale_payments ;  sales ─< sale_returns ─< sale_return_items >─ sale_item_allocations
financial_transactions (cash in/out, reversal via reverses_id UNIQUE)
ledger_entries (customer/supplier balances)
daily_closings
customers ─< crop_cycles ─< field_observations ─< observation_photos
crop_cycles ─< treatment_recommendations (draft → approved by specialist) ;  crop_cycles ─< follow_ups
audit_log (trigger on every important table) ; settings
```

Views: `v_product_stock`, `v_low_stock`, `v_expiring_batches` (≤ 90 days or expired), `v_inventory_value`, `v_customer_balances`, `v_supplier_balances`, `v_sale_profit`, `v_daily_sales`, `v_tax_summary`. RPCs for the app: `my_permissions()`, `dashboard_summary()` (each block is null when the caller lacks the permission for it).

## 5. Roles & permissions

Permissions are codes (`pos.sell`, `finance.reverse`, `crm.approve_recommendation`, …). `role_permissions` holds the defaults per role; `user_permissions` overrides them per user (grant or deny), which gives the "customizable permissions" requirement. RLS policies call `has_permission()`; the UI hides what the user cannot do, but the database is the enforcement point.

| | Owner | Manager | Sales | Accountant |
|---|---|---|---|---|
| POS, discounts, credit sales | ✔ | ✔ | ✔ (no credit-limit override) | – |
| Returns, day closing | ✔ | ✔ | – | closing only |
| Products / customers / suppliers manage | ✔ | ✔ | customers only | – |
| Stock, costs, adjustments | ✔ | ✔ | – | view only |
| Purchases | ✔ | ✔ | – | view |
| Finance, reversals | ✔ | view + payments + expenses | – | ✔ |
| Reports / profit | ✔ | ✔ | – | ✔ |
| Users & permissions, audit log | ✔ | – | – | audit view |
| Approve agricultural recommendations | only if flagged specialist | – | – | – |

The first account created in Supabase Auth becomes the active Owner; later sign-ups are inactive until the owner activates them.

## 6. Application structure (planned)

```
app/
  (auth)/login
  (app)/dashboard | pos | products | inventory | purchases | customers | suppliers
        finance | crm | reports | admin/users | admin/audit
lib/  supabase/{client,server}.ts  permissions.ts  money.ts  zod/*  format-ar.ts
components/  ui/  pos/  charts/  invoice/
supabase/migrations/0001_schema.sql 0002_logic.sql 0003_seed.sql
tests/  (SQL workflow tests + Playwright smoke tests)
```
Server actions call the Postgres functions through `supabase.rpc(...)` with the signed-in user's JWT, so `auth.uid()` is the real actor in every audit row.

## 7. Security

- RLS on every table; transactional tables read-only to clients; `anon` has no table or function access.
- Money in `numeric(14,2)`, quantities in `numeric(14,3)`, never floats.
- Service-role key only on the server, never shipped to the browser.
- Cost visibility: the reference cost lives in `product_costs` and batch costs in `product_batches`, both readable only with `inventory.view`; allocations and profit views need `reports.view`. The default Sales role has none of these, so staff selling at the counter cannot see cost or profit through the API.

## 8. Backup & operations

- Supabase daily backups (Pro plan) + point-in-time recovery if enabled; plus a weekly `pg_dump` to storage the owner controls. A restore must be rehearsed once before go-live.
- Storage bucket policies: product images public-read, field photos authenticated-only.
- **Offline:** v1 needs internet at the counter. Offline POS with queued sales is a separate, riskier feature (stock conflicts) and is not included.

## 9. Test plan (to run before declaring any phase done)

1. FEFO: selling 25 of product A with batches (20 expiring sooner, 30 later) draws 20 + 5 and records both costs.
2. Expired batch is skipped; insufficient stock raises an error; with `inventory.allow_negative` it succeeds and the next purchase nets the buffer.
3. Credit sale creates a ledger debit; customer payment clears it; `reverse_transaction` restores it; a second reversal is rejected.
4. Return restocks the *same* batch, refunds the discount-adjusted amount, and `v_sale_profit` drops revenue and COGS correctly.
5. A Sales user cannot read batch costs or profit views, cannot insert into `stock_movements`, cannot approve a recommendation.
6. UPDATE/DELETE on `financial_transactions` and `stock_movements` fail.
7. Concurrent sales of the last unit: exactly one succeeds.
8. Tax/service: 100 EGP net with service 10% and tax 14% (service in base) → service 10.00, tax 15.40, total 125.40; a partial return refunds tax proportionally; switching both off gives total = net; a rate other than the default is rejected without `pos.change_rates`.

## 10. Build phases (matches your list)

| # | Phase | State |
|---|---|---|
| 1 | Architecture | done (this file) |
| 2 | Database schema | written, untested |
| 3 | Auth & permissions | DB side written; login, session middleware and permission-aware sidebar written (not yet run) |
| 4 | Dashboard | written (not yet run) |
| 5 | Products & inventory | not started |
| 6 | POS & invoices | DB functions + POS screen + invoice written (not yet run); returns screen not started |
| 7 | Customers & suppliers | not started |
| 8 | Finance | DB side written; UI not started |
| 9 | Agricultural CRM | DB side written; UI not started |
| 10 | Reports & analytics | views written; UI not started |

## 11. Assumptions made (please confirm or change)

- Single branch / single store; no multi-warehouse.
- Product prices are entered tax-exclusive; tax and service are added on top at the invoice level. There is no per-product tax exemption and no tax on purchases (input VAT) yet. The default tax rate stored in settings is 14% but it is **disabled by default**; confirm the correct treatment of your products with your accountant.
- Wholesale price is chosen manually at the POS per line (no automatic wholesale rules).
- Refund value on returns is proportional to the original line price after invoice-level discount.
- Negative-stock sales are costed at the product's reference purchase price until a real purchase arrives.
- Employee performance report = sales and gross profit per cashier.
- Sales and purchase documents are never deleted; wrong documents are fixed with returns, adjustments and reversals.
- Demo data uses placeholder product names and registration numbers; no real pesticide brands, rates or registration data are included.
