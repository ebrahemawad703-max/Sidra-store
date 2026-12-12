-- =====================================================================
-- SIDRA | 0005 helpers for the app: my_permissions(), dashboard_summary()
-- Run after 0004. NOT YET EXECUTED against a real database.
-- =====================================================================

-- effective permissions of the signed-in user (role defaults + per-user overrides)
create or replace function my_permissions() returns setof text
language sql stable security definer set search_path = public as $$
  select p.code from permissions p
  where has_permission(p.code);
$$;

-- every block is NULL when the caller lacks the permission for it
create or replace function dashboard_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_month date := date_trunc('month', now() at time zone 'Africa/Cairo')::date;
  v_sales boolean := has_permission('pos.view');
  v_reports boolean := has_permission('reports.view');
  v_stock boolean := has_permission('inventory.view');
  v_fin boolean := has_permission('finance.view');
  v_gross numeric; v_exp numeric;
begin
  if not (v_sales or v_reports or v_stock or v_fin or has_permission('products.view')) then
    raise exception 'permission denied: dashboard' using errcode = '42501';
  end if;

  if v_reports then
    select coalesce(sum(gross_profit), 0) into v_gross from v_sale_profit where sale_day >= v_month;
  end if;
  if v_fin then
    -- expenses net of their reversals
    select coalesce(-sum(f.direction * f.amount), 0) into v_exp
    from financial_transactions f
    where (f.occurred_at at time zone 'Africa/Cairo')::date >= v_month
      and (f.kind = 'expense'
           or (f.kind = 'reversal' and exists (select 1 from financial_transactions o where o.id = f.reverses_id and o.kind = 'expense')));
  end if;

  return jsonb_build_object(
    'today_sales',   case when v_sales then (select coalesce(sum(revenue), 0) from v_sale_profit where sale_day = v_today) end,
    'today_invoices',case when v_sales then (select count(*) from sales where (sale_date at time zone 'Africa/Cairo')::date = v_today) end,
    'month_sales',   case when v_sales then (select coalesce(sum(revenue), 0) from v_sale_profit where sale_day >= v_month) end,
    'month_purchases', case when has_permission('purchases.view') then (select coalesce(sum(total), 0) from purchases where purchase_date >= v_month) end,
    'month_gross_profit', case when v_reports then v_gross end,
    'month_expenses', case when v_fin then v_exp end,
    'month_net_profit', case when v_reports and v_fin then v_gross - v_exp end,
    'inventory_value', case when v_stock then (select coalesce(sum(remaining_qty * unit_cost), 0) from product_batches where remaining_qty > 0) end,
    'low_stock_count', case when has_permission('products.view') then (select count(*) from v_low_stock) end,
    'expired_batches', case when v_stock then (select count(*) from product_batches where remaining_qty > 0 and not is_negative_buffer and expiry_date < current_date) end,
    'expiring_soon_batches', case when v_stock then (select count(*) from product_batches where remaining_qty > 0 and not is_negative_buffer and expiry_date between current_date and current_date + 90) end,
    'customer_debts', case when v_fin then (select coalesce(sum(b), 0) from (select sum(amount) b from ledger_entries where party_type = 'customer' group by party_id having sum(amount) > 0) t) end,
    'supplier_debts', case when v_fin then (select coalesce(sum(b), 0) from (select sum(amount) b from ledger_entries where party_type = 'supplier' group by party_id having sum(amount) > 0) t) end,
    'top_products', case when v_sales then (
        select coalesce(jsonb_agg(t), '[]'::jsonb) from (
          select p.name_ar, sum(si.qty) as qty, sum(si.line_total) as amount
          from sale_items si join sales s on s.id = si.sale_id join products p on p.id = si.product_id
          where s.sale_date >= now() - interval '30 days'
          group by p.name_ar order by sum(si.qty) desc limit 5) t) end,
    'sales_series', case when v_sales then (
        select coalesce(jsonb_agg(t order by t.day), '[]'::jsonb) from (
          select d::date as day, coalesce((select sum(revenue) from v_sale_profit where sale_day = d::date), 0) as revenue
          from generate_series(v_today - 13, v_today, interval '1 day') d) t) end
  );
end $$;

revoke execute on function my_permissions(), dashboard_summary() from public, anon;
grant  execute on function my_permissions(), dashboard_summary() to authenticated;
