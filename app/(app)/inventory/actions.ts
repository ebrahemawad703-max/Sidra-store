'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { pgMessage } from '@/lib/labels';
import type { FormState } from '@/components/action-form';

const schema = z.object({
  batch_id: z.string().uuid(),
  type: z.enum(['adjustment_in', 'adjustment_out', 'damage', 'expiry_writeoff']),
  qty: z.coerce.number().positive('الكمية يجب أن تكون أكبر من صفر'),
  reason: z.string().trim().min(1, 'اكتب سبب التسوية'),
});

export async function adjustStock(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc('adjust_stock', { p_batch_id: d.batch_id, p_qty: d.qty, p_type: d.type, p_reason: d.reason });
  if (error) {
    if (error.message.includes('negative')) return { error: 'التسوية ستجعل رصيد الدفعة سالبًا.' };
    return { error: pgMessage(error) };
  }
  revalidatePath('/inventory');
  return { ok: 'تمت التسوية.' };
}
