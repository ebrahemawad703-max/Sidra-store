import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';

const ACTION_AR: Record<string, string> = { INSERT: 'إضافة', UPDATE: 'تعديل', DELETE: 'حذف' };
const TABLE_AR: Record<string, string> = {
  products: 'المنتجات', product_costs: 'تكلفة المنتجات', customers: 'العملاء', suppliers: 'الموردين', sales: 'المبيعات', purchases: 'المشتريات',
  product_batches: 'الدفعات', stock_movements: 'حركات المخزون', financial_transactions: 'المعاملات المالية', ledger_entries: 'أرصدة الأطراف',
  profiles: 'المستخدمون', user_permissions: 'صلاحيات المستخدمين', role_permissions: 'صلاحيات الأدوار', crop_cycles: 'الدورات الزراعية',
  treatment_recommendations: 'التوصيات الفنية', settings: 'الإعدادات', sale_returns: 'مرتجعات البيع', daily_closings: 'إقفال اليومية', manufacturers: 'الشركات',
};
const SKIP = new Set(['created_at', 'updated_at']);

type Row = { id: number; at: string; user_name: string; action: string; table_name: string; row_id: string | null;
  old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null };

const val = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function describe(r: Row): string[] {
  if (r.action === 'UPDATE' && r.old_data && r.new_data) {
    return Object.keys(r.new_data).filter((k) => !SKIP.has(k) && JSON.stringify(r.old_data![k]) !== JSON.stringify(r.new_data![k]))
      .map((k) => `${k}: ${val(r.old_data![k])} ← ${val(r.new_data![k])}`);
  }
  const d = r.action === 'DELETE' ? r.old_data : r.new_data;
  return Object.entries(d ?? {}).filter(([k, v]) => !SKIP.has(k) && v !== null).map(([k, v]) => `${k}: ${val(v)}`);
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const { table } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('audit.view')) redirect('/dashboard');

  let q = supabase.from('v_audit_log').select('*').order('at', { ascending: false }).limit(200);
  if (table && TABLE_AR[table]) q = q.eq('table_name', table);
  const { data, error } = await q;
  if (error) return <div className="card text-red-700">تعذّر تحميل السجل: {error.message}</div>;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">سجل النشاط</h1>
      <form className="flex gap-2">
        <select name="table" defaultValue={table ?? ''} className="input max-w-xs"><option value="">كل الجداول</option>
          {Object.entries(TABLE_AR).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className="btn">تصفية</button>
      </form>
      <p className="text-xs text-forest-deep/60">آخر 200 عملية. السجل للقراءة فقط ولا يمكن تعديله أو حذفه.</p>
      <div className="card divide-y divide-beige-dark p-0 text-sm">
        {((data ?? []) as unknown as Row[]).map((r) => {
          const lines = describe(r);
          return (
            <details key={r.id} className="px-4 py-2">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs text-forest-deep/60">{new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Africa/Cairo' }).format(new Date(r.at))}</span>
                <b>{r.user_name}</b>
                <span className={`rounded px-1.5 text-xs ${r.action === 'DELETE' ? 'bg-red-100 text-red-800' : r.action === 'INSERT' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{ACTION_AR[r.action] ?? r.action}</span>
                <span>{TABLE_AR[r.table_name] ?? r.table_name}</span>
              </summary>
              <pre dir="ltr" className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-beige p-3 text-xs">{lines.join('\n') || '—'}</pre>
            </details>);
        })}
        {(data ?? []).length === 0 && <p className="p-6 text-center text-forest-deep/50">لا توجد عمليات.</p>}
      </div>
    </div>
  );
}
