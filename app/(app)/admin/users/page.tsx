import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import ActionForm from '@/components/action-form';
import { updateUser, saveOverrides } from './actions';

const ROLES: [string, string][] = [['owner', 'مالك'], ['manager', 'مدير المتجر'], ['sales', 'موظف مبيعات'], ['accountant', 'محاسب']];

export default async function UsersPage() {
  const { supabase, permissions, user } = await getSession();
  if (!permissions.has('users.manage')) redirect('/dashboard');

  const [pr, pm, rp, up] = await Promise.all([
    supabase.from('profiles').select('id, full_name, role, is_specialist, is_active, created_at').order('created_at'),
    supabase.from('permissions').select('code, description_ar').order('code'),
    supabase.from('role_permissions').select('role, permission_code'),
    supabase.from('user_permissions').select('user_id, permission_code, granted'),
  ]);
  if (pr.error) return <div className="card text-red-700">تعذّر تحميل المستخدمين: {pr.error.message}</div>;
  const roleHas = new Set((rp.data ?? []).map((x) => `${x.role}:${x.permission_code}`));
  const override = new Map((up.data ?? []).map((x) => [`${x.user_id}:${x.permission_code}`, x.granted ? 'allow' : 'deny']));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">المستخدمون والصلاحيات</h1>
      <p className="card text-sm">لإضافة موظف جديد: من لوحة Supabase افتح <b>Authentication ← Users ← Add user</b> وأنشئ له حسابًا، ثم يظهر هنا <b>غير مفعّل</b>؛ فعّله وحدّد دوره. الصلاحيات الافتراضية تتبع الدور، ويمكنك استثناء أي صلاحية لمستخدم معيّن.</p>

      {(pr.data ?? []).map((p) => (
        <div key={p.id} className="card space-y-3">
          <ActionForm action={updateUser} submit="حفظ" className="grid items-end gap-3 sm:grid-cols-6">
            <input type="hidden" name="id" value={p.id} />
            <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">الاسم {p.id === user.id && '(أنت)'}</span><input name="full_name" defaultValue={p.full_name} required className="input" /></label>
            <label className="space-y-1"><span className="text-sm font-semibold">الدور</span><select name="role" defaultValue={p.role} className="input">{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={p.is_active} /> مفعّل</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_specialist" defaultChecked={p.is_specialist} /> أخصائي زراعي</label>
          </ActionForm>
          <details>
            <summary className="cursor-pointer text-sm text-olive underline">صلاحيات مخصّصة لهذا المستخدم</summary>
            <ActionForm action={saveOverrides} submit="حفظ الصلاحيات" className="mt-3 grid gap-2 sm:grid-cols-2">
              <input type="hidden" name="id" value={p.id} />
              {(pm.data ?? []).map((x) => {
                const byRole = roleHas.has(`${p.role}:${x.code}`);
                return (
                  <label key={x.code} className="flex items-center justify-between gap-2 rounded-lg bg-beige px-3 py-1.5 text-sm">
                    <span>{x.description_ar}<span className="block text-[10px] text-forest-deep/50" dir="ltr">{x.code} · الدور: {byRole ? 'مسموح' : 'ممنوع'}</span></span>
                    <select name={`perm_${x.code}`} defaultValue={override.get(`${p.id}:${x.code}`) ?? 'default'} className="input w-28 px-2 py-1 text-xs">
                      <option value="default">حسب الدور</option><option value="allow">سماح</option><option value="deny">منع</option></select>
                  </label>);
              })}
            </ActionForm>
          </details>
        </div>))}
    </div>
  );
}
