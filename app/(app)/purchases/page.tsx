import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money } from '@/lib/format';

type P = { id: string; invoice_no: string | null; purchase_date: string; total: number; paid_amount: number; suppliers: { name: string } | null };

export default async function PurchasesPage() {
  const { supabase, permissions } = await getSession();
  if (!permissions.has('purchases.view')) redirect('/dashboard');
  const { data, error } = await supabase.from('purchases')
    .select('id, invoice_no, purchase_date, total, paid_amount, suppliers(name)')
    .order('created_at', { ascending: false }).limit(100);
  if (error) return <div className="card text-red-700">تعذّر تحميل المشتريات: {error.message}</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold">المشتريات</h1>
        {permissions.has('purchases.create') && <Link href="/purchases/new" className="btn">+ فاتورة شراء</Link>}
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-beige text-olive"><tr><th className="p-3 text-start">التاريخ</th><th className="text-start">المورد</th><th>فاتورة المورد</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th></tr></thead>
          <tbody>
            {((data ?? []) as unknown as P[]).map((p) => {
              const due = Number(p.total) - Number(p.paid_amount);
              return (
                <tr key={p.id} className="border-t border-beige-dark">
                  <td className="p-3">{p.purchase_date}</td><td>{p.suppliers?.name}</td>
                  <td className="text-center" dir="ltr">{p.invoice_no}</td>
                  <td className="text-center">{money(p.total)}</td><td className="text-center">{money(p.paid_amount)}</td>
                  <td className={`text-center font-bold ${due > 0 ? 'text-amber-700' : ''}`}>{money(due)}</td>
                </tr>
              );
            })}
            {(data ?? []).length === 0 && <tr><td colSpan={6} className="p-6 text-center text-forest-deep/50">لا توجد فواتير شراء.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
