'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession } from '@/lib/session';
import { pgMessage } from '@/lib/labels';
import type { FormState } from '@/components/action-form';

const t = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? '').trim(); return v === '' ? null : v; };
const uuid = z.string().uuid();

export async function saveCycle(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase, user } = await getSession();
  const parsed = z.object({
    id: uuid.nullable(), customer_id: uuid, crop: z.string().trim().min(1, 'اسم المحصول مطلوب'),
    area: z.coerce.number().min(0).nullable(),
  }).safeParse({ id: t(fd, 'id'), customer_id: fd.get('customer_id'), crop: fd.get('crop') ?? '', area: t(fd, 'area_feddan') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'اختر العميل واكتب المحصول' };
  const d = parsed.data;

  const row: Record<string, unknown> = { customer_id: d.customer_id, crop: d.crop, variety: t(fd, 'variety'), planting_date: t(fd, 'planting_date'),
    area_feddan: d.area, soil_type: t(fd, 'soil_type'), irrigation_system: t(fd, 'irrigation_system'), growth_stage: t(fd, 'growth_stage') };
  if (d.id) row.status = String(fd.get('status') ?? 'active'); else row.created_by = user.id;

  if (d.id) {
    const { error } = await supabase.from('crop_cycles').update(row).eq('id', d.id);
    if (error) return { error: pgMessage(error) };
    revalidatePath(`/crm/${d.id}`);
    return { ok: 'تم حفظ التعديل.' };
  }
  const { data, error } = await supabase.from('crop_cycles').insert(row).select('id').single();
  if (error) return { error: pgMessage(error) };
  redirect(`/crm/${data.id}`);
}

export async function addObservation(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase, user } = await getSession();
  const cycle = uuid.safeParse(fd.get('cycle_id'));
  if (!cycle.success) return { error: 'دورة غير صالحة' };
  if (!t(fd, 'problems') && !t(fd, 'pest_disease') && !t(fd, 'notes')) return { error: 'اكتب ملاحظة واحدة على الأقل.' };
  const { error } = await supabase.from('field_observations').insert({
    cycle_id: cycle.data, observed_at: t(fd, 'observed_at') ?? undefined, problems: t(fd, 'problems'),
    pest_disease: t(fd, 'pest_disease'), notes: t(fd, 'notes'), created_by: user.id });
  if (error) return { error: pgMessage(error) };
  revalidatePath(`/crm/${cycle.data}`);
  return { ok: 'تمت إضافة الملاحظة.' };
}

// Recommendations are typed by a person; nothing here generates doses or mixtures.
export async function addRecommendation(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await getSession();
  const cycle = uuid.safeParse(fd.get('cycle_id'));
  const text = t(fd, 'recommendation');
  if (!cycle.success || !text) return { error: 'اكتب نص التوصية.' };
  const product = t(fd, 'product_id');
  const { error } = await supabase.from('treatment_recommendations').insert({
    cycle_id: cycle.data, product_id: product && uuid.safeParse(product).success ? product : null, recommendation: text, status: 'draft' });
  if (error) return { error: pgMessage(error) };
  revalidatePath(`/crm/${cycle.data}`);
  return { ok: 'حُفظت التوصية كمسودة بانتظار اعتماد الأخصائي.' };
}

export async function setRecommendationStatus(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await getSession();
  const parsed = z.object({ id: uuid, cycle: uuid, status: z.enum(['approved', 'rejected', 'draft']) })
    .safeParse({ id: fd.get('id'), cycle: fd.get('cycle_id'), status: fd.get('status') });
  if (!parsed.success) return { error: 'بيانات غير صالحة' };
  const { error } = await supabase.from('treatment_recommendations').update({ status: parsed.data.status }).eq('id', parsed.data.id);
  if (error) {
    if (error.message.includes('specialist')) return { error: 'الاعتماد للأخصائي الزراعي المؤهل فقط.' };
    return { error: pgMessage(error) };
  }
  revalidatePath(`/crm/${parsed.data.cycle}`);
  return { ok: 'تم التحديث.' };
}

export async function addFollowUp(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await getSession();
  const cycle = uuid.safeParse(fd.get('cycle_id'));
  const due = t(fd, 'due_date');
  if (!cycle.success || !due) return { error: 'اختر تاريخ المتابعة.' };
  const { error } = await supabase.from('follow_ups').insert({ cycle_id: cycle.data, due_date: due, note: t(fd, 'note') });
  if (error) return { error: pgMessage(error) };
  revalidatePath(`/crm/${cycle.data}`); revalidatePath('/crm');
  return { ok: 'تمت إضافة موعد المتابعة.' };
}

export async function completeFollowUp(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await getSession();
  const id = uuid.safeParse(fd.get('id')); const cycle = uuid.safeParse(fd.get('cycle_id'));
  if (!id.success || !cycle.success) return { error: 'بيانات غير صالحة' };
  const { error } = await supabase.from('follow_ups').update({ done: true, done_at: new Date().toISOString() }).eq('id', id.data);
  if (error) return { error: pgMessage(error) };
  revalidatePath(`/crm/${cycle.data}`); revalidatePath('/crm');
  return { ok: 'تم.' };
}
