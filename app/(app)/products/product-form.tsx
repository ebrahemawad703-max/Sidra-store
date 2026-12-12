'use client';

import { useActionState } from 'react';
import { saveProduct } from './actions';
import { CATEGORY_AR, UNITS } from '@/lib/labels';

export type ProductRow = {
  id?: string; name_ar?: string; name_en?: string | null; commercial_name?: string | null; active_ingredient?: string | null;
  manufacturer?: string | null; category?: string; concentration?: string | null; formulation?: string | null; unit?: string;
  selling_price?: number; wholesale_price?: number; reference_cost?: number | null; barcode?: string | null; min_stock?: number;
  usage_instructions?: string | null; safety_precautions?: string | null; registration_no?: string | null;
  registration_info?: string | null; is_active?: boolean;
};

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <label className={`space-y-1 ${wide ? 'sm:col-span-2' : ''}`}><span className="text-sm font-semibold">{label}</span>{children}</label>;
}

export default function ProductForm({ product, canCost }: { product?: ProductRow; canCost: boolean }) {
  const [state, action, pending] = useActionState(saveProduct, undefined);
  const p = product ?? {};
  const isEdit = !!p.id;

  return (
    <form action={action} className="card grid gap-4 sm:grid-cols-2">
      {isEdit && <input type="hidden" name="id" value={p.id} />}
      <Field label="اسم المنتج (عربي) *"><input name="name_ar" required defaultValue={p.name_ar ?? ''} className="input" /></Field>
      <Field label="الاسم بالإنجليزية"><input name="name_en" dir="ltr" defaultValue={p.name_en ?? ''} className="input" /></Field>
      <Field label="الاسم التجاري"><input name="commercial_name" defaultValue={p.commercial_name ?? ''} className="input" /></Field>
      <Field label="المادة الفعالة"><input name="active_ingredient" dir="ltr" defaultValue={p.active_ingredient ?? ''} className="input" /></Field>
      <Field label="الشركة المصنّعة"><input name="manufacturer" defaultValue={p.manufacturer ?? ''} className="input" /></Field>
      <Field label="التصنيف *">
        <select name="category" required defaultValue={p.category ?? 'insecticide'} className="input">
          {Object.entries(CATEGORY_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="التركيز"><input name="concentration" dir="ltr" defaultValue={p.concentration ?? ''} className="input" placeholder="مثال: 20%" /></Field>
      <Field label="الشكل التجهيزي (Formulation)"><input name="formulation" dir="ltr" defaultValue={p.formulation ?? ''} className="input" placeholder="SL / WP / EC" /></Field>
      <Field label="الوحدة *">
        <input name="unit" required list="units" defaultValue={p.unit ?? ''} className="input" />
        <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
      </Field>
      <Field label="الباركود"><input name="barcode" dir="ltr" defaultValue={p.barcode ?? ''} className="input" /></Field>
      <Field label="سعر البيع (قطاعي)"><input name="selling_price" type="number" step="any" min="0" dir="ltr" defaultValue={p.selling_price ?? 0} className="input" /></Field>
      <Field label="سعر الجملة"><input name="wholesale_price" type="number" step="any" min="0" dir="ltr" defaultValue={p.wholesale_price ?? 0} className="input" /></Field>
      {canCost && <Field label="سعر التكلفة المرجعي (يظهر لأصحاب صلاحية المخزون فقط)"><input name="reference_cost" type="number" step="any" min="0" dir="ltr" defaultValue={p.reference_cost ?? 0} className="input" /></Field>}
      <Field label="الحد الأدنى للمخزون"><input name="min_stock" type="number" step="any" min="0" dir="ltr" defaultValue={p.min_stock ?? 0} className="input" /></Field>
      <Field label="رقم التسجيل"><input name="registration_no" dir="ltr" defaultValue={p.registration_no ?? ''} className="input" /></Field>
      <Field label="بيانات التسجيل"><input name="registration_info" defaultValue={p.registration_info ?? ''} className="input" /></Field>
      <Field label="تعليمات الاستخدام" wide><textarea name="usage_instructions" rows={3} defaultValue={p.usage_instructions ?? ''} className="input" /></Field>
      <Field label="احتياطات السلامة" wide><textarea name="safety_precautions" rows={3} defaultValue={p.safety_precautions ?? ''} className="input" /></Field>
      {isEdit && (
        <label className="flex items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="is_active" defaultChecked={p.is_active ?? true} /> منتج فعّال (يظهر في نقطة البيع)
        </label>
      )}
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700 sm:col-span-2">{state.error}</p>}
      <div className="sm:col-span-2"><button className="btn" disabled={pending}>{pending ? 'جارٍ الحفظ…' : 'حفظ المنتج'}</button></div>
    </form>
  );
}
