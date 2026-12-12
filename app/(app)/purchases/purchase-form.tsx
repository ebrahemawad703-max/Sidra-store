'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createPurchase } from './actions';
import { money } from '@/lib/format';

type Opt = { id: string; name: string };
type Prod = { id: string; name_ar: string; unit: string };
type Line = { productId: string; batchNo: string; expiryDate: string; qty: string; unitCost: string };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const emptyLine = (): Line => ({ productId: '', batchNo: '', expiryDate: '', qty: '', unitCost: '' });

export default function PurchaseForm({ suppliers, products }: { suppliers: Opt[]; products: Prod[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [discount, setDiscount] = useState('');
  const [paid, setPaid] = useState('');           // empty = pay the full amount
  const [method, setMethod] = useState<'cash' | 'card' | 'bank_transfer' | 'wallet'>('cash');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const subtotal = r2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unitCost) || 0), 0));
  const total = r2(subtotal - (Number(discount) || 0));
  const paidNum = paid === '' ? total : Number(paid) || 0;
  const due = r2(total - paidNum);
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const submit = () => {
    setError(null);
    start(async () => {
      const res = await createPurchase({
        supplierId, invoiceNo: invoiceNo.trim() || null,
        items: lines.map((l) => ({ productId: l.productId, batchNo: l.batchNo, expiryDate: l.expiryDate || null, qty: Number(l.qty), unitCost: Number(l.unitCost) })),
        discount: Number(discount) || 0, paid: paidNum, method, notes: notes.trim() || null,
      });
      if (res.error) setError(res.error); else router.push('/purchases');
    });
  };

  return (
    <div className="card space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1"><span className="text-sm font-semibold">المورد *</span>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="input">
            <option value="">— اختر —</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
        <label className="space-y-1"><span className="text-sm font-semibold">رقم فاتورة المورد</span>
          <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className="input" dir="ltr" /></label>
      </div>

      <div className="space-y-3">
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 rounded-xl bg-beige p-3 sm:grid-cols-6">
            <select value={l.productId} onChange={(e) => set(i, { productId: e.target.value })} className="input sm:col-span-2" aria-label="المنتج">
              <option value="">— المنتج —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name_ar} ({p.unit})</option>)}
            </select>
            <input value={l.batchNo} onChange={(e) => set(i, { batchNo: e.target.value })} placeholder="رقم الدفعة" dir="ltr" className="input" aria-label="رقم الدفعة" />
            <input type="date" value={l.expiryDate} onChange={(e) => set(i, { expiryDate: e.target.value })} className="input" aria-label="تاريخ الانتهاء" title="تاريخ الانتهاء" />
            <input type="number" step="any" min="0" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} placeholder="الكمية" dir="ltr" className="input" aria-label="الكمية" />
            <div className="flex gap-1">
              <input type="number" step="any" min="0" value={l.unitCost} onChange={(e) => set(i, { unitCost: e.target.value })} placeholder="تكلفة الوحدة" dir="ltr" className="input" aria-label="تكلفة الوحدة" />
              {lines.length > 1 && <button type="button" aria-label="حذف السطر" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} className="px-2 text-red-600">✕</button>}
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} className="text-sm text-olive underline">+ إضافة صنف</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1"><span className="text-sm font-semibold">خصم المورد</span>
          <input type="number" step="any" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} dir="ltr" className="input" /></label>
        <label className="space-y-1"><span className="text-sm font-semibold">المدفوع (فاضي = الدفع كامل)</span>
          <input type="number" step="any" min="0" value={paid} onChange={(e) => setPaid(e.target.value)} dir="ltr" className="input" placeholder={String(total)} /></label>
        <label className="space-y-1"><span className="text-sm font-semibold">طريقة الدفع</span>
          <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className="input">
            <option value="cash">نقدي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="wallet">محفظة</option>
          </select></label>
      </div>
      <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات (اختياري)" className="input" maxLength={500} />

      <dl className="space-y-1 rounded-xl bg-beige p-4 text-sm">
        <div className="flex justify-between"><dt>المجموع</dt><dd>{money(subtotal)}</dd></div>
        <div className="flex justify-between text-base font-extrabold text-forest"><dt>الإجمالي</dt><dd>{money(total)}</dd></div>
        {due > 0 && <div className="flex justify-between font-semibold text-amber-700"><dt>يُسجَّل مستحقًا للمورد</dt><dd>{money(due)}</dd></div>}
      </dl>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <button type="button" className="btn w-full py-3" disabled={pending} onClick={submit}>{pending ? 'جارٍ الحفظ…' : 'حفظ فاتورة الشراء وإضافة الكميات للمخزون'}</button>
    </div>
  );
}
