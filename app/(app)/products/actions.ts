'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession } from '@/lib/session';
import { pgMessage } from '@/lib/labels';
import type { FormState } from '@/components/action-form';

const num = (min = 0) => z.coerce.number().min(min, 'القيمة لا يمكن أن تكون سالبة');
const schema = z.object({
  id: z.string().uuid().nullable(),
  name_ar: z.string().trim().min(1, 'اسم المنتج بالعربي مطلوب'),
  category: z.enum(['insecticide', 'fungicide', 'herbicide', 'fertilizer', 'seed', 'growth_regulator', 'other']),
  unit: z.string().trim().min(1, 'الوحدة مطلوبة'),
  selling_price: num(), wholesale_price: num(), min_stock: num(),
  reference_cost: num().nullable(),
});

export async function saveProduct(_prev: FormState, fd: FormData): Promise<FormState> {
  const { supabase, permissions } = await getSession();
  if (!permissions.has('products.manage')) return { error: 'ليست لديك صلاحية تعديل المنتجات.' };

  const t = (k: string) => { const v = String(fd.get(k) ?? '').trim(); return v === '' ? null : v; };
  const canCost = permissions.has('inventory.view');
  const parsed = schema.safeParse({
    id: t('id'), name_ar: fd.get('name_ar') ?? '', category: fd.get('category'), unit: fd.get('unit') ?? '',
    selling_price: fd.get('selling_price') || 0, wholesale_price: fd.get('wholesale_price') || 0, min_stock: fd.get('min_stock') || 0,
    reference_cost: canCost && fd.get('reference_cost') !== null ? (fd.get('reference_cost') || 0) : null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;

  let manufacturer_id: string | null = null;
  const manufacturer = t('manufacturer');
  if (manufacturer) {
    const { data, error } = await supabase.from('manufacturers').upsert({ name: manufacturer }, { onConflict: 'name' }).select('id').single();
    if (error) return { error: pgMessage(error) };
    manufacturer_id = data.id;
  }

  const row: Record<string, unknown> = {
    name_ar: d.name_ar, name_en: t('name_en'), commercial_name: t('commercial_name'), active_ingredient: t('active_ingredient'),
    manufacturer_id, category: d.category, concentration: t('concentration'), formulation: t('formulation'), unit: d.unit,
    selling_price: d.selling_price, wholesale_price: d.wholesale_price, barcode: t('barcode'), min_stock: d.min_stock,
    usage_instructions: t('usage_instructions'), safety_precautions: t('safety_precautions'),
    registration_no: t('registration_no'), registration_info: t('registration_info'),
  };
  if (d.id) row.is_active = fd.get('is_active') === 'on';

  let id = d.id;
  if (id) {
    const { error } = await supabase.from('products').update(row).eq('id', id);
    if (error) return { error: pgMessage(error) };
  } else {
    const { data, error } = await supabase.from('products').insert(row).select('id').single();
    if (error) return { error: pgMessage(error) };
    id = data.id;
  }

  if (canCost && d.reference_cost !== null) {
    const { error } = await supabase.from('product_costs').upsert({ product_id: id, reference_cost: d.reference_cost }, { onConflict: 'product_id' });
    if (error) return { error: pgMessage(error) };
  }

  revalidatePath('/products');
  redirect('/products');
}
