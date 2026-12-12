'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createSale } from './actions';
import { money, qty as fmtQty } from '@/lib/format';

export type PosProduct = {
  id: string; name_ar: string; name_en: string | null; commercial_name: string | null; barcode: string | null;
  unit: string; selling_price: number; wholesale_price: number; sellable_qty: number;
};
export type PosCustomer = { id: string; name: string; phone: string | null; village: string | null; credit_limit: number; balance: number };
export type PosConfig = {
  tax: { enabled: boolean; rate: number; applies_to_service: boolean };
  service: { enabled: boolean; rate: number };
  business: Record<string, string>;
} | null;

type Method = 'cash' | 'card' | 'bank_transfer' | 'wallet';
type Line = { p: PosProduct; qty: number; wholesale: boolean; discount: number };
type Pay = { method: Method; amount: string };

const METHODS: { value: Method; label: string }[] = [
  { value: 'cash', label: 'نقدي' }, { value: 'card', label: 'بطاقة' },
  { value: 'bank_transfer', label: 'تحويل بنكي' }, { value: 'wallet', label: 'محفظة' },
];

// same rounding as the database (numeric, 2 decimals)
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export default function PosClient({ products, customers, config, can }: {
  products: PosProduct[]; customers: PosCustomer[]; config: PosConfig;
  can: { discount: boolean; credit: boolean; changeRates: boolean; negative: boolean };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [serviceOn, setServiceOn] = useState(config?.service.enabled ?? false);
  const [serviceRate, setServiceRate] = useState(config?.service.rate ?? 0);
  const [taxOn, setTaxOn] = useState(config?.tax.enabled ?? false);
  const [taxRate, setTaxRate] = useState(config?.tax.rate ?? 0);
  const [autoPay, setAutoPay] = useState(true);
  const [pays, setPays] = useState<Pay[]>([{ method: 'cash', amount: '' }]);
  const [allowNegative, setAllowNegative] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return products.filter((p) =>
      [p.name_ar, p.name_en, p.commercial_name, p.barcode].some((v) => v?.toLowerCase().includes(q))).slice(0, 8);
  }, [query, products]);

  const addProduct = (p: PosProduct) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.p.id === p.id);
      if (i >= 0) return ls.map((l, k) => (k === i ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { p, qty: 1, wholesale: false, discount: 0 }];
    });
    setQuery('');
    searchRef.current?.focus();
  };

  // barcode scanners type the code and press Enter
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = query.trim();
    const exact = products.find((p) => p.barcode && p.barcode === q);
    if (exact) addProduct(exact);
    else if (results.length === 1) addProduct(results[0]);
  };

  const price = (l: Line) => Number(l.wholesale ? l.p.wholesale_price : l.p.selling_price);
  const lineTotal = (l: Line) => r2(l.qty * price(l) - l.discount);

  const subtotal = r2(lines.reduce((s, l) => s + lineTotal(l), 0));
  const net = r2(subtotal - discount);
  const service = serviceOn ? r2((net * serviceRate) / 100) : 0;
  const taxBase = net + (config?.tax.applies_to_service ? service : 0);
  const tax = taxOn ? r2((taxBase * taxRate) / 100) : 0;
  const total = r2(net + service + tax);

  const effectivePays: Pay[] = autoPay ? [{ method: pays[0]?.method ?? 'cash', amount: String(total) }] : pays;
  const paid = r2(effectivePays.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const due = r2(total - paid);

  const customer = customers.find((c) => c.id === customerId);
  const overLimit = !!customer && customer.credit_limit > 0 && customer.balance + Math.max(due, 0) > customer.credit_limit;
  const shortLines = lines.filter((l) => l.qty > l.p.sellable_qty);

  const problems: string[] = [];
  if (lines.length === 0) problems.push('السلة فارغة');
  if (net < 0) problems.push('الخصم أكبر من قيمة الفاتورة');
  if (paid > total) problems.push('المدفوع أكبر من الإجمالي');
  if (due > 0 && !customer) problems.push('اختر عميلًا للبيع الآجل');
  if (due > 0 && !can.credit) problems.push('ليست لديك صلاحية البيع الآجل');
  if (shortLines.length > 0 && !(allowNegative && can.negative)) problems.push('كمية أكبر من المتاح للبيع');

  const submit = () => {
    setError(null);
    start(async () => {
      const res = await createSale({
        customerId: customerId || null,
        items: lines.map((l) => ({ productId: l.p.id, qty: l.qty, unitPrice: price(l), discount: l.discount })),
        payments: effectivePays.filter((p) => Number(p.amount) > 0).map((p) => ({ method: p.method, amount: Number(p.amount) })),
        discount,
        serviceRate: serviceOn ? serviceRate : 0,
        taxRate: taxOn ? taxRate : 0,
        allowNegative: allowNegative && can.negative,
        notes: notes.trim() || null,
      });
      if (res.error) setError(res.error);
      else if (res.id) router.push(`/pos/invoice/${res.id}`);
    });
  };

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      {/* ---------- products ---------- */}
      <section className="space-y-3 lg:col-span-2">
        <h1 className="text-xl font-extrabold">نقطة البيع</h1>
        <input
          ref={searchRef} autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey}
          placeholder="ابحث بالاسم أو الاسم التجاري أو امسح الباركود…" className="input" aria-label="بحث عن منتج"
        />
        {results.length > 0 && (
          <ul className="card divide-y divide-beige-dark p-0">
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => addProduct(p)} className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-start hover:bg-beige">
                  <span>
                    <span className="font-semibold">{p.name_ar}</span>
                    {p.name_en && <span className="block text-xs text-forest-deep/60" dir="ltr">{p.name_en}</span>}
                  </span>
                  <span className="text-end text-sm">
                    <span className="block font-bold text-forest">{money(p.selling_price)}</span>
                    <span className={p.sellable_qty <= 0 ? 'text-red-600' : 'text-olive'}>متاح: {fmtQty(p.sellable_qty)} {p.unit}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {query.trim() && results.length === 0 && <p className="text-sm text-forest-deep/60">لا توجد نتائج.</p>}
      </section>

      {/* ---------- cart ---------- */}
      <section className="card space-y-4 lg:col-span-3">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-olive">
              <tr><th className="py-1 text-start">الصنف</th><th>الكمية</th><th>السعر</th>{can.discount && <th>خصم</th>}<th>الإجمالي</th><th /></tr>
            </thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-forest-deep/50">أضف أصنافًا من القائمة</td></tr>}
              {lines.map((l, i) => (
                <tr key={l.p.id} className="border-t border-beige-dark align-top">
                  <td className="py-2 pe-2">
                    <div className="font-semibold">{l.p.name_ar}</div>
                    {l.qty > l.p.sellable_qty && <div className="text-xs text-red-600">المتاح {fmtQty(l.p.sellable_qty)}</div>}
                  </td>
                  <td><input type="number" min={0.001} step="any" value={l.qty} dir="ltr" aria-label="الكمية"
                    onChange={(e) => setLine(i, { qty: Math.max(0, Number(e.target.value)) })} className="input w-20 px-2 py-1" /></td>
                  <td>
                    <button type="button" onClick={() => setLine(i, { wholesale: !l.wholesale })}
                      className="rounded-lg px-2 py-1 text-xs ring-1 ring-olive/40 hover:bg-beige" title="تبديل بين سعر القطاعي والجملة">
                      {money(price(l))} · {l.wholesale ? 'جملة' : 'قطاعي'}
                    </button>
                  </td>
                  {can.discount && (
                    <td><input type="number" min={0} step="any" value={l.discount} dir="ltr" aria-label="خصم الصنف"
                      onChange={(e) => setLine(i, { discount: Math.max(0, Number(e.target.value)) })} className="input w-20 px-2 py-1" /></td>
                  )}
                  <td className="font-bold">{money(lineTotal(l))}</td>
                  <td><button type="button" aria-label="حذف" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} className="px-2 text-red-600">✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-sm font-semibold">العميل</span>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="input">
              <option value="">عميل نقدي (بدون حساب)</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.village ? ` – ${c.village}` : ''}</option>)}
            </select>
            {customer && (
              <span className={`text-xs ${overLimit ? 'text-red-600' : 'text-olive'}`}>
                الرصيد الحالي: {money(customer.balance)}{customer.credit_limit > 0 && ` · حد الائتمان ${money(customer.credit_limit)}`}
                {overLimit && ' · هذه الفاتورة تتجاوز الحد (تحتاج صلاحية مدير)'}
              </span>
            )}
          </label>
          {can.discount && (
            <label className="space-y-1">
              <span className="text-sm font-semibold">خصم على الفاتورة</span>
              <input type="number" min={0} step="any" value={discount} dir="ltr" onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))} className="input" />
            </label>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset className="flex items-center gap-2">
            <input id="svc" type="checkbox" checked={serviceOn} disabled={!config?.service.enabled && !can.changeRates}
              onChange={(e) => setServiceOn(e.target.checked)} />
            <label htmlFor="svc" className="text-sm font-semibold">خدمة</label>
            <input type="number" min={0} max={100} step="any" value={serviceRate} dir="ltr" aria-label="نسبة الخدمة"
              disabled={!serviceOn || !can.changeRates} onChange={(e) => setServiceRate(Number(e.target.value))} className="input w-20 px-2 py-1" />
            <span className="text-sm">%</span>
          </fieldset>
          <fieldset className="flex items-center gap-2">
            <input id="tax" type="checkbox" checked={taxOn} disabled={!config?.tax.enabled && !can.changeRates}
              onChange={(e) => setTaxOn(e.target.checked)} />
            <label htmlFor="tax" className="text-sm font-semibold">ضريبة</label>
            <input type="number" min={0} max={100} step="any" value={taxRate} dir="ltr" aria-label="نسبة الضريبة"
              disabled={!taxOn || !can.changeRates} onChange={(e) => setTaxRate(Number(e.target.value))} className="input w-20 px-2 py-1" />
            <span className="text-sm">%</span>
          </fieldset>
        </div>

        <dl className="space-y-1 rounded-xl bg-beige p-4 text-sm">
          <div className="flex justify-between"><dt>الإجمالي قبل الخصم</dt><dd>{money(subtotal)}</dd></div>
          {discount > 0 && <div className="flex justify-between"><dt>خصم</dt><dd>− {money(discount)}</dd></div>}
          {service > 0 && <div className="flex justify-between"><dt>خدمة {serviceRate}%</dt><dd>{money(service)}</dd></div>}
          {tax > 0 && <div className="flex justify-between"><dt>ضريبة {taxRate}%</dt><dd>{money(tax)}</dd></div>}
          <div className="flex justify-between border-t border-beige-dark pt-2 text-lg font-extrabold text-forest"><dt>الإجمالي</dt><dd>{money(total)}</dd></div>
        </dl>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">الدفع</span>
            <button type="button" className="text-xs text-olive underline"
              onClick={() => { if (autoPay) setPays([{ method: pays[0]?.method ?? 'cash', amount: String(total) }]); setAutoPay(!autoPay); }}>
              {autoPay ? 'تعديل المبالغ / تقسيم الدفع / آجل' : 'دفع كامل المبلغ'}
            </button>
          </div>
          {effectivePays.map((p, i) => (
            <div key={i} className="flex gap-2">
              <select value={p.method} onChange={(e) => setPays((ps) => (autoPay ? [{ method: e.target.value as Method, amount: '' }] : ps.map((x, k) => (k === i ? { ...x, method: e.target.value as Method } : x))))} className="input w-36">
                {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              <input type="number" min={0} step="any" dir="ltr" value={p.amount} disabled={autoPay} aria-label="المبلغ المدفوع"
                onChange={(e) => setPays((ps) => ps.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)))} className="input" />
              {!autoPay && pays.length > 1 && <button type="button" onClick={() => setPays((ps) => ps.filter((_, k) => k !== i))} className="px-2 text-red-600" aria-label="حذف الدفعة">✕</button>}
            </div>
          ))}
          {!autoPay && <button type="button" className="text-xs text-olive underline" onClick={() => setPays((ps) => [...ps, { method: 'cash', amount: '' }])}>+ إضافة طريقة دفع</button>}
          {due > 0 && <p className="text-sm font-semibold text-amber-700">المتبقي آجل على العميل: {money(due)}</p>}
        </div>

        {can.negative && shortLines.length > 0 && (
          <label className="flex items-center gap-2 text-sm text-amber-800">
            <input type="checkbox" checked={allowNegative} onChange={(e) => setAllowNegative(e.target.checked)} />
            السماح بالبيع بالسالب (بتصريح) للأصناف التي تتجاوز المتاح
          </label>
        )}
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات (اختياري)" className="input" maxLength={500} />

        {(problems.length > 0 && lines.length > 0) && <ul className="list-disc ps-5 text-sm text-red-700">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button type="button" onClick={submit} disabled={pending || problems.length > 0} className="btn w-full py-3 text-lg">
          {pending ? 'جارٍ الحفظ…' : `إتمام البيع · ${money(total)}`}
        </button>
      </section>
    </div>
  );
}
