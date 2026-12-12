-- =====================================================================
-- SIDRA | 0004  (A) product cost moved to a permission-gated table
--               (B) optional service charge + tax with variable rates
-- Run AFTER 0001-0003. NOT YET EXECUTED against a real database.
-- =====================================================================

-- ---------- (A) cost price separation ---------------------------------
create table product_costs (
  product_id     uuid primary key references products(id),
  reference_cost numeric(14,2) not null default 0 check (reference_cost >= 0),
  updated_at     timestamptz not null default now()
);
insert into product_costs (product_id, reference_cost) select id, purchase_price from products;
alter table products drop column purchase_price;

alter table product_costs enable row level security;
create policy product_costs_select on product_costs for select to authenticated
  using (has_permission('inventory.view'));
create policy product_costs_ins on product_costs for insert to authenticated
  with check (has_permission('products.manage') and has_permission('inventory.view'));
create policy product_costs_upd on product_costs for update to authenticated
  using (has_permission('products.manage') and has_permission('inventory.view'))
  with check (has_permission('products.manage') and has_permission('inventory.view'));
create trigger product_costs_audit after insert or update or delete on product_costs
  for each row execute function audit_row();
create trigger product_costs_touch before update on product_costs
  for each row execute function touch_updated_at();

-- ---------- (B) tax & service charge ----------------------------------
-- Settings hold the DEFAULT on/off state and rate. The cashier can switch either off per invoice;
-- using a rate other than 0 or the default needs the 'pos.change_rates' permission.
insert into settings (key, value) values
  ('service', '{"enabled": false, "rate": 0}'),
  ('tax',     '{"enabled": false, "rate": 14, "applies_to_service": true}')   -- rate is an editable default: confirm with your accountant
on conflict (key) do nothing;

insert into permissions (code, description_ar) values
  ('pos.change_rates', 'تغيير نسبة الضريبة أو الخدمة في الفاتورة')
on conflict do nothing;
insert into role_permissions values ('owner','pos.change_rates'), ('manager','pos.change_rates') on conflict do nothing;

alter table sales
  add column service_rate   numeric(5,2)  not null default 0 check (service_rate between 0 and 100),
  add column service_amount numeric(14,2) not null default 0 check (service_amount >= 0),
  add column tax_rate       numeric(5,2)  not null default 0 check (tax_rate between 0 and 100),
  add column tax_amount     numeric(14,2) not null default 0 check (tax_amount >= 0);
alter table sales add constraint sales_total_check
  check (total = subtotal - discount_amount + service_amount + tax_amount);
alter table sale_returns add column tax_refund numeric(14,2) not null default 0 check (tax_refund >= 0);

-- ---------- create_sale with service + tax ------------------------------
-- order of calculation:  net = subtotal - discount
--                        service = net * service_rate
--                        tax = (net [+ service if settings.tax.applies_to_service]) * tax_rate
--                        total = net + service + tax
drop function if exists create_sale(uuid, jsonb, jsonb, numeric, boolean, text);

