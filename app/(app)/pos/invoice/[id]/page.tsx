import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money, qty } from '@/lib/format';
import PrintButton from './print-button';

type Sale = {
  invoice_no: number; sale_date: string; subtotal: number; discount_amount: number;
  service_rate: number; service_amount: number; tax_rate: number; tax_amount: number;
  total: number; paid_amount: number; due_amount: number; notes: string | null;
  customers: { name: string; phone: string | null } | null;
  sale_items: { qty: number; unit_price: number; discount_amount: number; line_total: number; products: { name_ar: string; unit: string } | null }[];
  sale_payments: { method: string; amount: number }[];
  sale_returns: { refund_amount: number }[];
};

const METHOD_AR: Record<string, string> = { cash: 'نقدي', card: 'بطاقة', bank_transfer: 'تحويل بنكي', wallet: 'محفظة' };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await getSession();

  const { data: sale } = await supabase
    .from('sales')
    .select('invoice_no, sale_date, subtotal, discount_amount, service_rate, service_amount, tax_rate, tax_amount, total, paid_amount, due_amount, notes, customers(name, phone), sale_items(qty, unit_price, discount_amount, line_total, products(name_ar, unit)), sale_payments(method, amount), sale_returns(refund_amount)')
    .eq('id', id)
    .maybeSingle<Sale>();
  if (!sale) notFound();

  const { data: cfg } = await supabase.rpc('pos_config');
  const biz = (cfg?.business ?? {}) as Record<string, string>;
  const date = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(sale.sale_date));

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="no-print flex gap-2">
        <PrintButton />
        <Link href="/pos" className="rounded-xl px-4 py-2.5 ring-1 ring-forest/30 hover:bg-beige">فاتورة جديدة</Link>
      </div>

      <article className="card space-y-3 text-sm print:shadow-none print:ring-0">
        <header className="text-center">
          <h1 className="text-lg font-extrabold">{biz.name_ar ?? 'سيدرا للتنمية الزراعية'}</h1>
          <p className="text-xs text-forest-deep/60">{biz.city ?? 'برج العرب'}</p>
        </header>

        <div className="flex justify-between text-xs">
          <span>فاتورة رقم: <b>{sale.invoice_no}</b></span>
          <span>{date}</span>
        </div>
        {sale.customers && <div className="text-xs">العميل: <b>{sale.customers.name}</b>{sale.customers.phone ? ` · ${sale.customers.phone}` : ''}</div>}

        <table className="w-full">
          <thead className="border-y border-beige-dark text-olive">
            <tr><th className="py-1 text-start">الصنف</th><th>الكمية</th><th>السعر</th><th className="text-end">الإجمالي</th></tr>
          </thead>
          <tbody>
            {sale.sale_items.map((it, i) => (
              <tr key={i} className="border-b border-beige-dark/60">
                <td className="py-1">{it.products?.name_ar}</td>
                <td className="text-center">{qty(it.qty)} {it.products?.unit}</td>
                <td className="text-center">{money(it.unit_price)}</td>
                <td className="text-end">{money(it.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="space-y-1">
          <div className="flex justify-between"><dt>المجموع</dt><dd>{money(sale.subtotal)}</dd></div>
          {Number(sale.discount_amount) > 0 && <div className="flex justify-between"><dt>خصم</dt><dd>− {money(sale.discount_amount)}</dd></div>}
          {Number(sale.service_amount) > 0 && <div className="flex justify-between"><dt>خدمة {Number(sale.service_rate)}%</dt><dd>{money(sale.service_amount)}</dd></div>}
          {Number(sale.tax_amount) > 0 && <div className="flex justify-between"><dt>ضريبة {Number(sale.tax_rate)}%</dt><dd>{money(sale.tax_amount)}</dd></div>}
          <div className="flex justify-between border-t border-beige-dark pt-1 text-base font-extrabold"><dt>الإجمالي</dt><dd>{money(sale.total)}</dd></div>
          {sale.sale_payments.map((p, i) => (
            <div key={i} className="flex justify-between text-xs"><dt>مدفوع ({METHOD_AR[p.method] ?? p.method})</dt><dd>{money(p.amount)}</dd></div>
          ))}
          {Number(sale.due_amount) > 0 && <div className="flex justify-between font-bold text-red-700"><dt>المتبقي (آجل)</dt><dd>{money(sale.due_amount)}</dd></div>}
          {sale.sale_returns.length > 0 && <div className="flex justify-between text-xs text-red-700"><dt>مرتجع</dt><dd>− {money(sale.sale_returns.reduce((s, r) => s + Number(r.refund_amount), 0))}</dd></div>}
        </dl>

        {sale.notes && <p className="text-xs">ملاحظات: {sale.notes}</p>}
        <p className="pt-2 text-center text-xs text-forest-deep/60">شكرًا لتعاملكم معنا</p>
      </article>
    </div>
  );
}
