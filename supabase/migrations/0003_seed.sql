-- =====================================================================
-- SIDRA | 0003 seed: permission catalogue, default role matrix, demo data
-- Demo data is FICTIONAL (placeholder commercial names / registration numbers
-- / no application rates). Remove the "demo" section before going live.
-- NOT YET EXECUTED against a real database.
-- =====================================================================

insert into permissions (code, description_ar) values
  ('products.view','عرض المنتجات'),('products.manage','إضافة وتعديل المنتجات'),
  ('inventory.view','عرض المخزون والدفعات والتكلفة'),('inventory.adjust','تسويات المخزون والتالف'),
  ('inventory.allow_negative','السماح بالبيع بالسالب'),
  ('customers.view','عرض العملاء وأرصدتهم'),('customers.manage','إضافة وتعديل العملاء'),
  ('suppliers.view','عرض الموردين وأرصدتهم'),('suppliers.manage','إضافة وتعديل الموردين'),
  ('purchases.view','عرض فواتير الشراء'),('purchases.create','تسجيل فواتير الشراء'),
  ('pos.view','عرض فواتير البيع'),('pos.sell','البيع من نقطة البيع'),('pos.discount','تطبيق خصم'),
  ('pos.credit_sale','البيع الآجل'),('pos.override_credit_limit','تجاوز حد الائتمان'),
  ('pos.return','مرتجعات المبيعات'),('pos.close_day','إقفال اليومية'),
  ('finance.view','عرض الحسابات والمعاملات المالية'),('finance.record_payment','تسجيل دفعات العملاء والموردين'),
  ('finance.expense','تسجيل المصروفات'),('finance.reverse','عكس قيد مالي'),
  ('crm.view','عرض المتابعة الزراعية'),('crm.manage','إدارة المتابعة الزراعية'),
  ('crm.approve_recommendation','اعتماد التوصيات الفنية (أخصائي زراعي فقط)'),
  ('reports.view','عرض التقارير والأرباح'),('audit.view','عرض سجل النشاط'),
  ('users.manage','إدارة المستخدمين والصلاحيات'),('settings.view','عرض الإعدادات'),('settings.manage','تعديل الإعدادات')
on conflict do nothing;

-- owner: everything
insert into role_permissions select 'owner', code from permissions on conflict do nothing;

-- manager
insert into role_permissions select 'manager', unnest(array[
  'products.view','products.manage','inventory.view','inventory.adjust','inventory.allow_negative',
  'customers.view','customers.manage','suppliers.view','suppliers.manage','purchases.view','purchases.create',
  'pos.view','pos.sell','pos.discount','pos.credit_sale','pos.override_credit_limit','pos.return','pos.close_day',
  'finance.view','finance.record_payment','finance.expense','crm.view','crm.manage','reports.view','settings.view'
]) on conflict do nothing;

-- sales employee (no cost/inventory-value visibility via the API: no inventory.view, no reports.view)
insert into role_permissions select 'sales', unnest(array[
  'products.view','customers.view','customers.manage','pos.view','pos.sell','pos.discount','pos.credit_sale',
  'crm.view','crm.manage'
]) on conflict do nothing;

-- accountant
insert into role_permissions select 'accountant', unnest(array[
  'products.view','inventory.view','customers.view','suppliers.view','purchases.view','pos.view','pos.close_day',
  'finance.view','finance.record_payment','finance.expense','finance.reverse','reports.view','audit.view'
]) on conflict do nothing;

insert into settings (key, value) values
  ('business', '{"name_ar":"سدرة للتنمية الزراعية","name_en":"SIDRA – For Agricultural Development","owner":"م. إبراهيم عوض","city":"برج العرب","currency":"EGP","timezone":"Africa/Cairo"}'),
  ('inventory', '{"expiry_alert_days":90,"block_expired_sales":true}')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- DEMO DATA (delete before production)
-- ---------------------------------------------------------------------
insert into manufacturers (id, name) values
  ('00000000-0000-0000-0000-0000000000a1','شركة تجريبية للمبيدات'),
  ('00000000-0000-0000-0000-0000000000a2','شركة تجريبية للأسمدة');

insert into suppliers (id, name, phone, address) values
  ('00000000-0000-0000-0000-0000000000b1','مورد تجريبي – المبيدات','01000000001','الإسكندرية'),
  ('00000000-0000-0000-0000-0000000000b2','مورد تجريبي – الأسمدة والبذور','01000000002','البحيرة');

