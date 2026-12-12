import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money, qty } from '@/lib/format';
import PrintButton from '@/components/print-button';

const REPORTS: [string, string][] = [
  ['sales_daily', 'المبيعات اليومية'], ['sales_monthly', 'المبيعات الشهرية'], ['pnl', 'الأرباح والخسائر'],
  ['product_profit', 'ربحية المنتجات'], ['best', 'الأكثر مبيعًا'], ['employees', 'أداء الموظفين'], ['tax', 'الضريبة والخدمة'],
  ['inventory', 'جرد المخزون'], ['expired', 'المنتهية والقريبة'], ['customer_debts', 'مديونيات العملاء'], ['supplier_debts', 'مستحقات الموردين'],
];

type Table = { cols: string[]; rows: (string | number)[][]; foot?: (string | number)[] };
const n = (v: unknown) => Number(v ?? 0);
const sum = (xs: unknown[]) => xs.reduce<number>((s, x) => s + n(x), 0);
const cairoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ r?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('reports.view')) redirect('/dashboard');

  const r = sp.r && REPORTS.some(([k]) => k === sp.r) ? sp.r : 'sales_daily';
  const today = cairoDay();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : `${today.slice(0, 7)}-01`;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to! : today;
  const title = REPORTS.find(([k]) => k === r)![1];
  const ranged = !['inventory', 'expired', 'customer_debts', 'supplier_debts'].includes(r);

  let table: Table = { cols: [], rows: [] };
  let error: string | null = null;

  try {
    if (r === 'sales_daily' || r === 'sales_monthly') {
      const { data, error: e } = await supabase.from('v_daily_sales').select('sale_day, invoices, revenue, gross_profit').gte('sale_day', from).lte('sale_day', to).order('sale_day');
      if (e) throw e;
      const d = data ?? [];
      if (r === 'sales_daily') {
        table = { cols: ['اليوم', 'عدد الفواتير', 'صافي المبيعات (بدون ضريبة)', 'إجمالي الربح'],
          rows: d.map((x) => [x.sale_day, n(x.invoices), money(x.revenue), money(x.gross_profit)]),
          foot: ['الإجمالي', sum(d.map((x) => x.invoices)), money(sum(d.map((x) => x.revenue))), money(sum(d.map((x) => x.gross_profit)))] };
      } else {
        const by = new Map<string, { inv: number; rev: number; gp: number }>();
        d.forEach((x) => { const k = String(x.sale_day).slice(0, 7); const m = by.get(k) ?? { inv: 0, rev: 0, gp: 0 };
          by.set(k, { inv: m.inv + n(x.invoices), rev: m.rev + n(x.revenue), gp: m.gp + n(x.gross_profit) }); });
        const rows = [...by.entries()];
        table = { cols: ['الشهر', 'عدد الفواتير', 'صافي المبيعات (بدون ضريبة)', 'إجمالي الربح'],
          rows: rows.map(([k, m]) => [k, m.inv, money(m.rev), money(m.gp)]),
          foot: ['الإجمالي', sum(rows.map(([, m]) => m.inv)), money(sum(rows.map(([, m]) => m.rev))), money(sum(rows.map(([, m]) => m.gp)))] };
      }
    } else if (r === 'pnl') {
      const { data, error: e } = await supabase.rpc('report_pnl', { p_from: from, p_to: to });
      if (e) throw e;
      table = { cols: ['البند', 'القيمة'], rows: [
        ['صافي المبيعات (بدون ضريبة، بعد المرتجعات)', money(data.revenue)], ['تكلفة البضاعة المباعة (تكلفة الدفعات الفعلية)', money(data.cogs)],
        ['إجمالي الربح', money(data.gross_profit)], ['المصروفات', money(data.expenses)], ['صافي الربح', money(data.net_profit)],
        ['ضريبة محصّلة (مستحقة للجهة الضريبية)', money(data.tax_collected)], ['خدمة محصّلة', money(data.service_charged)]] };
    } else if (r === 'product_profit' || r === 'best') {
      const { data, error: e } = await supabase.rpc('report_product_profit', { p_from: from, p_to: to });
      if (e) throw e;
      const d = (data ?? []) as { name_ar: string; qty: number; revenue: number; cost: number; profit: number }[];
      if (r === 'best') {
        const top = [...d].sort((a, b) => n(b.qty) - n(a.qty)).slice(0, 30);
        table = { cols: ['المنتج', 'الكمية المباعة', 'الإيراد'], rows: top.map((x) => [x.name_ar, qty(x.qty), money(x.revenue)]) };
      } else {
        const top = [...d].sort((a, b) => n(b.profit) - n(a.profit));
        table = { cols: ['المنتج', 'الإيراد', 'التكلفة', 'الربح', 'هامش الربح'],
          rows: top.map((x) => [x.name_ar, money(x.revenue), money(x.cost), money(x.profit), n(x.revenue) > 0 ? `${Math.round((n(x.profit) / n(x.revenue)) * 100)}%` : '—']),
          foot: ['الإجمالي', money(sum(d.map((x) => x.revenue))), money(sum(d.map((x) => x.cost))), money(sum(d.map((x) => x.profit))), ''] };
      }
    } else if (r === 'employees') {
      const { data, error: e } = await supabase.rpc('report_employee_perf', { p_from: from, p_to: to });
      if (e) throw e;
      const d = (data ?? []) as { cashier: string; invoices: number; revenue: number; gross_profit: number }[];
      table = { cols: ['الموظف', 'عدد الفواتير', 'صافي المبيعات', 'إجمالي الربح'], rows: d.map((x) => [x.cashier, n(x.invoices), money(x.revenue), money(x.gross_profit)]) };
    } else if (r === 'tax') {
      const { data, error: e } = await supabase.from('v_tax_summary').select('sale_day, net_tax_collected, service_charged, invoiced_total').gte('sale_day', from).lte('sale_day', to).order('sale_day');
      if (e) throw e;
      const d = data ?? [];
      table = { cols: ['اليوم', 'الضريبة (بعد المرتجعات)', 'الخدمة', 'إجمالي الفواتير'], rows: d.map((x) => [x.sale_day, money(x.net_tax_collected), money(x.service_charged), money(x.invoiced_total)]),
        foot: ['الإجمالي', money(sum(d.map((x) => x.net_tax_collected))), money(sum(d.map((x) => x.service_charged))), money(sum(d.map((x) => x.invoiced_total)))] };
    } else if (r === 'inventory') {
      if (!permissions.has('inventory.view')) throw new Error('ليست لديك صلاحية عرض المخزون.');
      const { data, error: e } = await supabase.from('product_batches').select('remaining_qty, unit_cost, products(name_ar, unit)').gt('remaining_qty', 0).eq('is_negative_buffer', false);
      if (e) throw e;
      const by = new Map<string, { unit: string; q: number; v: number }>();
      ((data ?? []) as unknown as { remaining_qty: number; unit_cost: number; products: { name_ar: string; unit: string } | null }[]).forEach((b) => {
        const k = b.products?.name_ar ?? '—'; const m = by.get(k) ?? { unit: b.products?.unit ?? '', q: 0, v: 0 };
        by.set(k, { unit: m.unit, q: m.q + n(b.remaining_qty), v: m.v + n(b.remaining_qty) * n(b.unit_cost) }); });
      const rows = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ar'));
      table = { cols: ['المنتج', 'الكمية', 'القيمة بالتكلفة'], rows: rows.map(([k, m]) => [k, `${qty(m.q)} ${m.unit}`, money(m.v)]), foot: ['الإجمالي', '', money(sum(rows.map(([, m]) => m.v)))] };
    } else if (r === 'expired') {
      const { data, error: e } = await supabase.from('v_expiring_batches').select('name_ar, batch_no, expiry_date, remaining_qty, days_left, is_expired').order('expiry_date');
      if (e) throw e;
      table = { cols: ['المنتج', 'الدفعة', 'تاريخ الانتهاء', 'المتبقي', 'الحالة'],
        rows: (data ?? []).map((x) => [x.name_ar, x.batch_no, x.expiry_date, qty(x.remaining_qty), x.is_expired ? 'منتهية' : `باقي ${x.days_left} يوم`]) };
    } else {
      const supplier = r === 'supplier_debts';
      const { data, error: e } = await supabase.from(supplier ? 'v_supplier_balances' : 'v_customer_balances').select('*').gt('balance', 0).order('balance', { ascending: false });
      if (e) throw e;
      const d = data ?? [];
      table = { cols: [supplier ? 'المورد' : 'العميل', 'الهاتف', 'المبلغ'], rows: d.map((x) => [x.name, x.phone ?? '—', money(x.balance)]), foot: ['الإجمالي', '', money(sum(d.map((x) => x.balance)))] };
    }
  } catch (e) {
    error = (e as { message?: string }).message ?? 'تعذّر تحميل التقرير';
  }

  return (
    <div className="space-y-4">
      <form className="no-print flex flex-wrap items-end gap-2">
        <label className="space-y-1"><span className="text-sm font-semibold">التقرير</span>
          <select name="r" defaultValue={r} className="input">{REPORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {ranged && <>
          <label className="space-y-1"><span className="text-sm font-semibold">من</span><input type="date" name="from" defaultValue={from} className="input" /></label>
          <label className="space-y-1"><span className="text-sm font-semibold">إلى</span><input type="date" name="to" defaultValue={to} className="input" /></label></>}
        <button className="btn">عرض</button><PrintButton label="طباعة / حفظ PDF" />
      </form>

      <h1 className="text-xl font-extrabold">{title}{ranged && <span className="ms-2 text-sm font-normal text-olive">من {from} إلى {to}</span>}</h1>
      {error ? <div className="card text-red-700">{error}</div> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-beige text-olive"><tr>{table.cols.map((c, i) => <th key={c} className={`p-3 ${i === 0 ? 'text-start' : ''}`}>{c}</th>)}</tr></thead>
            <tbody>
              {table.rows.map((row, i) => <tr key={i} className="border-t border-beige-dark">{row.map((v, j) => <td key={j} className={`p-3 ${j === 0 ? '' : 'text-center'}`}>{v}</td>)}</tr>)}
              {table.rows.length === 0 && <tr><td colSpan={table.cols.length} className="p-6 text-center text-forest-deep/50">لا توجد بيانات في هذه الفترة.</td></tr>}
            </tbody>
            {table.foot && table.rows.length > 0 && <tfoot><tr className="border-t-2 border-olive font-bold">{table.foot.map((v, j) => <td key={j} className={`p-3 ${j === 0 ? '' : 'text-center'}`}>{v}</td>)}</tr></tfoot>}
          </table>
        </div>)}
    </div>
  );
}
