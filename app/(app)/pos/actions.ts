'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const schema = z.object({
  customerId: z.string().uuid().nullable(),
  items: z.array(z.object({
    productId: z.string().uuid(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    discount: z.number().min(0),
  })).min(1, 'السلة فارغة'),
  payments: z.array(z.object({
    method: z.enum(['cash', 'card', 'bank_transfer', 'wallet']),
    amount: z.number().positive(),
  })),
  discount: z.number().min(0),
  serviceRate: z.number().min(0).max(100),
  taxRate: z.number().min(0).max(100),
  allowNegative: z.boolean(),
  notes: z.string().max(500).nullable(),
});

export type SaleInput = z.infer<typeof schema>;

function friendly(message: string): string {
  if (message.includes('insufficient stock')) return 'الكمية المطلوبة أكبر من المتاح للبيع (قد تكون الدفعة منتهية الصلاحية).';
  if (message.includes('credit sale requires a customer')) return 'البيع الآجل يتطلب اختيار عميل.';
  if (message.includes('exceed invoice total')) return 'المبلغ المدفوع أكبر من إجمالي الفاتورة.';
  if (message.includes('permission denied')) return 'ليست لديك صلاحية لهذه العملية.';
  if (message.includes('discount exceeds subtotal')) return 'الخصم أكبر من قيمة الفاتورة.';
  return `تعذّر حفظ الفاتورة: ${message}`;
}

export async function createSale(input: SaleInput): Promise<{ id?: string; error?: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_sale', {
    p_customer_id: d.customerId,
    p_items: d.items.map((i) => ({ product_id: i.productId, qty: i.qty, unit_price: i.unitPrice, discount: i.discount })),
    p_payments: d.payments,
    p_discount: d.discount,
    p_service_rate: d.serviceRate,
    p_tax_rate: d.taxRate,
    p_allow_negative: d.allowNegative,
    p_notes: d.notes,
  });
  if (error) return { error: friendly(error.message) };
  return { id: data as string };
}
