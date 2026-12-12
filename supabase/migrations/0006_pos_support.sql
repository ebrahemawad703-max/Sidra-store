-- =====================================================================
-- SIDRA | 0006 POS support: sellable stock view + POS/invoice configuration
-- Run after 0005. NOT YET EXECUTED against a real database.
-- =====================================================================

-- what the POS screen lists. sellable_qty ignores expired batches and the negative buffer,
-- exactly like create_sale does. No cost columns here.
create or replace view v_pos_products as
  select p.id, p.name_ar, p.name_en, p.commercial_name, p.barcode, p.unit,
         p.selling_price, p.wholesale_price, p.min_stock,
         coalesce(sum(b.remaining_qty) filter (
           where b.remaining_qty > 0 and not b.is_negative_buffer
             and (b.expiry_date is null or b.expiry_date >= current_date)), 0) as sellable_qty
  from products p left join product_batches b on b.product_id = p.id
  where p.is_active and has_permission('pos.sell')
  group by p.id;

-- default tax/service switches and business identity, readable by cashiers (who cannot read `settings`)
create or replace function pos_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when has_permission('pos.sell') or has_permission('pos.view') then jsonb_build_object(
    'tax',      coalesce((select value from settings where key = 'tax'),     '{"enabled":false,"rate":0,"applies_to_service":true}'::jsonb),
    'service',  coalesce((select value from settings where key = 'service'), '{"enabled":false,"rate":0}'::jsonb),
    'business', coalesce((select value from settings where key = 'business'), '{}'::jsonb)
  ) end;
$$;

revoke all on v_pos_products from anon;
revoke execute on function pos_config() from public, anon;
grant  execute on function pos_config() to authenticated;
