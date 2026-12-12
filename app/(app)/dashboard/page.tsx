import { getSession } from '@/lib/session';
import { money, qty, dayLabel } from '@/lib/format';

type Summary = {
  today_sales: number | null; today_invoices: number | null; month_sales: number | null;
  month_purchases: number | null; month_gross_profit: number | null; month_expenses: number | null;
  month_net_profit: number | null; inventory_value: number | null; low_stock_count: number | null;
  expired_batches: number | null; expiring_soon_batches: number | null;
  customer_debts: number | null; supplier_debts: number | null;
  top_products: { name_ar: string; qty: number; amount: number }[] | null;
  sales_series: { day: string; revenue: number }[] | null;
};

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'warn' | 'bad' }) {
  const ring = tone === 'bad' ? 'ring-red-300' : tone === 'warn' ? 'ring-amber-300' : 'ring-black/5';
  return (
    <div className={`card ring-1 ${ring}`}>
      <div className="text-sm text-olive">{label}</div>
      <div className="mt-1 text-2xl font-extrabold text-forest">{value}</div>
      {hint && <div className="mt-1 text-xs text-forest-deep/60">{hint}</div>}
    </div>
  );
}

export default async function DashboardPage() {
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc('dashboard_summary');

  if (error) {
    return <div className="card text-red-700">تعذّر تحميل لوحة التحكم: {error.message}</div>;
  }
  const s = data as Summary;
  const series = s.sales_series ?? [];
  const max = Math.max(1, ...series.map((p) => Number(p.revenue)));

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-extrabold">لوحة التحكم</h1>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {s.today_sales !== null && <Stat label="مبيعات اليوم" value={money(s.today_sales)} hint={`${qty(s.today_invoices)} فاتورة`} />}
        {s.month_sales !== null && <Stat label="مبيعات الشهر" value={money(s.month_sales)} />}
        {s.month_purchases !== null && <Stat label="مشتريات الشهر" value={money(s.month_purchases)} />}
        {s.month_gross_profit !== null && <Stat label="إجمالي الربح (الشهر)" value={money(s.month_gross_profit)} hint="الإيراد بدون الضريبة − تكلفة الدفعات المباعة" />}
        {s.month_net_profit !== null && <Stat label="صافي الربح (الشهر)" value={money(s.month_net_profit)} hint={`بعد مصروفات ${money(s.month_expenses)}`} />}
        {s.inventory_value !== null && <Stat label="قيمة المخزون" value={money(s.inventory_value)} hint="بتكلفة الشراء" />}
        {s.customer_debts !== null && <Stat label="مديونيات العملاء" value={money(s.customer_debts)} tone="warn" />}
        {s.supplier_debts !== null && <Stat label="مستحقات الموردين" value={money(s.supplier_debts)} tone="warn" />}
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {s.low_stock_count !== null && (
          <Stat label="أصناف تحت الحد الأدنى" value={qty(s.low_stock_count)} tone={s.low_stock_count > 0 ? 'warn' : undefined} />
        )}
        {s.expired_batches !== null && (
          <Stat label="دفعات منتهية الصلاحية" value={qty(s.expired_batches)} tone={s.expired_batches > 0 ? 'bad' : undefined} hint="لا تُباع تلقائيًا" />
        )}
        {s.expiring_soon_batches !== null && (
          <Stat label="تنتهي خلال 90 يومًا" value={qty(s.expiring_soon_batches)} tone={s.expiring_soon_batches > 0 ? 'warn' : undefined} />
        )}
      </section>

      {s.sales_series && (
        <section className="card">
          <h2 className="mb-3 font-bold">المبيعات آخر 14 يومًا</h2>
          <div className="flex h-40 items-end gap-1.5" role="img" aria-label="مخطط أعمدة للمبيعات اليومية">
            {series.map((p) => (
              <div key={p.day} className="flex flex-1 flex-col items-center justify-end gap-1">
                <div
                  className="w-full rounded-t bg-olive"
                  style={{ height: `${(Number(p.revenue) / max) * 100}%`, minHeight: Number(p.revenue) > 0 ? 4 : 1 }}
                  title={`${dayLabel(p.day)}: ${money(p.revenue)}`}
                />
                <span className="text-[10px] text-forest-deep/60">{dayLabel(p.day)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {s.top_products && (
        <section className="card">
          <h2 className="mb-3 font-bold">الأكثر مبيعًا (آخر 30 يومًا)</h2>
          {s.top_products.length === 0 ? (
            <p className="text-sm text-forest-deep/60">لا توجد مبيعات بعد.</p>
          ) : (
            <ul className="divide-y divide-beige-dark">
              {s.top_products.map((p) => (
                <li key={p.name_ar} className="flex items-center justify-between py-2 text-sm">
                  <span>{p.name_ar}</span>
                  <span className="text-olive">{qty(p.qty)} · {money(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
