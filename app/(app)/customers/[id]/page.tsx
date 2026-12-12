import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money } from '@/lib/format';
import ActionForm, { Field } from '@/components/action-form';
import { recordPartyPayment } from '../actions';

const fmt = (iso: string) => new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(new Date(iso));

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('customers.view')) redirect('/dashboard');

  const { data: c } = await supabase.from('customers').select('*').eq('id', id).maybeSingle();
  if (!c) notFound();
  const canPay = permissions.has('finance.record_payment');

  const [bal, sales, ledger, cycles] = await Promise.all([
    supabase.from('v_customer_balances').select('balance').eq('id', id).maybeSingle(),
    permissions.has('pos.view')
      ? supabase.from('sales').select('id, invoice_no, sale_date, total, paid_amount, due_amount').eq('customer_id', id).order('sale_date', { ascending: false }).limit(30)
      : Promise.resolve({ data: null }),
    permissions.has('finance.view')
      ? supabase.from('ledger_entries').select('id, entry_date, amount, description').eq('party_type', 'customer').eq('party_id', id).order('entry_date', { ascending: false }).limit(30)
      : Promise.resolve({ data: null }),
    permissions.has('crm.view')
      ? supabase.from('crop_cycles').select('id, crop, variety, growth_stage, status').eq('customer_id', id).order('created_at', { ascending: false })
      : Promise.resolve({ data: null }),
  ]);
  const balance = Number(bal.data?.balance ?? 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold">{c.name}</h1>
          <p className="text-sm text-olive" dir="ltr">{c.phone}</p>
          <p className="text-sm">{[c.village, c.farm_size_feddan ? `${c.farm_size_feddan} فدان` : null, (c.main_crops ?? []).join('، ')].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="card text-center"><div className="text-sm text-olive">الرصيد المستحق على العميل</div>
          <div className={`text-2xl font-extrabold ${balance > 0 ? 'text-amber-700' : 'text-forest'}`}>{money(balance)}</div></div>
      </div>
      {c.notes && <p className="card text-sm">{c.notes}</p>}

      {canPay && (
        <section className="space-y-2">
          <h2 className="font-bold">تسجيل دفعة من العميل</h2>
          <ActionForm action={recordPartyPayment} submit="تسجيل الدفعة" className="card grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="type" value="customer" /><input type="hidden" name="party" value={c.id} />
            <Field label="المبلغ"><input name="amount" type="number" step="any" min="0" required dir="ltr" className="input" /></Field>
            <Field label="طريقة الدفع"><select name="method" className="input"><option value="cash">نقدي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="wallet">محفظة</option></select></Field>
            <Field label="ملاحظة" wide><input name="note" className="input" /></Field>
          </ActionForm>
        </section>
      )}

      {cycles.data && (
        <section className="card">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-bold">المتابعة الزراعية</h2>
            {permissions.has('crm.manage') && <Link href={`/crm/new?customer=${c.id}`} className="text-sm text-olive underline">+ دورة زراعية</Link>}</div>
          {cycles.data.length === 0 ? <p className="text-sm text-forest-deep/50">لا توجد دورات زراعية.</p> :
            <ul className="divide-y divide-beige-dark text-sm">{cycles.data.map((x) => (
              <li key={x.id} className="py-2"><Link href={`/crm/${x.id}`} className="font-semibold text-forest underline">{x.crop}{x.variety ? ` – ${x.variety}` : ''}</Link>
                <span className="ms-2 text-olive">{x.growth_stage}</span>{x.status !== 'active' && <span className="ms-2 text-xs">({x.status === 'harvested' ? 'تم الحصاد' : 'متوقفة'})</span>}</li>))}</ul>}
        </section>
      )}

      {sales.data && (
        <section className="card overflow-x-auto">
          <h2 className="mb-2 font-bold">آخر الفواتير</h2>
          <table className="w-full text-sm"><thead className="text-olive"><tr><th className="text-start">فاتورة</th><th>التاريخ</th><th>الإجمالي</th><th>المتبقي</th></tr></thead>
            <tbody>{sales.data.map((s) => (
              <tr key={s.id} className="border-t border-beige-dark">
                <td className="py-1.5"><Link href={`/pos/invoice/${s.id}`} className="text-forest underline">#{s.invoice_no}</Link></td>
                <td className="text-center">{fmt(s.sale_date)}</td><td className="text-center">{money(s.total)}</td>
                <td className={`text-center ${Number(s.due_amount) > 0 ? 'font-bold text-amber-700' : ''}`}>{money(s.due_amount)}</td></tr>))}
              {sales.data.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-forest-deep/50">لا توجد فواتير.</td></tr>}</tbody></table>
        </section>
      )}

      {ledger.data && (
        <section className="card overflow-x-auto">
          <h2 className="mb-2 font-bold">كشف الحساب</h2>
          <table className="w-full text-sm"><thead className="text-olive"><tr><th className="text-start">التاريخ</th><th className="text-start">البيان</th><th>المبلغ</th></tr></thead>
            <tbody>{ledger.data.map((l) => (
              <tr key={l.id} className="border-t border-beige-dark"><td className="py-1.5">{fmt(l.entry_date)}</td><td>{l.description ?? '—'}</td>
                <td className={`text-center font-bold ${Number(l.amount) > 0 ? 'text-amber-700' : 'text-green-700'}`}>{Number(l.amount) > 0 ? 'عليه ' : 'له '}{money(Math.abs(Number(l.amount)))}</td></tr>))}
              {ledger.data.length === 0 && <tr><td colSpan={3} className="py-4 text-center text-forest-deep/50">لا توجد حركات.</td></tr>}</tbody></table>
        </section>
      )}
    </div>
  );
}
