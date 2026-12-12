import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { money } from '@/lib/format';
import ReturnForm, { type ReturnLine } from './return-form';

type Sale = {
  id: string; invoice_no: number; sale_date: string; total: number; subtotal: number; customer_id: string | null; customers: { name: string } | null;
  sale_items: { id: string; qty: number; line_total: number; products: { name_ar: string; unit: string } | null;
    sale_item_allocations: { id: string; qty: number; returned_qty: number }[] }[];
};

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ invoice?: string }> }) {
  const { invoice } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('pos.return')) redirect('/dashboard');

  const no = Number((invoice ?? '').replace(/\D/g, ''));
  let sale: Sale | null = null;
  let notFound = false;
  if (no > 0) {
    const { data } = await supabase.from('sales')
      .select('id, invoice_no, sale_date, total, subtotal, customer_id, customers(name), sale_items(id, qty, line_total, products(name_ar, unit), sale_item_allocations(id, qty, returned_qty))')
      .eq('invoice_no', no).maybeSingle();
    sale = (data as unknown as Sale) ?? null;
    notFound = !sale;
  }

  let lines: ReturnLine[] = [];
  if (sale) {
    const ratio = Number(sale.subtotal) === 0 ? 1 : Number(sale.total) / Number(sale.subtotal);
    lines = sale.sale_items.flatMap((it) => it.sale_item_allocations.map((a) => ({
      allocationId: a.id, name: it.products?.name_ar ?? '—', unit: it.products?.unit ?? '',
      maxQty: Number(a.qty) - Number(a.returned_qty), unitRefund: (Number(it.line_total) / Number(it.qty)) * ratio,
    })));
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">مرتجعات المبيعات</h1>
      <form className="flex gap-2"><input name="invoice" defaultValue={invoice ?? ''} inputMode="numeric" placeholder="رقم الفاتورة" dir="ltr" className="input max-w-xs" /><button className="btn">بحث</button></form>
      {notFound && <div className="card text-red-700">لم يتم العثور على فاتورة بهذا الرقم.</div>}
      {sale && (
        <>
          <div className="card text-sm">فاتورة <b>#{sale.invoice_no}</b> · {new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(new Date(sale.sale_date))}
            {' · '}الإجمالي {money(sale.total)}{sale.customers && <> · العميل: <b>{sale.customers.name}</b></>}</div>
          <ReturnForm saleId={sale.id} hasCustomer={!!sale.customer_id} lines={lines} />
        </>)}
    </div>
  );
}
