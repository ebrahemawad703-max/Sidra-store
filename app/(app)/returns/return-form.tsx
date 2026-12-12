'use client';

import { useState, useTransition } from 'react';
import { returnSale } from './actions';
import { money, qty as fmtQty } from '@/lib/format';

export type ReturnLine = { allocationId: string; name: string; unit: string; maxQty: number; unitRefund: number };

export default function ReturnForm({ saleId, hasCustomer, lines }: { saleId: string; hasCustomer: boolean; lines: ReturnLine[] }) {
  const [pending, start] = useTransition();
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [toBalance, setToBalance] = useState(false);
  const [method, setMethod] = useState<'cash' | 'card' | 'bank_transfer' | 'wallet'>('cash');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);

  const chosen = lines.map((l) => ({ l, q: Number(qtys[l.allocationId]) || 0 })).filter((x) => x.q > 0);
  const estimate = Math.round(chosen.reduce((s, x) => s + x.q * x.l.unitRefund, 0) * 100) / 100;
  const tooMuch = chosen.some((x) => x.q > x.l.maxQty);

  const submit = () => {
    setError(null);
    start(async () => {
      const res = await returnSale({ saleId, lines: chosen.map((x) => ({ allocationId: x.l.allocationId, qty: x.q })), reason, toBalance: toBalance && hasCustomer, method });
      if (res.error) setError(res.error); else { setDone(res.refund ?? 0); setQtys({}); setReason(''); }
    });
  };

  if (done !== null) return (
    <div className="card space-y-2 text-center"><p className="text-lg font-bold text-green-700">تم تسجيل المرتجع وإعادة الكميات للمخزون.</p>
      <p>قيمة المرتجع: <b>{money(done)}</b></p><a href="/returns" className="btn">مرتجع آخر</a></div>);

  return (
    <div className="card space-y-4">
      <table className="w-full text-sm">
        <thead className="text-olive"><tr><th className="text-start">الصنف</th><th>المتاح إرجاعه</th><th>كمية المرتجع</th><th>قيمة تقريبية</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.allocationId} className="border-t border-beige-dark">
              <td className="py-2">{l.name}</td>
              <td className="text-center">{l.maxQty > 0 ? `${fmtQty(l.maxQty)} ${l.unit}` : <span className="text-forest-deep/40">تم إرجاعه</span>}</td>
              <td className="text-center"><input type="number" step="any" min="0" max={l.maxQty} disabled={l.maxQty <= 0} dir="ltr" aria-label={`كمية مرتجع ${l.name}`}
                value={qtys[l.allocationId] ?? ''} onChange={(e) => setQtys((s) => ({ ...s, [l.allocationId]: e.target.value }))} className="input w-24 px-2 py-1" /></td>
              <td className="text-center">{money((Number(qtys[l.allocationId]) || 0) * l.unitRefund)}</td>
            </tr>))}
        </tbody>
      </table>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">سبب المرتجع *</span><input value={reason} onChange={(e) => setReason(e.target.value)} className="input" maxLength={300} /></label>
        <label className="space-y-1"><span className="text-sm font-semibold">رد القيمة</span>
          <select value={toBalance && hasCustomer ? 'balance' : 'cash'} onChange={(e) => setToBalance(e.target.value === 'balance')} className="input">
            <option value="cash">نقدًا / بوسيلة الدفع</option>{hasCustomer && <option value="balance">خصم من رصيد العميل</option>}</select></label>
        {!(toBalance && hasCustomer) && <label className="space-y-1"><span className="text-sm font-semibold">طريقة الرد</span>
          <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className="input">
            <option value="cash">نقدي</option><option value="bank_transfer">تحويل بنكي</option><option value="card">بطاقة</option><option value="wallet">محفظة</option></select></label>}
      </div>

      <p className="rounded-xl bg-beige p-3 text-sm">القيمة التقديرية للمرتجع: <b>{money(estimate)}</b> (يحسبها النظام نهائيًا بعد الحفظ، شاملة الخصم والخدمة والضريبة بالتناسب). الكميات ترجع لنفس الدفعة التي خرجت منها.</p>
      {tooMuch && <p className="text-sm text-red-700">إحدى الكميات أكبر من المتاح إرجاعه.</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <button type="button" className="btn w-full py-3" disabled={pending || chosen.length === 0 || tooMuch || !reason.trim()} onClick={submit}>{pending ? 'جارٍ الحفظ…' : 'تأكيد المرتجع'}</button>
    </div>
  );
}
