-- =====================================================================
-- SIDRA  |  0002 business logic, audit, views, RLS
-- All stock/money writes go through the SECURITY DEFINER functions below.
-- Clients have no direct INSERT/UPDATE/DELETE on transactional tables.
-- NOT YET EXECUTED against a real database.
-- =====================================================================

-- ---------- permission helpers ---------------------------------------
create or replace function has_permission(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_active)
     and coalesce(
           (select granted from user_permissions where user_id = auth.uid() and permission_code = p_code),
           exists (select 1 from profiles p join role_permissions rp on rp.role = p.role
                   where p.id = auth.uid() and rp.permission_code = p_code)
         );
$$;

create or replace function require_permission(p_code text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not has_permission(p_code) then
    raise exception 'permission denied: %', p_code using errcode = '42501';
  end if;
end $$;

-- first user to sign up becomes the active owner; everyone else waits for activation
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first boolean;
begin
  select not exists (select 1 from profiles) into v_first;
  insert into profiles (id, full_name, role, is_active, is_specialist)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email),
          case when v_first then 'owner'::user_role else 'sales'::user_role end,
          v_first, false);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ---------- append-only protection & audit ---------------------------
create or replace function forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception '% on % is not allowed (append-only). Use a reversal/correction.', tg_op, tg_table_name;
end $$;

create trigger stock_movements_append_only before update or delete on stock_movements
  for each row execute function forbid_mutation();
create trigger fin_tx_append_only before update or delete on financial_transactions
  for each row execute function forbid_mutation();
create trigger ledger_append_only before update or delete on ledger_entries
  for each row execute function forbid_mutation();
create trigger audit_append_only before update or delete on audit_log
  for each row execute function forbid_mutation();
create trigger sales_no_delete before delete on sales
  for each row execute function forbid_mutation();
create trigger purchases_no_delete before delete on purchases
  for each row execute function forbid_mutation();

create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (user_id, action, table_name, row_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id'),
          case when tg_op = 'INSERT' then null else to_jsonb(old) end,
          case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','role_permissions','user_permissions','products','manufacturers','customers','suppliers',
    'product_batches','stock_movements','purchases','sales','sale_returns','financial_transactions',
    'ledger_entries','daily_closings','crop_cycles','treatment_recommendations','settings']
  loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()', t || '_audit', t);
  end loop;
end $$;

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger products_touch before update on products for each row execute function touch_updated_at();

-- recommendation approval: only an active qualified specialist with permission may approve
create or replace function guard_recommendation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    if not (has_permission('crm.approve_recommendation')
            and exists (select 1 from profiles where id = auth.uid() and is_specialist and is_active)) then
      raise exception 'only a qualified agricultural specialist can approve a recommendation' using errcode = '42501';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif new.status <> 'approved' then
    new.approved_by := null;
    new.approved_at := null;
  end if;
  if tg_op = 'INSERT' then new.recommended_by := coalesce(new.recommended_by, auth.uid()); end if;
  return new;
end $$;
create trigger recommendation_guard before insert or update on treatment_recommendations
  for each row execute function guard_recommendation();

-- ---------- balances --------------------------------------------------
create or replace function party_balance(p_type party_type, p_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0) from ledger_entries where party_type = p_type and party_id = p_id;
$$;

