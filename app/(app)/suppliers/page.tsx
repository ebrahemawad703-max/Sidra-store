import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money } from '@/lib/format';
import SupplierForm from './supplier-form';
import ActionForm, { Field } from '@/components/action-form';
import { recordPartyPayment } from '@/app/(app)/customers/actions';

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ edit?: string; pay?: string }> }) {
  const { edit, pay } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('suppliers.view')) redirect('/dashboard');
  const canManage = permissions.has('suppliers.manage');
  const canPay = permissions.has('finance.record_payment');

  const [{ data: suppliers, error }, { data: balances }] = await Promise.all([
    supabase.from('suppliers').select('id, name, phone, address, notes, is_active').order('name'),
    supabase.from('v_supplier_balances').select('id, balance'),
  ]);
  if (error) return <div className="card text-red-700">تعذّر تحميل الموردين: {error.message}</div>;
  const bal = new Map<string, number>((balances ?? []).map((r: { id: string; balance: number }) => [r.id, Number(r.balance)]));
  const paying = pay ? (suppliers ?? []).find((s) => s.id === pay) : undefined;
  const editing = edit ? (suppliers ?? []).find((s) => s.id === edit) : undefined;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">الموردون</h1>
      {canManage && (
        <section className="space-y-2">
          <h2 className="font-bold">{editing ? `تعديل: ${editing.name}` : 'إضافة مورد'}</h2>
          <SupplierForm supplier={editing} />
          {editing && <Link href="/suppliers" className="text-sm text-olive underline">إلغاء التعديل</Link>}
        </section>
      )}
      {canPay && paying && (
        <section className="space-y-2">
          <h2 className="font-bold">دفعة للمورد: {paying.name}</h2>
          <ActionForm action={recordPartyPayment} submit="تسجيل الدفعة" className="card grid gap-3 sm:grid-cols-4" key={paying.id}>
            <input type="hidden" name="type" value="supplier" /><input type="hidden" name="party" value={paying.id} />
            <Field label="المبلغ"><input name="amount" type="number" step="any" min="0" required dir="ltr" className="input" /></Field>
            <Field label="طريقة الدفع"><select name="method" className="input"><option value="cash">نقدي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="wallet">محفظة</option></select></Field>
            <Field label="ملاحظة" wide><input name="note" className="input" /></Field>
          </ActionForm>
          <Link href="/suppliers" className="text-sm text-olive underline">إغلاق</Link>
        </section>
      )}
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-beige text-olive"><tr><th className="p-3 text-start">المورد</th><th>الهاتف</th><th>المستحق له</th><th /></tr></thead>
          <tbody>
            {(suppliers ?? []).map((s) => (
              <tr key={s.id} className="border-t border-beige-dark">
                <td className="p-3 font-semibold">{s.name}{!s.is_active && <span className="ms-2 rounded bg-gray-200 px-1.5 text-xs">موقوف</span>}</td>
                <td className="text-center" dir="ltr">{s.phone}</td>
                <td className={`text-center font-bold ${(bal.get(s.id) ?? 0) > 0 ? 'text-amber-700' : ''}`}>{money(bal.get(s.id) ?? 0)}</td>
                <td className="space-x-3 px-3 space-x-reverse">{canPay && <Link href={`/suppliers?pay=${s.id}`} className="text-olive underline">تسجيل دفعة</Link>}{canManage && <Link href={`/suppliers?edit=${s.id}`} className="text-olive underline">تعديل</Link>}</td>
              </tr>
            ))}
            {(suppliers ?? []).length === 0 && <tr><td colSpan={4} className="p-6 text-center text-forest-deep/50">لا يوجد موردون بعد.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
