'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { pgMessage } from '@/lib/labels';
import type { FormState } from '@/components/action-form';

const customerSchema = z.object({
  id: z.string().uuid().nullable(), name: z.string().trim().min(1, 'اسم العميل مطلوب'),
  farm: z.coerce.number().min(0).nullable(), limit: z.coerce.number().min(0, 'حد الائتمان لا يكون سالبًا'),
});

export async function saveCustomer(_p: FormState, fd: FormData): Promise<FormState> {
  const t = (k: string) => { const v = String(fd.get(k) ?? '').trim(); return v === '' ? null : v; };
  const parsed = customerSchema.safeParse({ id: t('id'), name: fd.get('name') ?? '', farm: t('farm_size_feddan'), limit: fd.get('credit_limit') || 0 });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const crops = (t('main_crops') ?? '').split(/[,،]/).map((c) => c.trim()).filter(Boolean);
  const row: Record<string, unknown> = { name: d.name, phone: t('phone'), village: t('village'), farm_size_feddan: d.farm, main_crops: crops,
    credit_limit: d.limit, notes: t('notes') };
  if (d.id) row.is_active = fd.get('is_active') === 'on';

  const supabase = await createClient();
  const { error } = d.id ? await supabase.from('customers').update(row).eq('id', d.id) : await supabase.from('customers').insert(row);
  if (error) return { error: pgMessage(error) };
  revalidatePath('/customers');
  redirect('/customers');
}

const paySchema = z.object({
  type: z.enum(['customer', 'supplier']), party: z.string().uuid(),
  amount: z.coerce.number().positive('المبلغ يجب أن يكون أكبر من صفر'),
  method: z.enum(['cash', 'card', 'bank_transfer', 'wallet']), note: z.string().max(300).optional(),
});

// customer paying us (reduces what they owe) or us paying a supplier
export async function recordPartyPayment(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = paySchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_party_payment', {
    p_type: d.type, p_party: d.party, p_amount: d.amount, p_method: d.method, p_note: d.note || null,
  });
  if (error) return { error: pgMessage(error) };
  revalidatePath('/customers'); revalidatePath('/suppliers'); revalidatePath(`/customers/${d.party}`);
  return { ok: 'تم تسجيل الدفعة.' };
}