-- ---------- POS: create sale (FEFO) ----------------------------------
-- p_items    : [{"product_id":uuid,"qty":n,"unit_price":n,"discount":n}]
-- p_payments : [{"method":"cash|card|bank_transfer|wallet","amount":n}]  (sum may be < total => credit sale)
create or replace function create_sale(
  p_customer_id    uuid,
  p_items          jsonb,
  p_payments       jsonb default '[]'::jsonb,
  p_discount       numeric default 0,
  p_allow_negative boolean default false,
  p_notes          text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_sale uuid := gen_random_uuid();
  v_item jsonb; v_item_id uuid; v_batch record; v_pay jsonb;
  v_pid uuid; v_qty numeric; v_need numeric; v_take numeric; v_line numeric;
  v_subtotal numeric; v_total numeric; v_paid numeric := 0; v_due numeric;
  v_neg uuid; v_neg_cost numeric; v_limit numeric;
begin
  perform require_permission('pos.sell');
  if p_allow_negative then perform require_permission('inventory.allow_negative'); end if;
  if p_discount > 0 then perform require_permission('pos.discount'); end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'cart is empty'; end if;

  select coalesce(sum((x.qty * x.unit_price) - coalesce(x.discount, 0)), 0) into v_subtotal
  from jsonb_to_recordset(p_items) as x(product_id uuid, qty numeric, unit_price numeric, discount numeric);
  v_total := v_subtotal - coalesce(p_discount, 0);
  if v_total < 0 then raise exception 'discount exceeds subtotal'; end if;

  select coalesce(sum((x.amount)), 0) into v_paid
  from jsonb_to_recordset(p_payments) as x(method payment_method, amount numeric);
  if v_paid > v_total then raise exception 'payments (%) exceed invoice total (%)', v_paid, v_total; end if;
  v_due := v_total - v_paid;

  if v_due > 0 then
    if p_customer_id is null then raise exception 'credit sale requires a customer'; end if;
    perform require_permission('pos.credit_sale');
    select credit_limit into v_limit from customers where id = p_customer_id;
    if v_limit > 0 and party_balance('customer', p_customer_id) + v_due > v_limit then
      perform require_permission('pos.override_credit_limit');
    end if;
  end if;

  insert into sales (id, customer_id, cashier_id, subtotal, discount_amount, total, paid_amount, notes)
  values (v_sale, p_customer_id, auth.uid(), v_subtotal, coalesce(p_discount, 0), v_total, v_paid, p_notes);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'invalid quantity'; end if;
    v_line := v_qty * (v_item->>'unit_price')::numeric - coalesce((v_item->>'discount')::numeric, 0);

    insert into sale_items (sale_id, product_id, qty, unit_price, discount_amount, line_total)
    values (v_sale, v_pid, v_qty, (v_item->>'unit_price')::numeric, coalesce((v_item->>'discount')::numeric, 0), v_line)
    returning id into v_item_id;

    v_need := v_qty;
    -- FEFO: earliest expiry first, then oldest receipt; expired batches are never sold
    for v_batch in
      select id, remaining_qty, unit_cost from product_batches
      where product_id = v_pid and remaining_qty > 0 and not is_negative_buffer
        and (expiry_date is null or expiry_date >= current_date)
      order by expiry_date asc nulls last, received_at asc
      for update
    loop
      exit when v_need <= 0;
      v_take := least(v_need, v_batch.remaining_qty);
      update product_batches set remaining_qty = remaining_qty - v_take where id = v_batch.id;
      insert into sale_item_allocations (sale_item_id, batch_id, qty, unit_cost)
        values (v_item_id, v_batch.id, v_take, v_batch.unit_cost);
      insert into stock_movements (product_id, batch_id, type, qty, unit_cost, ref_table, ref_id, created_by)
        values (v_pid, v_batch.id, 'sale', -v_take, v_batch.unit_cost, 'sales', v_sale, auth.uid());
      v_need := v_need - v_take;
    end loop;

    if v_need > 0 then
      if not p_allow_negative then
        raise exception 'insufficient stock for product % (short by %)', v_pid, v_need;
      end if;
      select id into v_neg from product_batches where product_id = v_pid and is_negative_buffer for update;
      if v_neg is null then
        select purchase_price into v_neg_cost from products where id = v_pid;
        insert into product_batches (product_id, batch_no, unit_cost, received_qty, remaining_qty, is_negative_buffer)
          values (v_pid, 'NEG-BUFFER', coalesce(v_neg_cost, 0), 0, 0, true) returning id into v_neg;
      end if;
      update product_batches set remaining_qty = remaining_qty - v_need where id = v_neg;
      insert into sale_item_allocations (sale_item_id, batch_id, qty, unit_cost)
        select v_item_id, v_neg, v_need, unit_cost from product_batches where id = v_neg;
      insert into stock_movements (product_id, batch_id, type, qty, unit_cost, ref_table, ref_id, reason, created_by)
        select v_pid, v_neg, 'sale'::movement_type, -v_need, unit_cost, 'sales', v_sale, 'negative stock authorised', auth.uid()
        from product_batches where id = v_neg;
    end if;
  end loop;

  for v_pay in select * from jsonb_array_elements(p_payments) loop
    insert into sale_payments (sale_id, method, amount)
      values (v_sale, (v_pay->>'method')::payment_method, (v_pay->>'amount')::numeric);
    insert into financial_transactions (kind, direction, amount, method, party_type, party_id, ref_table, ref_id, created_by)
      values ('sale_payment', 1, (v_pay->>'amount')::numeric, (v_pay->>'method')::payment_method,
              case when p_customer_id is null then null else 'customer'::party_type end, p_customer_id,
              'sales', v_sale, auth.uid());
  end loop;

  if v_due > 0 then
    insert into ledger_entries (party_type, party_id, amount, ref_table, ref_id, description, created_by)
      values ('customer', p_customer_id, v_due, 'sales', v_sale, 'credit sale', auth.uid());
  end if;

  return v_sale;
end $$;

-- ---------- POS: sales return ----------------------------------------
-- p_lines: [{"allocation_id":uuid,"qty":n}]. Goods go back to the SAME batch they came from.
-- Refund value = line price share, scaled by the invoice-level discount ratio.
create or replace function return_sale(
  p_sale_id uuid, p_lines jsonb, p_reason text default null, p_to_balance boolean default false,
  p_method payment_method default 'cash'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ret uuid := gen_random_uuid(); v_line jsonb; v_alloc record; v_sale sales%rowtype;
  v_qty numeric; v_refund numeric := 0; v_ratio numeric; v_unit_price numeric; v_cust uuid;
begin
  perform require_permission('pos.return');
  select * into v_sale from sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found'; end if;
  v_ratio := case when v_sale.subtotal = 0 then 1 else v_sale.total / v_sale.subtotal end;
  v_cust := v_sale.customer_id;
  if p_to_balance and v_cust is null then raise exception 'sale has no customer to credit'; end if;

  insert into sale_returns (id, sale_id, reason, refund_amount, refunded_to, created_by)
    values (v_ret, p_sale_id, p_reason, 0, case when p_to_balance then 'customer_balance' else 'cash' end, auth.uid());

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_qty := (v_line->>'qty')::numeric;
    select a.*, si.line_total, si.qty as item_qty, si.sale_id as sid, si.product_id as pid into v_alloc
    from sale_item_allocations a join sale_items si on si.id = a.sale_item_id
    where a.id = (v_line->>'allocation_id')::uuid for update of a;
    if not found or v_alloc.sid <> p_sale_id then raise exception 'allocation does not belong to this sale'; end if;
    if v_qty <= 0 or v_qty > v_alloc.qty - v_alloc.returned_qty then raise exception 'invalid return quantity'; end if;

    update sale_item_allocations set returned_qty = returned_qty + v_qty where id = v_alloc.id;
    update product_batches set remaining_qty = remaining_qty + v_qty where id = v_alloc.batch_id;
    insert into stock_movements (product_id, batch_id, type, qty, unit_cost, ref_table, ref_id, reason, created_by)
      values (v_alloc.pid, v_alloc.batch_id, 'sale_return', v_qty, v_alloc.unit_cost, 'sale_returns', v_ret, p_reason, auth.uid());
    insert into sale_return_items (return_id, allocation_id, qty) values (v_ret, v_alloc.id, v_qty);

    v_unit_price := v_alloc.line_total / v_alloc.item_qty;
    v_refund := v_refund + round(v_qty * v_unit_price * v_ratio, 2);
  end loop;

  update sale_returns set refund_amount = v_refund where id = v_ret;

  if v_refund > 0 then
    if p_to_balance then
      insert into ledger_entries (party_type, party_id, amount, ref_table, ref_id, description, created_by)
        values ('customer', v_cust, -v_refund, 'sale_returns', v_ret, 'sales return credited to balance', auth.uid());
    else
      insert into financial_transactions (kind, direction, amount, method, party_type, party_id, ref_table, ref_id, description, created_by)
        values ('refund', -1, v_refund, p_method, case when v_cust is null then null else 'customer'::party_type end, v_cust,
                'sale_returns', v_ret, p_reason, auth.uid());
    end if;
  end if;
  return v_ret;
end $$;

-- ---------- purchases -------------------------------------------------
-- p_items: [{"product_id":uuid,"batch_no":"..","expiry_date":"YYYY-MM-DD","qty":n,"unit_cost":n}]
create or replace function receive_purchase(
  p_supplier_id uuid, p_items jsonb, p_invoice_no text default null, p_discount numeric default 0,
  p_paid numeric default 0, p_method payment_method default 'cash', p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_pur uuid := gen_random_uuid(); v_item jsonb; v_batch uuid; v_subtotal numeric; v_total numeric;
  v_pid uuid; v_qty numeric; v_cost numeric; v_neg record; v_off numeric;
begin
  perform require_permission('purchases.create');
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'no items'; end if;
  select coalesce(sum(x.qty * x.unit_cost), 0) into v_subtotal
    from jsonb_to_recordset(p_items) as x(qty numeric, unit_cost numeric);
  v_total := v_subtotal - coalesce(p_discount, 0);
  if v_total < 0 then raise exception 'discount exceeds subtotal'; end if;
  if p_paid > v_total then raise exception 'paid amount exceeds invoice total'; end if;

  insert into purchases (id, supplier_id, invoice_no, subtotal, discount, total, paid_amount, notes, created_by)
    values (v_pur, p_supplier_id, p_invoice_no, v_subtotal, coalesce(p_discount, 0), v_total, p_paid, p_notes, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item->>'product_id')::uuid; v_qty := (v_item->>'qty')::numeric; v_cost := (v_item->>'unit_cost')::numeric;
    if v_qty <= 0 then raise exception 'invalid quantity'; end if;
    insert into product_batches (product_id, batch_no, supplier_id, expiry_date, unit_cost, received_qty, remaining_qty)
      values (v_pid, v_item->>'batch_no', p_supplier_id, nullif(v_item->>'expiry_date','')::date, v_cost, v_qty, v_qty)
      returning id into v_batch;
    insert into purchase_items (purchase_id, product_id, batch_id, qty, unit_cost) values (v_pur, v_pid, v_batch, v_qty, v_cost);
    insert into stock_movements (product_id, batch_id, type, qty, unit_cost, ref_table, ref_id, created_by)
      values (v_pid, v_batch, 'purchase', v_qty, v_cost, 'purchases', v_pur, auth.uid());

    -- settle any authorised negative stock first (sum of batches stays equal to sum of movements)
    select id, remaining_qty into v_neg from product_batches
      where product_id = v_pid and is_negative_buffer and remaining_qty < 0 for update;
    if found then
      v_off := least(v_qty, -v_neg.remaining_qty);
      update product_batches set remaining_qty = remaining_qty + v_off where id = v_neg.id;
      update product_batches set remaining_qty = remaining_qty - v_off where id = v_batch;
    end if;
  end loop;

  if v_total - p_paid > 0 then
    insert into ledger_entries (party_type, party_id, amount, ref_table, ref_id, description, created_by)
      values ('supplier', p_supplier_id, v_total - p_paid, 'purchases', v_pur, 'purchase on credit', auth.uid());
  end if;
  if p_paid > 0 then
    insert into financial_transactions (kind, direction, amount, method, party_type, party_id, ref_table, ref_id, created_by)
      values ('purchase_payment', -1, p_paid, p_method, 'supplier', p_supplier_id, 'purchases', v_pur, auth.uid());
  end if;
  return v_pur;
end $$;

-- ---------- inventory adjustments ------------------------------------
create or replace function adjust_stock(p_batch_id uuid, p_qty numeric, p_type movement_type, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_b product_batches%rowtype; v_signed numeric; v_id uuid := gen_random_uuid();
begin
  perform require_permission('inventory.adjust');
  if p_type not in ('adjustment_in','adjustment_out','damage','expiry_writeoff') then raise exception 'invalid adjustment type'; end if;
  if p_qty <= 0 then raise exception 'quantity must be positive'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'a reason is required'; end if;
  select * into v_b from product_batches where id = p_batch_id for update;
  if not found then raise exception 'batch not found'; end if;
  v_signed := case when p_type = 'adjustment_in' then p_qty else -p_qty end;
  if v_b.remaining_qty + v_signed < 0 and not v_b.is_negative_buffer then raise exception 'adjustment would make stock negative'; end if;
  update product_batches set remaining_qty = remaining_qty + v_signed where id = p_batch_id;
  insert into stock_movements (id, product_id, batch_id, type, qty, unit_cost, ref_table, reason, created_by)
    values (v_id, v_b.product_id, p_batch_id, p_type, v_signed, v_b.unit_cost, 'adjustment', p_reason, auth.uid());
  return v_id;
end $$;

-- ---------- finance ---------------------------------------------------
create or replace function record_party_payment(p_type party_type, p_party uuid, p_amount numeric, p_method payment_method default 'cash', p_note text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_tx uuid := gen_random_uuid();
begin
  perform require_permission('finance.record_payment');
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  insert into financial_transactions (id, kind, direction, amount, method, party_type, party_id, description, created_by)
    values (v_tx, case when p_type = 'customer' then 'customer_payment' else 'supplier_payment' end,
            case when p_type = 'customer' then 1 else -1 end, p_amount, p_method, p_type, p_party, p_note, auth.uid());
  insert into ledger_entries (party_type, party_id, amount, ref_table, ref_id, description, created_by)
    values (p_type, p_party, -p_amount, 'financial_transactions', v_tx, p_note, auth.uid());
  return v_tx;
end $$;

create or replace function record_expense(p_category text, p_amount numeric, p_method payment_method default 'cash', p_description text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_tx uuid := gen_random_uuid();
begin
  perform require_permission('finance.expense');
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  insert into financial_transactions (id, kind, direction, amount, method, category, description, created_by)
    values (v_tx, 'expense', -1, p_amount, p_method, p_category, p_description, auth.uid());
  return v_tx;
end $$;

-- corrections are new rows that cancel the old one; originals are never edited or deleted
create or replace function reverse_transaction(p_tx uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_old financial_transactions%rowtype; v_new uuid := gen_random_uuid(); v_led ledger_entries%rowtype;
begin
  perform require_permission('finance.reverse');
  if coalesce(trim(p_reason), '') = '' then raise exception 'a reason is required'; end if;
  select * into v_old from financial_transactions where id = p_tx;
  if not found then raise exception 'transaction not found'; end if;
  if v_old.kind not in ('expense','other_income','customer_payment','supplier_payment') then
    raise exception 'this transaction type is corrected through its source document (sales return / purchase), not reversed directly';
  end if;
  insert into financial_transactions (id, kind, direction, amount, method, party_type, party_id, category, description, ref_table, ref_id, reverses_id, created_by)
    values (v_new, 'reversal', -v_old.direction, v_old.amount, v_old.method, v_old.party_type, v_old.party_id, v_old.category,
            p_reason, 'financial_transactions', p_tx, p_tx, auth.uid());   -- unique(reverses_id) blocks double reversal
  if v_old.kind in ('customer_payment','supplier_payment') then
    select * into v_led from ledger_entries where ref_table = 'financial_transactions' and ref_id = p_tx and reverses_id is null;
    if found then
      insert into ledger_entries (party_type, party_id, amount, ref_table, ref_id, description, reverses_id, created_by)
        values (v_led.party_type, v_led.party_id, -v_led.amount, 'financial_transactions', v_new, p_reason, v_led.id, auth.uid());
    end if;
  end if;
  return v_new;
end $$;

-- end-of-day cash closing: expected = net CASH movements of that Cairo-local day
create or replace function close_day(p_date date, p_counted_cash numeric, p_notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_expected numeric; v_id uuid := gen_random_uuid();
begin
  perform require_permission('pos.close_day');
  select coalesce(sum(direction * amount), 0) into v_expected from financial_transactions
   where method = 'cash' and (occurred_at at time zone 'Africa/Cairo')::date = p_date;
  insert into daily_closings (id, closing_date, expected_cash, counted_cash, notes, closed_by)
    values (v_id, p_date, v_expected, p_counted_cash, p_notes, auth.uid());   -- unique(closing_date): one closing per day
  return v_id;
end $$;

-- ---------- reporting views ------------------------------------------
create or replace view v_product_stock as
  select p.id as product_id, p.name_ar, p.name_en, p.barcode, p.unit, p.selling_price, p.min_stock,
         coalesce(sum(b.remaining_qty), 0) as qty_on_hand
  from products p left join product_batches b on b.product_id = p.id
  where p.is_active and has_permission('products.view')
  group by p.id;

create or replace view v_low_stock as
  select * from v_product_stock where qty_on_hand <= min_stock;

create or replace view v_expiring_batches with (security_invoker = true) as
  select b.id as batch_id, p.name_ar, b.batch_no, b.expiry_date, b.remaining_qty,
         (b.expiry_date - current_date) as days_left, (b.expiry_date < current_date) as is_expired
  from product_batches b join products p on p.id = b.product_id
  where b.remaining_qty > 0 and not b.is_negative_buffer and b.expiry_date is not null
    and b.expiry_date <= current_date + 90;

create or replace view v_inventory_value with (security_invoker = true) as
  select coalesce(sum(remaining_qty * unit_cost), 0) as value
  from product_batches where remaining_qty > 0;

create or replace view v_customer_balances as
  select c.id, c.name, c.phone, c.village, coalesce(sum(l.amount), 0) as balance
  from customers c left join ledger_entries l on l.party_type = 'customer' and l.party_id = c.id
  where has_permission('customers.view') group by c.id;

create or replace view v_supplier_balances as
  select s.id, s.name, s.phone, coalesce(sum(l.amount), 0) as balance
  from suppliers s left join ledger_entries l on l.party_type = 'supplier' and l.party_id = s.id
  where has_permission('suppliers.view') group by s.id;

-- profit uses the real cost of the batches that were sold, net of returns
create or replace view v_sale_profit with (security_invoker = true) as
  select s.id as sale_id, s.invoice_no, s.sale_date, (s.sale_date at time zone 'Africa/Cairo')::date as sale_day,
         s.cashier_id, s.total - coalesce(r.refunds, 0) as revenue,
         coalesce(c.cogs, 0) as cogs,
         s.total - coalesce(r.refunds, 0) - coalesce(c.cogs, 0) as gross_profit
  from sales s
  left join (select si.sale_id, sum((a.qty - a.returned_qty) * a.unit_cost) as cogs
             from sale_item_allocations a join sale_items si on si.id = a.sale_item_id group by si.sale_id) c on c.sale_id = s.id
  left join (select sale_id, sum(refund_amount) as refunds from sale_returns group by sale_id) r on r.sale_id = s.id;

create or replace view v_daily_sales with (security_invoker = true) as
  select sale_day, count(*) as invoices, sum(revenue) as revenue, sum(gross_profit) as gross_profit
  from v_sale_profit group by sale_day;

-- ---------- row level security ---------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
    ('products','products'),('manufacturers','products'),
    ('product_batches','inventory'),('stock_movements','inventory'),
    ('customers','customers'),('suppliers','suppliers'),
    ('purchases','purchases'),('purchase_items','purchases'),
    ('sales','pos'),('sale_items','pos'),('sale_payments','pos'),('sale_returns','pos'),('sale_return_items','pos'),
    ('sale_item_allocations','reports'),
    ('financial_transactions','finance'),('ledger_entries','finance'),('daily_closings','finance'),
    ('crop_cycles','crm'),('field_observations','crm'),('observation_photos','crm'),
    ('treatment_recommendations','crm'),('follow_ups','crm'),
    ('audit_log','audit'),('settings','settings')
  ) as t(tbl, area)
  loop
    execute format('alter table %I enable row level security', r.tbl);
    execute format('create policy %I on %I for select to authenticated using (has_permission(%L))',
                   r.tbl || '_select', r.tbl, r.area || '.view');
  end loop;

  -- master data the UI may write directly (permission-gated); no DELETE anywhere: deactivate instead
  for r in select * from (values
    ('products','products'),('manufacturers','products'),('customers','customers'),('suppliers','suppliers'),
    ('crop_cycles','crm'),('field_observations','crm'),('observation_photos','crm'),
    ('treatment_recommendations','crm'),('follow_ups','crm'),('settings','settings')
  ) as t(tbl, area)
  loop
    execute format('create policy %I on %I for insert to authenticated with check (has_permission(%L))', r.tbl || '_ins', r.tbl, r.area || '.manage');
    execute format('create policy %I on %I for update to authenticated using (has_permission(%L)) with check (has_permission(%L))', r.tbl || '_upd', r.tbl, r.area || '.manage', r.area || '.manage');
  end loop;
end $$;

alter table profiles enable row level security;
create policy profiles_select on profiles for select to authenticated using (id = auth.uid() or has_permission('users.manage'));
create policy profiles_update on profiles for update to authenticated using (has_permission('users.manage')) with check (has_permission('users.manage'));

alter table permissions enable row level security;
create policy permissions_select on permissions for select to authenticated using (true);
alter table role_permissions enable row level security;
create policy role_permissions_select on role_permissions for select to authenticated using (true);
create policy role_permissions_write on role_permissions for all to authenticated using (has_permission('users.manage')) with check (has_permission('users.manage'));
alter table user_permissions enable row level security;
create policy user_permissions_select on user_permissions for select to authenticated using (user_id = auth.uid() or has_permission('users.manage'));
create policy user_permissions_write on user_permissions for all to authenticated using (has_permission('users.manage')) with check (has_permission('users.manage'));

-- defence in depth: transactional tables are writable ONLY through the functions above
revoke all on all tables in schema public from anon;
revoke insert, update, delete on
  product_batches, stock_movements, purchases, purchase_items, sales, sale_items, sale_item_allocations,
  sale_payments, sale_returns, sale_return_items, financial_transactions, ledger_entries, daily_closings, audit_log
  from authenticated;
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
