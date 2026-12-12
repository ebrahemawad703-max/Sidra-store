# SIDRA – Agricultural Store Management

Status: database migrations 0001–0006 and the first app slices (login, permissions-aware shell, dashboard, POS with invoices) are written but **have not been run or built yet**. Expect to fix small errors on first run.

## First run
1. Create a Supabase project (region near Egypt).
2. SQL editor: run `supabase/migrations/0001` … `0005` **in order**. Fix any error before continuing.
3. Authentication → Users → create your account. **The first user becomes the active Owner.**
   Later accounts stay inactive until the owner activates them (`profiles.is_active`).
4. `cp .env.example .env.local` and fill in the project URL and anon key.
5. `npm install && npm run dev` → http://localhost:3000
6. Optional: `update profiles set is_specialist = true where id = '<your user id>';` if you will approve agricultural recommendations.

## Built so far
- RTL Arabic shell, Cairo font, brand palette (olive / forest / beige)
- Email + password login, session refresh middleware, inactive-account screen
- Sidebar filtered by the signed-in user's effective permissions
- Dashboard (sales, purchases, profit, inventory value, debts, stock/expiry alerts, 14-day chart, top products)

- POS: instant search, barcode (scanner types the code + Enter), retail/wholesale price per line, line and invoice discounts, optional service + tax with variable rates, split payments and credit sales, FEFO stock deduction in the database, printable Arabic invoice (`/pos/invoice/<id>`)

## Quick manual test after first run
1. Run the seed, open `/pos`, search the demo insecticide, sell 25 units: the 20 units expiring first are used before the later batch.
2. The demo growth regulator batch is expired: it should show 0 available.
3. In Supabase `settings`, set `tax.enabled` to `true` and sell again: tax appears on the invoice and the dashboard profit excludes it.

## Next
Products & inventory → returns screen → customers & suppliers → finance → agricultural CRM → reports.
