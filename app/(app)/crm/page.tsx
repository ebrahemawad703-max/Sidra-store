import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';

type C = { id: string; crop: string; variety: string | null; growth_stage: string | null; status: string; planting_date: string | null; area_feddan: number | null;
  customers: { name: string; village: string | null } | null; follow_ups: { due_date: string; done: boolean }[] };

export default async function CrmPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = 'active' } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('crm.view')) redirect('/dashboard');

  let q = supabase.from('crop_cycles')
    .select('id, crop, variety, growth_stage, status, planting_date, area_feddan, customers(name, village), follow_ups(due_date, done)')
    .order('created_at', { ascending: false });
  if (status !== 'all') q = q.eq('status', status);
  const { data, error } = await q;
  if (error) return <div className="card text-red-700">تعذّر تحميل المتابعة: {error.message}</div>;

  const today = new Date().toISOString().slice(0, 10);
  const rows = ((data ?? []) as unknown as C[]).map((c) => {
    const next = c.follow_ups.filter((f) => !f.done).map((f) => f.due_date).sort()[0] ?? null;
    return { ...c, next };
  }).sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999'));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold">المتابعة الزراعية</h1>
        {permissions.has('crm.manage') && <Link href="/crm/new" className="btn">+ دورة زراعية</Link>}
      </div>
      <div className="flex gap-1">
        {[['active', 'النشطة'], ['harvested', 'تم الحصاد'], ['abandoned', 'المتوقفة'], ['all', 'الكل']].map(([k, l]) => (
          <Link key={k} href={`/crm?status=${k}`} className={`rounded-lg px-3 py-1.5 text-sm ring-1 ring-olive/30 ${status === k ? 'bg-olive text-white' : 'hover:bg-beige'}`}>{l}</Link>))}
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-beige text-olive"><tr><th className="p-3 text-start">العميل</th><th>المحصول</th><th>مرحلة النمو</th><th>الزراعة</th><th>المتابعة القادمة</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-t border-beige-dark">
                <td className="p-3"><Link href={`/crm/${c.id}`} className="font-semibold text-forest underline">{c.customers?.name}</Link><div className="text-xs text-forest-deep/60">{c.customers?.village}</div></td>
                <td className="text-center">{c.crop}{c.variety ? ` – ${c.variety}` : ''}</td><td className="text-center">{c.growth_stage ?? '—'}</td>
                <td className="text-center">{c.planting_date ?? '—'}</td>
                <td className={`text-center ${c.next && c.next < today ? 'font-bold text-red-600' : ''}`}>{c.next ?? '—'}{c.next && c.next < today && ' (متأخرة)'}</td>
              </tr>))}
            {rows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-forest-deep/50">لا توجد دورات.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
