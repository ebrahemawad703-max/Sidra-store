'use client';

import { useActionState } from 'react';
import { adjustStock } from './actions';

export default function AdjustForm({ batchId }: { batchId: string }) {
  const [state, action, pending] = useActionState(adjustStock, undefined);
  return (
    <details>
      <summary className="cursor-pointer text-xs text-olive underline">تسوية</summary>
      <form action={action} className="mt-2 flex flex-wrap items-center gap-2">
        <input type="hidden" name="batch_id" value={batchId} />
        <select name="type" className="input w-44 px-2 py-1 text-xs" defaultValue="damage">
          <option value="damage">تالف</option>
          <option value="expiry_writeoff">إعدام منتهي الصلاحية</option>
          <option value="adjustment_out">تسوية بالنقص (جرد)</option>
          <option value="adjustment_in">تسوية بالزيادة (جرد)</option>
        </select>
        <input name="qty" type="number" step="any" min="0.001" required dir="ltr" placeholder="الكمية" className="input w-24 px-2 py-1 text-xs" />
        <input name="reason" required placeholder="السبب (مطلوب)" className="input w-48 px-2 py-1 text-xs" />
        <button className="btn px-3 py-1 text-xs" disabled={pending}>{pending ? '…' : 'تنفيذ'}</button>
        {state?.error && <span role="alert" className="w-full text-xs text-red-700">{state.error}</span>}
        {state?.ok && <span className="w-full text-xs text-green-700">تمت التسوية.</span>}
      </form>
    </details>
  );
}
