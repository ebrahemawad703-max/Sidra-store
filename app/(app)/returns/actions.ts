'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { pgMessage } from '@/lib/labels';

const schema = z.object({
  saleId: z.string().uuid(),
  lines: z.array(z.object({ allocationId: z.string().uuid(), qty: z.number().positive() })).min(1, 'اختر كمية مرتجعة لصنف واحد على الأقل'),
  reason: z.string().trim().min(1, 'اكتب سبب المرتجع'),
  toBalance: z.boolean(),
  method: z.enum(['cash', 'card', 'bank_transfer', 'wallet']),
});
export type ReturnInput = z.infer<typeof schema>;

export async function returnSale(input: ReturnInput): Promise<{ refund?: number; error?: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('return_sale', {
    p_sale_id: d.saleId, p_lines: d.lines.map((l) => ({ allocation_id: l.allocationId, qty: l.qty })),
    p_reason: d.reason, p_to_balance: d.toBalance, p_method: d.method,
  });
  if (error) {
    if (error.message.includes('invalid return quantity')) return { error: 'كمية المرتجع أكبر من المتاح إرجاعه.' };
    if (error.message.includes('no customer')) return { error: 'هذه الفاتورة بدون عميل، لا يمكن إضافة المرتجع لرصيده.' };
    return { error: pgMessage(error) };
  }
  const { data: ret } = await supabase.from('sale_returns').select('refund_amount').eq('id', data as string).maybeSingle();
  revalidatePath('/returns'); revalidatePath('/inventory'); revalidatePath('/finance');
  return { refund: Number(ret?.refund_amount ?? 0) };
}