insert into products (id, name_ar, name_en, commercial_name, active_ingredient, manufacturer_id, category, concentration, formulation, unit,
                      purchase_price, selling_price, wholesale_price, barcode, min_stock, registration_no) values
 ('00000000-0000-0000-0000-0000000000c1','مبيد حشري تجريبي','Demo Insecticide','ديمو-حشري','Imidacloprid','00000000-0000-0000-0000-0000000000a1','insecticide','20%','SL','لتر',  520, 640, 600,'6220000000011', 10,'DEMO-0001'),
 ('00000000-0000-0000-0000-0000000000c2','مبيد فطري تجريبي','Demo Fungicide','ديمو-فطري','Mancozeb','00000000-0000-0000-0000-0000000000a1','fungicide','80%','WP','كجم', 140, 185, 170,'6220000000028', 20,'DEMO-0002'),
 ('00000000-0000-0000-0000-0000000000c3','مبيد حشائش تجريبي','Demo Herbicide','ديمو-حشائش','Glyphosate','00000000-0000-0000-0000-0000000000a1','herbicide','48%','SL','لتر', 160, 210, 195,'6220000000035', 10,'DEMO-0003'),
 ('00000000-0000-0000-0000-0000000000c4','سماد مركب 20-20-20','NPK 20-20-20','ديمو-NPK','NPK','00000000-0000-0000-0000-0000000000a2','fertilizer','20-20-20','WSP','كجم',  62,  80,  74,'6220000000042', 100,null),
 ('00000000-0000-0000-0000-0000000000c5','بذور طماطم هجين','Hybrid Tomato Seeds','ديمو-طماطم',null,'00000000-0000-0000-0000-0000000000a2','seed',null,null,'عبوة', 850, 1050, 980,'6220000000059', 5,null),
 ('00000000-0000-0000-0000-0000000000c6','منظم نمو تجريبي','Demo Growth Regulator','ديمو-نمو','Gibberellic acid','00000000-0000-0000-0000-0000000000a2','growth_regulator','10%','SP','عبوة', 45, 65, 58,'6220000000066', 10,'DEMO-0006');

-- opening batches (two batches for product c1 and c2 to exercise FEFO)
insert into product_batches (id, product_id, batch_no, supplier_id, expiry_date, unit_cost, received_qty, remaining_qty) values
 ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000c1','B-2501','00000000-0000-0000-0000-0000000000b1', current_date + 60,  510, 20, 20),
 ('00000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-0000000000c1','B-2601','00000000-0000-0000-0000-0000000000b1', current_date + 540, 525, 30, 30),
 ('00000000-0000-0000-0000-0000000000d3','00000000-0000-0000-0000-0000000000c2','F-2501','00000000-0000-0000-0000-0000000000b1', current_date + 25,  135, 15, 15),
 ('00000000-0000-0000-0000-0000000000d4','00000000-0000-0000-0000-0000000000c2','F-2602','00000000-0000-0000-0000-0000000000b1', current_date + 700, 142, 60, 60),
 ('00000000-0000-0000-0000-0000000000d5','00000000-0000-0000-0000-0000000000c3','H-2601','00000000-0000-0000-0000-0000000000b1', current_date + 600, 158, 8, 8),   -- below min_stock => low-stock alert
 ('00000000-0000-0000-0000-0000000000d6','00000000-0000-0000-0000-0000000000c4','N-2601','00000000-0000-0000-0000-0000000000b2', current_date + 900, 61, 400, 400),
 ('00000000-0000-0000-0000-0000000000d7','00000000-0000-0000-0000-0000000000c5','S-2601','00000000-0000-0000-0000-0000000000b2', current_date + 300, 840, 12, 12),
 ('00000000-0000-0000-0000-0000000000d8','00000000-0000-0000-0000-0000000000c6','G-2501','00000000-0000-0000-0000-0000000000b2', current_date - 10, 44, 5, 5);   -- already expired => never sold

insert into stock_movements (product_id, batch_id, type, qty, unit_cost, reason)
  select product_id, id, 'purchase', received_qty, unit_cost, 'demo opening stock' from product_batches;

insert into customers (id, name, phone, village, farm_size_feddan, main_crops, credit_limit) values
 ('00000000-0000-0000-0000-0000000000e1','عميل تجريبي – أحمد','01100000001','النوبارية', 12, array['طماطم','خيار'], 20000),
 ('00000000-0000-0000-0000-0000000000e2','عميل تجريبي – محمود','01100000002','برج العرب', 5,  array['زيتون'], 0),
 ('00000000-0000-0000-0000-0000000000e3','عميل تجريبي – سعيد','01100000003','العامرية', 30, array['قمح','برسيم'], 50000);

insert into crop_cycles (id, customer_id, crop, variety, planting_date, area_feddan, soil_type, irrigation_system, growth_stage) values
 ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000e1','طماطم','هجين تجريبي', current_date - 35, 4, 'رملية','تنقيط','نمو خضري');

insert into follow_ups (cycle_id, due_date, note) values
 ('00000000-0000-0000-0000-0000000000f1', current_date + 7, 'زيارة متابعة ميدانية');

-- Demo users: create them in Supabase Auth (Dashboard > Authentication > Users). The FIRST user becomes the
-- active owner automatically. Then promote others, e.g.:
--   update profiles set role='manager', is_active=true where id='<uuid>';
--   update profiles set is_specialist=true where id='<owner uuid>';   -- Eng. Ibrahim, if he approves recommendations
