-- =====================================================================
-- SIDRA – For Agricultural Development  |  0001 schema
-- Target: Supabase Postgres 15+. Currency EGP. Timezone Africa/Cairo.
-- NOT YET EXECUTED against a real database (no Postgres in the authoring
-- sandbox). Run in a fresh Supabase project and fix any errors first.
-- =====================================================================
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

alter database postgres set timezone to 'Africa/Cairo';

-- ---------- enums ----------------------------------------------------
create type user_role        as enum ('owner','manager','sales','accountant');
create type product_category as enum ('insecticide','fungicide','herbicide','fertilizer','seed','growth_regulator','other');
create type movement_type    as enum ('purchase','sale','sale_return','purchase_return','adjustment_in','adjustment_out','damage','expiry_writeoff');
create type payment_method   as enum ('cash','card','bank_transfer','wallet');
create type party_type       as enum ('customer','supplier');

-- ---------- users & permissions -------------------------------------
create table profiles (
  id            uuid primary key references auth.users(id) on delete restrict,
  full_name     text not null,
  phone         text,
  role          user_role not null default 'sales',
  is_specialist boolean not null default false,   -- qualified agricultural specialist (may approve recommendations)
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

create table permissions (
  code           text primary key,
  description_ar text not null
);

create table role_permissions (
  role            user_role not null,
  permission_code text not null references permissions(code) on delete cascade,
  primary key (role, permission_code)
);

-- per-user override: granted=true adds a permission, false removes it
create table user_permissions (
  user_id         uuid not null references profiles(id) on delete cascade,
  permission_code text not null references permissions(code) on delete cascade,
  granted         boolean not null,
  primary key (user_id, permission_code)
);

-- ---------- catalogue -------------------------------------------------
create table manufacturers (
  id   uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table products (
  id                  uuid primary key default gen_random_uuid(),
  name_ar             text not null,
  name_en             text,
  commercial_name     text,
  active_ingredient   text,
  manufacturer_id     uuid references manufacturers(id),
  category            product_category not null,
  concentration       text,
  formulation         text,                          -- SL, WP, EC, WG ...
  unit                text not null,                 -- لتر / كجم / زجاجة / عبوة
  purchase_price      numeric(14,2) not null default 0 check (purchase_price >= 0),  -- reference cost only; real cost is per batch
  selling_price       numeric(14,2) not null default 0 check (selling_price  >= 0),
  wholesale_price     numeric(14,2) not null default 0 check (wholesale_price >= 0),
  barcode             text unique,
  min_stock           numeric(14,3) not null default 0 check (min_stock >= 0),
  image_path          text,                          -- Supabase Storage path
  usage_instructions  text,
  safety_precautions  text,
  registration_no     text,
  registration_info   text,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index products_name_trgm on products using gin ((coalesce(name_ar,'') || ' ' || coalesce(name_en,'') || ' ' || coalesce(commercial_name,'') || ' ' || coalesce(active_ingredient,'')) gin_trgm_ops);

-- ---------- parties ---------------------------------------------------
create table suppliers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  phone      text,
  address    text,
  notes      text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table customers (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  phone             text,
  village           text,
  farm_size_feddan  numeric(10,2),
  main_crops        text[] not null default '{}',
  credit_limit      numeric(14,2) not null default 0 check (credit_limit >= 0),  -- 0 = no limit configured
  notes             text,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now()
);
create index customers_phone_idx on customers(phone);

-- ---------- inventory -------------------------------------------------
create table product_batches (
  id                 uuid primary key default gen_random_uuid(),
  product_id         uuid not null references products(id),
  batch_no           text not null,
  supplier_id        uuid references suppliers(id),
  expiry_date        date,
  unit_cost          numeric(14,4) not null check (unit_cost >= 0),
  received_qty       numeric(14,3) not null default 0,
  remaining_qty      numeric(14,3) not null default 0,
  is_negative_buffer boolean not null default false,  -- holds stock sold below zero under explicit authorisation
  received_at        timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  check (remaining_qty >= 0 or is_negative_buffer)
);
create index batches_fefo_idx on product_batches(product_id, expiry_date nulls last, received_at) where remaining_qty > 0;

create table stock_movements (                -- append-only
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references products(id),
  batch_id    uuid references product_batches(id),
  type        movement_type not null,
  qty         numeric(14,3) not null,         -- signed: + in, - out
  unit_cost   numeric(14,4),
  ref_table   text,
  ref_id      uuid,
  reason      text,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now()
);
create index stock_movements_product_idx on stock_movements(product_id, created_at desc);

-- ---------- purchases -------------------------------------------------
create table purchases (
  id            uuid primary key default gen_random_uuid(),
  supplier_id   uuid not null references suppliers(id),
  invoice_no    text,
  purchase_date date not null default current_date,
  subtotal      numeric(14,2) not null check (subtotal >= 0),
  discount      numeric(14,2) not null default 0 check (discount >= 0),
  total         numeric(14,2) not null check (total >= 0),
  paid_amount   numeric(14,2) not null default 0 check (paid_amount >= 0),
  notes         text,
  created_by    uuid references profiles(id),
  created_at    timestamptz not null default now()
);

create table purchase_items (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id),
  product_id  uuid not null references products(id),
  batch_id    uuid not null references product_batches(id),
  qty         numeric(14,3) not null check (qty > 0),
  unit_cost   numeric(14,4) not null check (unit_cost >= 0)
);

-- ---------- sales -----------------------------------------------------
create sequence sale_invoice_seq;

create table sales (
  id              uuid primary key default gen_random_uuid(),
  invoice_no      bigint not null unique default nextval('sale_invoice_seq'),
  sale_date       timestamptz not null default now(),
  customer_id     uuid references customers(id),
  cashier_id      uuid references profiles(id),
  subtotal        numeric(14,2) not null check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  total           numeric(14,2) not null check (total >= 0),
  paid_amount     numeric(14,2) not null default 0 check (paid_amount >= 0),
  due_amount      numeric(14,2) generated always as (total - paid_amount) stored,
  notes           text,
  created_at      timestamptz not null default now()
);
create index sales_date_idx on sales(sale_date desc);
create index sales_customer_idx on sales(customer_id);

create table sale_items (
  id              uuid primary key default gen_random_uuid(),
  sale_id         uuid not null references sales(id),
  product_id      uuid not null references products(id),
  qty             numeric(14,3) not null check (qty > 0),
  unit_price      numeric(14,2) not null check (unit_price >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  line_total      numeric(14,2) not null check (line_total >= 0)
);

-- which batch(es) each sale line consumed (FEFO) and at what cost -> real COGS
create table sale_item_allocations (
  id            uuid primary key default gen_random_uuid(),
  sale_item_id  uuid not null references sale_items(id),
  batch_id      uuid not null references product_batches(id),
  qty           numeric(14,3) not null check (qty > 0),
  unit_cost     numeric(14,4) not null,
  returned_qty  numeric(14,3) not null default 0 check (returned_qty >= 0 and returned_qty <= qty)
);

create table sale_payments (
  id      uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id),
  method  payment_method not null,
  amount  numeric(14,2) not null check (amount > 0)
);

create table sale_returns (
  id             uuid primary key default gen_random_uuid(),
  sale_id        uuid not null references sales(id),
  reason         text,
  refund_amount  numeric(14,2) not null check (refund_amount >= 0),
  refunded_to    text not null check (refunded_to in ('cash','customer_balance')),
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now()
);

create table sale_return_items (
  id            uuid primary key default gen_random_uuid(),
  return_id     uuid not null references sale_returns(id),
  allocation_id uuid not null references sale_item_allocations(id),
  qty           numeric(14,3) not null check (qty > 0)
);

-- ---------- money (append-only) ---------------------------------------
create table financial_transactions (
  id          uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  kind        text not null check (kind in ('sale_payment','purchase_payment','customer_payment','supplier_payment','refund','expense','other_income','reversal')),
  direction   smallint not null check (direction in (1,-1)),      -- +1 cash in, -1 cash out
  amount      numeric(14,2) not null check (amount > 0),
  method      payment_method not null default 'cash',
  party_type  party_type,
  party_id    uuid,
  category    text,                                               -- expense category
  description text,
  ref_table   text,
  ref_id      uuid,
  reverses_id uuid unique references financial_transactions(id),  -- a transaction can be reversed once
  created_by  uuid references profiles(id)
);
create index fin_tx_date_idx on financial_transactions(occurred_at desc);

-- customer/supplier running balance. customers: + = customer owes us. suppliers: + = we owe supplier.
create table ledger_entries (
  id          uuid primary key default gen_random_uuid(),
  party_type  party_type not null,
  party_id    uuid not null,
  entry_date  timestamptz not null default now(),
  amount      numeric(14,2) not null,
  ref_table   text,
  ref_id      uuid,
  description text,
  reverses_id uuid unique references ledger_entries(id),
  created_by  uuid references profiles(id)
);
create index ledger_party_idx on ledger_entries(party_type, party_id);

create table daily_closings (
  id            uuid primary key default gen_random_uuid(),
  closing_date  date not null unique,
  expected_cash numeric(14,2) not null,
  counted_cash  numeric(14,2) not null,
  difference    numeric(14,2) generated always as (counted_cash - expected_cash) stored,
  notes         text,
  closed_by     uuid references profiles(id),
  closed_at     timestamptz not null default now()
);

-- ---------- agricultural advisory CRM ---------------------------------
create table crop_cycles (
  id               uuid primary key default gen_random_uuid(),
  customer_id      uuid not null references customers(id),
  crop             text not null,
  variety          text,
  planting_date    date,
  area_feddan      numeric(10,2),
  soil_type        text,
  irrigation_system text,                 -- drip / sprinkler / flood ...
  growth_stage     text,
  status           text not null default 'active' check (status in ('active','harvested','abandoned')),
  created_by       uuid references profiles(id),
  created_at       timestamptz not null default now()
);

create table field_observations (
  id            uuid primary key default gen_random_uuid(),
  cycle_id      uuid not null references crop_cycles(id),
  observed_at   date not null default current_date,
  problems      text,
  pest_disease  text,
  notes         text,
  created_by    uuid references profiles(id),
  created_at    timestamptz not null default now()
);

create table observation_photos (
  id             uuid primary key default gen_random_uuid(),
  observation_id uuid not null references field_observations(id) on delete cascade,
  storage_path   text not null
);

-- Recommendations are typed by a person. The system never generates doses or mixtures.
create table treatment_recommendations (
  id             uuid primary key default gen_random_uuid(),
  cycle_id       uuid not null references crop_cycles(id),
  product_id     uuid references products(id),
  recommendation text not null,           -- free text written by the specialist (dose, timing, method)
  status         text not null default 'draft' check (status in ('draft','approved','rejected')),
  recommended_by uuid references profiles(id),
  approved_by    uuid references profiles(id),
  approved_at    timestamptz,
  created_at     timestamptz not null default now(),
  check ((status = 'approved') = (approved_by is not null and approved_at is not null))
);

create table follow_ups (
  id        uuid primary key default gen_random_uuid(),
  cycle_id  uuid not null references crop_cycles(id),
  due_date  date not null,
  note      text,
  done      boolean not null default false,
  done_at   timestamptz
);
create index follow_ups_due_idx on follow_ups(due_date) where not done;

-- ---------- system ----------------------------------------------------
create table audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  action     text not null,
  table_name text not null,
  row_id     text,
  old_data   jsonb,
  new_data   jsonb
);
create index audit_log_at_idx on audit_log(at desc);

create table settings (
  key   text primary key,
  value jsonb not null
);