create or replace function create_sale(
  p_customer_id    uuid,
  p_items          jsonb,
  p_payments       jsonb   default '[]'::jsonb,
  p_discount       numeric default 0,
  p_service_rate   numeric default 0,
  p_tax_rate       numeric default 0,
  p_allow_negative boolean default false,
  p_notes          text    default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_sale uuid := gen_random_uuid();
  v_item jsonb; v_item_id uuid; v_batch record; v_pay jsonb;
  v_pid uuid; v_qty numeric; v_need numeric; v_take numeric; v_line numeric;
  v_subtotal numeric; v_net numeric; v_service numeric; v_tax numeric; v_total numeric;
  v_paid numeric := 0; v_due numeric;
  v_neg uuid; v_neg_cost numeric; v_limit numeric; v_cfg jsonb; v_def numeric; v_applies boolean;
begin
  perform require_permission('pos.sell');
  if p_allow_negative then perform require_permission('inventory.allow_negative'); end if;
  if coalesce(p_discount, 0) > 0 then perform require_permission('pos.discount'); end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'cart is empty'; end if;
  if p_service_rate < 0 or p_service_rate > 100 or p_tax_rate < 0 or p_tax_rate > 100 then
    raise exception 'rates must be between 0 and 100';
  end if;

  -- rates: 0 (switched off) or the configured default are free; anything else needs permission
  select value into v_cfg from settings where key = 'service';
  v_def := case when coalesce((v_cfg->>'enabled')::boolean, false) then coalesce((v_cfg->>'rate')::numeric, 0) else 0 end;
  if p_service_rate not in (0, v_def) then perform require_permission('pos.change_rates'); end if;

  select value into v_cfg from settings where key = 'tax';
  v_def := case when coalesce((v_cfg->>'enabled')::boolean, false) then coalesce((v_cfg->>'rate')::numeric, 0) else 0 end;
  v_applies := coalesce((v_cfg->>'applies_to_service')::boolean, true);
  if p_tax_rate not in (0, v_def) then perform require_permission('pos.change_rates'); end if;

  select coalesce(sum(round((x.qty * x.unit_price) - coalesce(x.discount, 0), 2)), 0) into v_subtotal
  from jsonb_to_recordset(p_items) as x(product_id uuid, qty numeric, unit_price numeric, discount numeric);
  v_net := v_subtotal - coalesce(p_discount, 0);
  if v_net < 0 then raise exception 'discount exceeds subtotal'; end if;
  v_service := round(v_net * p_service_rate / 100, 2);
  v_tax     := round((v_net + case when v_applies then v_service else 0 end) * p_tax_rate / 100, 2);
  v_total   := v_net + v_service + v_tax;

  select coalesce(sum(x.amount), 0) into v_paid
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

  insert into sales (id, customer_id, cashier_id, subtotal, discount_amount, service_rate, service_amount,
                     tax_rate, tax_amount, total, paid_amount, notes)
  values (v_sale, p_customer_id, auth.uid(), v_subtotal, coalesce(p_discount, 0), p_service_rate, v_service,
          p_tax_rate, v_tax, v_total, v_paid, p_notes);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'invalid quantity'; end if;
    v_line := round(v_qty * (v_item->>'unit_price')::numeric - coalesce((v_item->>'discount')::numeric, 0), 2);

    insert into sale_items (sale_id, product_id, qty, unit_price, discount_amount, line_total)
    values (v_sale, v_pid, v_qty, (v_item->>'unit_price')::numeric, coalesce((v_item->>'discount')::numeric, 0), v_line)
    returning id into v_item_id;

    v_need := v_qty;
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
        select reference_cost into v_neg_cost from product_costs where product_id = v_pid;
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

-- ---------- return_sale: refund share now includes service + tax --------
create or replace function return_sale(
  p_sale_id uuid, p_lines jsonb, p_reason text default null, p_to_balance boolean default false,
  p_method payment_method default 'cash'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ret uuid := gen_random_uuid(); v_line jsonb; v_alloc record; v_sale sales%rowtype;
  v_qty numeric; v_refund numeric := 0; v_ratio numeric; v_unit_price numeric; v_cust uuid; v_tax_refund numeric;
begin
  perform require_permission('pos.return');
  select * into v_sale from sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found'; end if;
  -- total/subtotal carries invoice discount, service charge and tax proportionally into the refund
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

  v_tax_refund := case when v_sale.total = 0 then 0 else round(v_refund * v_sale.tax_amount / v_sale.total, 2) end;
  update sale_returns set refund_amount = v_refund, tax_refund = v_tax_refund where id = v_ret;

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

-- ---------- reporting: revenue excludes tax (tax is owed to the authority, not income) ----------
create or replace view v_sale_profit with (security_invoker = true) as
  select s.id as sale_id, s.invoice_no, s.sale_date, (s.sale_date at time zone 'Africa/Cairo')::date as sale_day,
         s.cashier_id,
         (s.total - s.tax_amount) - (coalesce(r.refunds, 0) - coalesce(r.tax_refunds, 0)) as revenue,
         coalesce(c.cogs, 0) as cogs,
         (s.total - s.tax_amount) - (coalesce(r.refunds, 0) - coalesce(r.tax_refunds, 0)) - coalesce(c.cogs, 0) as gross_profit
  from sales s
  left join (select si.sale_id, sum((a.qty - a.returned_qty) * a.unit_cost) as cogs
             from sale_item_allocations a join sale_items si on si.id = a.sale_item_id group by si.sale_id) c on c.sale_id = s.id
  left join (select sale_id, sum(refund_amount) as refunds, sum(tax_refund) as tax_refunds
             from sale_returns group by sale_id) r on r.sale_id = s.id;

create or replace view v_tax_summary with (security_invoker = true) as
  select (s.sale_date at time zone 'Africa/Cairo')::date as sale_day,
         sum(s.tax_amount - coalesce(r.tax_refunds, 0)) as net_tax_collected,
         sum(s.service_amount)                           as service_charged,
         sum(s.total)                                    as invoiced_total
  from sales s
  left join (select sale_id, sum(tax_refund) as tax_refunds from sale_returns group by sale_id) r on r.sale_id = s.id
  group by 1;

-- re-apply grants for the objects created in this migration
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
