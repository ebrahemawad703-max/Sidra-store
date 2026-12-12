'use client';

import { useActionState } from 'react';
import { saveSupplier } from './actions';

type S = { id?: string; name?: string; phone?: string | null; address?: string | null; notes?: string | null; is_active?: boolean };

export default function SupplierForm({ supplier }: { supplier?: S }) {
  const [state, action, pending] = useActionState(saveSupplier, undefined);
  const s = supplier ?? {};
  return (
    <form action={action} className="card grid gap-3 sm:grid-cols-2" key={s.id ?? 'new'}>
      {s.id && <input type="hidden" name="id" value={s.id} />}
      <label className="space-y-1"><span className="text-sm font-semibold">اسم المورد *</span><input name="name" required defaultValue={s.name ?? ''} className="input" /></label>
      <label className="space-y-1"><span className="text-sm font-semibold">الهاتف</span><input name="phone" dir="ltr" defaultValue={s.phone ?? ''} className="input" /></label>
      <label className="space-y-1"><span className="text-sm font-semibold">العنوان</span><input name="address" defaultValue={s.address ?? ''} className="input" /></label>
      <label className="space-y-1"><span className="text-sm font-semibold">ملاحظات</span><input name="notes" defaultValue={s.notes ?? ''} className="input" /></label>
      {s.id && <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="is_active" defaultChecked={s.is_active ?? true} /> مورد فعّال</label>}
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700 sm:col-span-2">{state.error}</p>}
      <div className="sm:col-span-2"><button className="btn" disabled={pending}>{pending ? 'جارٍ الحفظ…' : s.id ? 'حفظ التعديل' : 'إضافة مورد'}</button></div>
    </form>
  );
}
