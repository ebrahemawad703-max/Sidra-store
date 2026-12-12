'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { pgMessage } from '@/lib/labels';
import type { FormState } from '@/components/action-form';

const method = z.enum(['cash', 'card', 'bank_transfer', 'wallet']);

export async function recordExpense(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z.object({ category: z.string().trim().min(1, 'اكتب نوع المصروف'), amount: z.coerce.number().positive('المبلغ يجب أن يكون أكبر من صفر'),
    method, description: z.string().max(300).optional() }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_expense', { p_category: d.category, p_amount: d.amount, p_method: d.method, p_description: d.description || null });
  if (error) return { error: pgMessage(error) };
  revalidatePath('/finance');
  return { ok: 'تم تسجيل المصروف.' };
}

export async function reverseTransaction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z.object({ id: z.string().uuid(), reason: z.string().trim().min(1, 'سبب العكس مطلوب') }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('reverse_transaction', { p_tx: parsed.data.id, p_reason: parsed.data.reason });
  if (error) {
    if (error.code === '23505') return { error: 'هذه المعاملة تم عكسها من قبل.' };
    if (error.message.includes('source document')) return { error: 'هذا النوع يُصحَّح من مستنده الأصلي (مرتجع مبيعات أو فاتورة شراء).' };
    return { error: pgMessage(error) };
  }
  revalidatePath('/finance'); revalidatePath('/customers'); revalidatePath('/suppliers');
  return { ok: 'تم عكس المعاملة بقيد جديد.' };
}

export async function closeDay(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'اختر التاريخ'), opening: z.coerce.number().min(0), actual: z.coerce.number().min(0, 'اكتب المبلغ المعدود'),
    notes: z.string().max(300).optional() }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const counted = Math.round((d.actual - d.opening) * 100) / 100;   // net movement counted = drawer now - opening float
  const note = [`رصيد أول اليوم ${d.opening}`, `المعدود بالدرج ${d.actual}`, d.notes].filter(Boolean).join(' | ');
  const supabase = await createClient();
  const { error } = await supabase.rpc('close_day', { p_date: d.date, p_counted_cash: counted, p_notes: note });
  if (error) {
    if (error.code === '23505') return { error: 'تم إقفال هذا اليوم من قبل.' };
    return { error: pgMessage(error) };
  }
  revalidatePath('/finance');
  return { ok: 'تم إقفال اليومية.' };
}
