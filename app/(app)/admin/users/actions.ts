'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession } from '@/lib/session';
import { pgMessage } from '@/lib/labels';
import type { FormState } from '@/components/action-form';

export async function updateUser(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase, user } = await getSession();
  const parsed = z.object({ id: z.string().uuid(), full_name: z.string().trim().min(1, 'الاسم مطلوب'), role: z.enum(['owner', 'manager', 'sales', 'accountant']) })
    .safeParse({ id: fd.get('id'), full_name: fd.get('full_name') ?? '', role: fd.get('role') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' };
  const d = parsed.data;
  const is_active = fd.get('is_active') === 'on';
  if (d.id === user.id && (d.role !== 'owner' || !is_active)) return { error: 'لا يمكنك تعطيل حسابك أو تغيير دورك كمالك.' };

  const { error } = await supabase.from('profiles').update({ full_name: d.full_name, role: d.role, is_specialist: fd.get('is_specialist') === 'on', is_active }).eq('id', d.id);
  if (error) return { error: pgMessage(error) };
  revalidatePath('/admin/users');
  return { ok: 'تم الحفظ.' };
}

// per-user overrides: default (follow role) / allow / deny
export async function saveOverrides(_p: FormState, fd: FormData): Promise<FormState> {
  const { supabase, user } = await getSession();
  const id = z.string().uuid().safeParse(fd.get('id'));
  if (!id.success) return { error: 'مستخدم غير صالح' };
  const { data: perms, error: pe } = await supabase.from('permissions').select('code');
  if (pe) return { error: pgMessage(pe) };

  const del: string[] = []; const up: { user_id: string; permission_code: string; granted: boolean }[] = [];
  for (const { code } of perms ?? []) {
    const v = String(fd.get(`perm_${code}`) ?? 'default');
    if (id.data === user.id && code === 'users.manage' && v === 'deny') return { error: 'لا يمكنك سحب صلاحية إدارة المستخدمين من نفسك.' };
    if (v === 'allow' || v === 'deny') up.push({ user_id: id.data, permission_code: code, granted: v === 'allow' }); else del.push(code);
  }
  if (del.length) { const { error } = await supabase.from('user_permissions').delete().eq('user_id', id.data).in('permission_code', del); if (error) return { error: pgMessage(error) }; }
  if (up.length) { const { error } = await supabase.from('user_permissions').upsert(up, { onConflict: 'user_id,permission_code' }); if (error) return { error: pgMessage(error) }; }
  revalidatePath('/admin/users');
  return { ok: 'تم حفظ الصلاحيات.' };
}
