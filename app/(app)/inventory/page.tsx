import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money, qty } from '@/lib/format';
import { MOVEMENT_AR } from '@/lib/labels';
import AdjustForm from './adjust-form';

type Batch = {
  id: string; batch_no: string; expiry_date: string | null; unit_cost: number; remaining_qty: number; is_negative_buffer: boolean;
  products: { name_ar: string; unit: string } | null;
};
type Move = { created_at: string; type: string; qty: number; unit_cost: number | null; reason: string | null;
  products: { name_ar: string } | null; product_batches: { batch_no: string } | null };

const FILTERS = [['all', 'الكل'], ['expiring', 'تنتهي خلال 90 يومًا'], ['expired', 'منتهية']] as const;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { filter = 'all' } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('inventory.view')) redirect('/dashboard');
  const canAdjust = permissions.has('inventory.adjust');

  const [b, m] = await Promise.all([
    supabase.from('product_batches')
      .select('id, batch_no, expiry_date, unit_cost, remaining_qty, is_negative_buffer, products(name_ar, unit)')
      .neq('remaining_qty', 0).order('expiry_date', { ascending: true, nullsFirst: false }),
    supabase.from('stock_movements')
      .select('created_at, type, qty, unit_cost, reason, products(name_ar), product_batches(batch_no)')
      .order('created_at', { ascending: false }).limit(40),
  ]);
  if (b.error) return <div className="card text-red-700">تعذّر تحميل المخزون: {b.error.message}</div>;

  const today = Date.now();
  const daysLeft = (d: string | null) => (d ? Math.ceil((new Date(d).getTime() - today) / 86400000) : null);
  let batches = (b.data ?? []) as unknown as Batch[];
  if (filter === 'expired') batches = batches.filter((x) => (daysLeft(x.expiry_date) ?? 1) < 0);
  if (filter === 'expiring') batches = batches.filter((x) => { const d = daysLeft(x.expiry_date); return d !== null && d >= 0 && d <= 90; });
  const value = batches.reduce((s, x) => s + (x.remaining_qty > 0 ? Number(x.remaining_qty) * Number(x.unit_cost) : 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold">المخزون والدفعات</h1>
        <div className="flex gap-1">
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={`/inventory?filter=${k}`} className={`rounded-lg px-3 py-1.5 text-sm ring-1 ring-olive/30 ${filter === k ? 'bg-olive text-white' : 'hover:bg-beige'}`}>{label}</Link>
          ))}
        </div>
      </div>
      <p className="text-sm text-olive">قيمة الدفعات المعروضة بالتكلفة: <b>{money(value)}</b></p>

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-beige text-olive">
            <tr><th className="p-3 text-start">المنتج</th><th>رقم الدفعة</th><th>الانتهاء</th><th>المتبقي</th><th>التكلفة</th><th /></tr>
          </thead>
          <tbody>
            {batches.map((x) => {
              const d = daysLeft(x.expiry_date);
              const tone = d === null ? '' : d < 0 ? 'bg-red-100 text-red-800' : d <= 90 ? 'bg-amber-100 text-amber-800' : '';
              return (
                <tr key={x.id} className="border-t border-beige-dark align-top">
                  <td className="p-3 font-semibold">{x.products?.name_ar}{x.is_negative_buffer && <span className="ms-2 rounded bg-red-100 px-1.5 text-xs text-red-800">بيع بالسالب</span>}</td>
                  <td className="text-center" dir="ltr">{x.batch_no}</td>
                  <td className="text-center">
                    {x.expiry_date ? <span className={`rounded px-2 py-0.5 ${tone}`}>{x.expiry_date}{d !== null && d < 0 ? ' (منتهي)' : d !== null && d <= 90 ? ` (${d} يوم)` : ''}</span> : '—'}
                  </td>
                  <td className={`text-center font-bold ${x.remaining_qty < 0 ? 'text-red-600' : ''}`}>{qty(x.remaining_qty)} {x.products?.unit}</td>
                  <td className="text-center">{money(x.unit_cost)}</td>
                  <td className="px-3">{canAdjust && !x.is_negative_buffer && <AdjustForm batchId={x.id} />}</td>
                </tr>
              );
            })}
            {batches.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-forest-deep/50">لا توجد دفعات في هذا العرض.</td></tr>}
          </tbody>
        </table>
      </div>

      <section className="card">
        <h2 className="mb-3 font-bold">آخر حركات المخزون</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-olive"><tr><th className="py-1 text-start">الوقت</th><th className="text-start">المنتج</th><th>الحركة</th><th>الكمية</th><th className="text-start">ملاحظة</th></tr></thead>
            <tbody>
              {((m.data ?? []) as unknown as Move[]).map((r, i) => (
                <tr key={i} className="border-t border-beige-dark">
                  <td className="py-1.5">{new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(r.created_at))}</td>
                  <td>{r.products?.name_ar} <span className="text-xs text-forest-deep/50" dir="ltr">{r.product_batches?.batch_no}</span></td>
                  <td className="text-center">{MOVEMENT_AR[r.type] ?? r.type}</td>
                  <td className={`text-center font-bold ${Number(r.qty) < 0 ? 'text-red-600' : 'text-green-700'}`} dir="ltr">{Number(r.qty) > 0 ? '+' : ''}{qty(r.qty)}</td>
                  <td className="text-xs">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
