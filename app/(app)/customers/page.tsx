import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money } from '@/lib/format';
import ActionForm, { Field } from '@/components/action-form';
import { saveCustomer } from './actions';

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; edit?: string }> }) {
  const { q, edit } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('customers.view')) redirect('/dashboard');
  const canManage = permissions.has('customers.manage');

  let query = supabase.from('customers').select('id, name, phone, village, farm_size_feddan, main_crops, credit_limit, notes, is_active').order('name');
  const s = (q ?? '').replace(/[%,()*]/g, ' ').trim();
  if (s) query = query.or(`name.ilike.%${s}%,phone.ilike.%${s}%,village.ilike.%${s}%`);
  const [{ data: customers, error }, { data: balances }] = await Promise.all([query, supabase.from('v_customer_balances').select('id, balance')]);
  if (error) return <div className="card text-red-700">تعذّر تحميل العملاء: {error.message}</div>;
  const bal = new Map<string, number>((balances ?? []).map((b: { id: string; balance: number }) => [b.id, Number(b.balance)]));
  const editing = edit ? (customers ?? []).find((c) => c.id === edit) : undefined;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">العملاء</h1>

      {canManage && (
        <details open={!!editing} className="space-y-2">
          <summary className="btn cursor-pointer">{editing ? `تعديل: ${editing.name}` : '+ عميل جديد'}</summary>
          <ActionForm action={saveCustomer} submit={editing ? 'حفظ التعديل' : 'إضافة العميل'} key={editing?.id ?? 'new'}>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <Field label="الاسم *"><input name="name" required defaultValue={editing?.name ?? ''} className="input" /></Field>
            <Field label="الهاتف"><input name="phone" dir="ltr" defaultValue={editing?.phone ?? ''} className="input" /></Field>
            <Field label="القرية / المنطقة"><input name="village" defaultValue={editing?.village ?? ''} className="input" /></Field>
            <Field label="مساحة الأرض (فدان)"><input name="farm_size_feddan" type="number" step="any" min="0" dir="ltr" defaultValue={editing?.farm_size_feddan ?? ''} className="input" /></Field>
            <Field label="المحاصيل الرئيسية (افصل بفاصلة)"><input name="main_crops" defaultValue={(editing?.main_crops ?? []).join('، ')} className="input" /></Field>
            <Field label="حد الائتمان (0 = بدون حد)"><input name="credit_limit" type="number" step="any" min="0" dir="ltr" defaultValue={editing?.credit_limit ?? 0} className="input" /></Field>
            <Field label="ملاحظات" wide><input name="notes" defaultValue={editing?.notes ?? ''} className="input" /></Field>
            {editing && <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="is_active" defaultChecked={editing.is_active} /> عميل فعّال</label>}
          </ActionForm>
          {editing && <Link href="/customers" className="text-sm text-olive underline">إلغاء التعديل</Link>}
        </details>
      )}

      <form className="flex gap-2">
        <input name="q" defaultValue={q ?? ''} placeholder="بحث بالاسم أو الهاتف أو القرية…" className="input max-w-md" /><button className="btn">بحث</button>
      </form>

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-beige text-olive"><tr><th className="p-3 text-start">العميل</th><th>القرية</th><th>الأرض</th><th>الرصيد المستحق</th><th>حد الائتمان</th><th /></tr></thead>
          <tbody>
            {(customers ?? []).map((c) => {
              const b = bal.get(c.id) ?? 0;
              return (
                <tr key={c.id} className="border-t border-beige-dark">
                  <td className="p-3"><Link href={`/customers/${c.id}`} className="font-semibold text-forest underline">{c.name}</Link>
                    {!c.is_active && <span className="ms-2 rounded bg-gray-200 px-1.5 text-xs">موقوف</span>}
                    <div className="text-xs text-forest-deep/60" dir="ltr">{c.phone}</div></td>
                  <td className="text-center">{c.village}</td>
                  <td className="text-center">{c.farm_size_feddan ? `${c.farm_size_feddan} فدان` : '—'}</td>
                  <td className={`text-center font-bold ${b > 0 ? 'text-amber-700' : ''}`}>{money(b)}</td>
                  <td className="text-center">{Number(c.credit_limit) > 0 ? money(c.credit_limit) : '—'}</td>
                  <td className="px-3">{canManage && <Link href={`/customers?edit=${c.id}`} className="text-olive underline">تعديل</Link>}</td>
                </tr>
              );
            })}
            {(customers ?? []).length === 0 && <tr><td colSpan={6} className="p-6 text-center text-forest-deep/50">لا يوجد عملاء.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
