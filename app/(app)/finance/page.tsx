import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money } from '@/lib/format';
import ActionForm, { Field } from '@/components/action-form';
import { recordExpense, reverseTransaction, closeDay } from './actions';

const KIND_AR: Record<string, string> = { sale_payment: 'دفعة بيع', purchase_payment: 'دفعة شراء', customer_payment: 'دفعة عميل', supplier_payment: 'دفعة مورد',
  refund: 'مرتجع نقدي', expense: 'مصروف', other_income: 'إيراد آخر', reversal: 'قيد عكسي' };
const METHOD_AR: Record<string, string> = { cash: 'نقدي', card: 'بطاقة', bank_transfer: 'تحويل', wallet: 'محفظة' };
const REVERSIBLE = new Set(['expense', 'other_income', 'customer_payment', 'supplier_payment']);
const CATEGORIES = ['إيجار', 'كهرباء ومياه', 'مرتبات', 'نقل وشحن', 'صيانة', 'اتصالات', 'مشتريات متنوعة', 'أخرى'];
const cairoDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

type Tx = { id: string; occurred_at: string; kind: string; direction: number; amount: number; method: string; party_type: string | null; party_id: string | null;
  category: string | null; description: string | null; reverses_id: string | null };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('finance.view')) redirect('/dashboard');
  const today = cairoDay();

  let q = supabase.from('financial_transactions').select('id, occurred_at, kind, direction, amount, method, party_type, party_id, category, description, reverses_id')
    .order('occurred_at', { ascending: false }).limit(150);
  if (kind && KIND_AR[kind]) q = q.eq('kind', kind);

  const [tx, cash, closings, cust, supp] = await Promise.all([
    q, supabase.rpc('cash_expected', { p_date: today }),
    supabase.from('daily_closings').select('id, closing_date, expected_cash, counted_cash, difference, notes').order('closing_date', { ascending: false }).limit(10),
    supabase.from('customers').select('id, name'), supabase.from('suppliers').select('id, name'),
  ]);
  if (tx.error) return <div className="card text-red-700">تعذّر تحميل الحسابات: {tx.error.message}</div>;

  const names = new Map<string, string>([...(cust.data ?? []), ...(supp.data ?? [])].map((x: { id: string; name: string }) => [x.id, x.name]));
  const rows = (tx.data ?? []) as unknown as Tx[];
  const reversed = new Set(rows.filter((r) => r.reverses_id).map((r) => r.reverses_id as string));
  const canExpense = permissions.has('finance.expense');
  const canReverse = permissions.has('finance.reverse');
  const canClose = permissions.has('pos.close_day');
  const fmt = (iso: string) => new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(iso));

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-extrabold">الحسابات</h1>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="card"><div className="text-sm text-olive">صافي حركة النقدية اليوم</div>
          <div className="mt-1 text-2xl font-extrabold text-forest">{cash.error ? '—' : money(cash.data)}</div>
          <div className="mt-1 text-xs text-forest-deep/60">كل ما دخل وخرج نقدًا اليوم (بدون رصيد أول اليوم)</div></div>
      </section>

      {canExpense && (
        <section className="space-y-2">
          <h2 className="font-bold">تسجيل مصروف</h2>
          <ActionForm action={recordExpense} submit="تسجيل المصروف" className="card grid gap-3 sm:grid-cols-4">
            <Field label="النوع *"><input name="category" list="cats" required className="input" /><datalist id="cats">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist></Field>
            <Field label="المبلغ *"><input name="amount" type="number" step="any" min="0" required dir="ltr" className="input" /></Field>
            <Field label="طريقة الدفع"><select name="method" className="input">{Object.entries(METHOD_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="بيان"><input name="description" className="input" /></Field>
          </ActionForm>
        </section>
      )}

      {canClose && (
        <section className="space-y-2">
          <h2 className="font-bold">إقفال اليومية</h2>
          <ActionForm action={closeDay} submit="إقفال اليوم" className="card grid gap-3 sm:grid-cols-4">
            <Field label="التاريخ"><input name="date" type="date" defaultValue={today} required className="input" /></Field>
            <Field label="رصيد الدرج أول اليوم"><input name="opening" type="number" step="any" min="0" defaultValue={0} dir="ltr" className="input" /></Field>
            <Field label="المبلغ المعدود بالدرج الآن *"><input name="actual" type="number" step="any" min="0" required dir="ltr" className="input" /></Field>
            <Field label="ملاحظات"><input name="notes" className="input" /></Field>
          </ActionForm>
          {(closings.data ?? []).length > 0 && (
            <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="text-olive"><tr><th className="text-start">اليوم</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th></tr></thead><tbody>
              {(closings.data ?? []).map((c) => (<tr key={c.id} className="border-t border-beige-dark"><td className="py-1.5">{c.closing_date}</td><td className="text-center">{money(c.expected_cash)}</td>
                <td className="text-center">{money(c.counted_cash)}</td><td className={`text-center font-bold ${Number(c.difference) === 0 ? 'text-green-700' : 'text-red-600'}`}>{money(c.difference)}</td></tr>))}</tbody></table></div>)}
        </section>
      )}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">آخر المعاملات</h2>
          <form className="flex gap-2"><select name="kind" defaultValue={kind ?? ''} className="input"><option value="">كل الأنواع</option>
            {Object.entries(KIND_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><button className="btn">تصفية</button></form>
        </div>
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-beige text-olive"><tr><th className="p-3 text-start">الوقت</th><th className="text-start">النوع</th><th>المبلغ</th><th>الطريقة</th><th className="text-start">البيان</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const isReversed = reversed.has(r.id);
                const party = r.party_id ? names.get(r.party_id) : null;
                return (
                  <tr key={r.id} className={`border-t border-beige-dark align-top ${isReversed ? 'text-forest-deep/40 line-through' : ''}`}>
                    <td className="p-3">{fmt(r.occurred_at)}</td>
                    <td>{KIND_AR[r.kind] ?? r.kind}{r.category ? ` – ${r.category}` : ''}</td>
                    <td className={`text-center font-bold ${r.direction > 0 ? 'text-green-700' : 'text-red-600'}`}>{r.direction > 0 ? '+' : '−'}{money(r.amount)}</td>
                    <td className="text-center">{METHOD_AR[r.method] ?? r.method}</td>
                    <td className="text-xs">{[party, r.description].filter(Boolean).join(' · ')}</td>
                    <td className="px-3 no-underline">
                      {canReverse && REVERSIBLE.has(r.kind) && !isReversed && (
                        <details><summary className="cursor-pointer text-xs text-olive underline">عكس</summary>
                          <ActionForm action={reverseTransaction} submit="تأكيد العكس" className="mt-2 flex flex-wrap items-center gap-2">
                            <input type="hidden" name="id" value={r.id} />
                            <input name="reason" required placeholder="سبب العكس (مطلوب)" className="input w-48 px-2 py-1 text-xs" />
                          </ActionForm></details>)}
                    </td>
                  </tr>);
              })}
              {rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-forest-deep/50">لا توجد معاملات.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-forest-deep/60">لا يمكن تعديل أو حذف أي معاملة مالية. التصحيح يتم بقيد عكسي جديد يظهر في السجل. دفعات البيع والشراء تُصحَّح من المرتجعات أو فاتورة الشراء نفسها.</p>
      </section>
    </div>
  );
}
