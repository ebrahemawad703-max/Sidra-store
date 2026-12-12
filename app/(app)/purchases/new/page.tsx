import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import PurchaseForm from '../purchase-form';

export default async function NewPurchasePage() {
  const { supabase, permissions } = await getSession();
  if (!permissions.has('purchases.create')) redirect('/purchases');
  const [s, p] = await Promise.all([
    supabase.from('suppliers').select('id, name').eq('is_active', true).order('name'),
    supabase.from('products').select('id, name_ar, unit').eq('is_active', true).order('name_ar'),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">فاتورة شراء جديدة</h1>
      {(s.data ?? []).length === 0
        ? <div className="card">أضف مورّدًا أولًا من صفحة الموردين.</div>
        : <PurchaseForm suppliers={s.data ?? []} products={p.data ?? []} />}
    </div>
  );
}
