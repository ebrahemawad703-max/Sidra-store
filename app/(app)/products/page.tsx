import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money, qty } from '@/lib/format';
import { CATEGORY_AR } from '@/lib/labels';

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('products.view')) redirect('/dashboard');

  let query = supabase.from('products')
    .select('id, name_ar, name_en, commercial_name, category, unit, selling_price, wholesale_price, barcode, min_stock, is_active')
    .order('name_ar');
  const s = (q ?? '').replace(/[%,()*]/g, ' ').trim();
  if (s) query = query.or(`name_ar.ilike.%${s}%,name_en.ilike.%${s}%,commercial_name.ilike.%${s}%,active_ingredient.ilike.%${s}%,barcode.ilike.%${s}%`);

  const [{ data: products, error }, { data: stock }] = await Promise.all([
    query, supabase.from('v_product_stock').select('product_id, qty_on_hand'),
  ]);
  if (error) return <div className="card text-red-700">تعذّر تحميل المنتجات: {error.message}</div>;
  const onHand = new Map<string, number>((stock ?? []).map((r: { product_id: string; qty_on_hand: number }) => [r.product_id, Number(r.qty_on_hand)]));
  const canManage = permissions.has('products.manage');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold">المنتجات</h1>
        {canManage && <Link href="/products/new" className="btn">+ منتج جديد</Link>}
      </div>
      <form className="flex gap-2">
        <input name="q" defaultValue={q ?? ''} placeholder="بحث بالاسم أو المادة الفعالة أو الباركود…" className="input max-w-md" />
        <button className="btn">بحث</button>
      </form>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-beige text-olive">
            <tr><th className="p-3 text-start">المنتج</th><th>التصنيف</th><th>قطاعي</th><th>جملة</th><th>المخزون</th><th /></tr>
          </thead>
          <tbody>
            {(products ?? []).map((p) => {
              const have = onHand.get(p.id) ?? 0;
              const low = have <= Number(p.min_stock);
              return (
                <tr key={p.id} className="border-t border-beige-dark">
                  <td className="p-3">
                    <div className="font-semibold">{p.name_ar}{!p.is_active && <span className="ms-2 rounded bg-gray-200 px-1.5 text-xs">موقوف</span>}</div>
                    <div className="text-xs text-forest-deep/60" dir="ltr">{[p.name_en, p.barcode].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="text-center">{CATEGORY_AR[p.category] ?? p.category}</td>
                  <td className="text-center">{money(p.selling_price)}</td>
                  <td className="text-center">{money(p.wholesale_price)}</td>
                  <td className={`text-center font-bold ${low ? 'text-red-600' : ''}`}>{qty(have)} {p.unit}{low && ' ⚠'}</td>
                  <td className="px-3">{canManage && <Link href={`/products/${p.id}`} className="text-olive underline">تعديل</Link>}</td>
                </tr>
              );
            })}
            {(products ?? []).length === 0 && <tr><td colSpan={6} className="p-6 text-center text-forest-deep/50">لا توجد منتجات.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
