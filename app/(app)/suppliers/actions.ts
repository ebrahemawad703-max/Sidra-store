'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { pgMessage } from '@/lib/labels';

const schema = z.object({ id: z.string().uuid().nullable(), name: z.string().trim().min(1, 'اسم المورد مطلوب') });

export async function saveSupplier(_prev: { error?: string } | undefined, fd: FormData): Promise<{ error?: string }> {
  const t = (k: string) => { const v = String(fd.get(k) ?? '').trim(); return v === '' ? null : v; };
  const parsed = schema.safeParse({ id: t('id'), name: fd.get('name') ?? '' });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };

  const row = { name: parsed.data.name, phone: t('phone'), address: t('address'), notes: t('notes'),
    ...(parsed.data.id ? { is_active: fd.get('is_active') === 'on' } : {}) };
  const supabase = await createClient();
  const { error } = parsed.data.id
    ? await supabase.from('suppliers').update(row).eq('id', parsed.data.id)
    : await supabase.from('suppliers').insert(row);
  if (error) return { error: pgMessage(error) };

  revalidatePath('/suppliers');
  redirect('/suppliers');
}
