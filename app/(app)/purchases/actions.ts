'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { pgMessage } from '@/lib/labels';

const schema = z.object({
  supplierId: z.string().uuid('اختر المورد'),
  invoiceNo: z.string().max(60).nullable(),
  items: z.array(z.object({
    productId: z.string().uuid('اختر المنتج في كل سطر'),
    batchNo: z.string().trim().min(1, 'رقم الدفعة مطلوب لكل سطر'),
    expiryDate: z.string().nullable(),
    qty: z.number().positive('الكمية يجب أن تكون أكبر من صفر'),
    unitCost: z.number().min(0, 'التكلفة لا يمكن أن تكون سالبة'),
  })).min(1, 'أضف صنفًا واحدًا على الأقل'),
  discount: z.number().min(0),
  paid: z.number().min(0),
  method: z.enum(['cash', 'card', 'bank_transfer', 'wallet']),
  notes: z.string().max(500).nullable(),
});
export type PurchaseInput = z.infer<typeof schema>;

export async function createPurchase(input: PurchaseInput): Promise<{ id?: string; error?: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('receive_purchase', {
    p_supplier_id: d.supplierId,
    p_items: d.items.map((i) => ({ product_id: i.productId, batch_no: i.batchNo, expiry_date: i.expiryDate || '', qty: i.qty, unit_cost: i.unitCost })),
    p_invoice_no: d.invoiceNo, p_discount: d.discount, p_paid: d.paid, p_method: d.method, p_notes: d.notes,
  });
  if (error) {
    if (error.message.includes('exceeds invoice total')) return { error: 'المبلغ المدفوع أكبر من إجمالي الفاتورة.' };
    return { error: pgMessage(error) };
  }
  return { id: data as string };
}
