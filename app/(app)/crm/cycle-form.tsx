import ActionForm, { Field } from '@/components/action-form';
import { saveCycle } from './actions';

export type Cycle = { id?: string; customer_id?: string; crop?: string; variety?: string | null; planting_date?: string | null;
  area_feddan?: number | null; soil_type?: string | null; irrigation_system?: string | null; growth_stage?: string | null; status?: string };

export default function CycleForm({ cycle, customers }: { cycle?: Cycle; customers: { id: string; name: string }[] }) {
  const c = cycle ?? {};
  return (
    <ActionForm action={saveCycle} submit={c.id ? 'حفظ التعديل' : 'إنشاء الدورة'}>
      {c.id && <input type="hidden" name="id" value={c.id} />}
      <Field label="العميل *"><select name="customer_id" required defaultValue={c.customer_id ?? ''} className="input">
        <option value="">— اختر —</option>{customers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="المحصول *"><input name="crop" required defaultValue={c.crop ?? ''} className="input" /></Field>
      <Field label="الصنف"><input name="variety" defaultValue={c.variety ?? ''} className="input" /></Field>
      <Field label="تاريخ الزراعة"><input name="planting_date" type="date" defaultValue={c.planting_date ?? ''} className="input" /></Field>
      <Field label="المساحة (فدان)"><input name="area_feddan" type="number" step="any" min="0" dir="ltr" defaultValue={c.area_feddan ?? ''} className="input" /></Field>
      <Field label="نوع التربة"><input name="soil_type" defaultValue={c.soil_type ?? ''} className="input" placeholder="رملية / طينية / ..." /></Field>
      <Field label="نظام الري"><input name="irrigation_system" defaultValue={c.irrigation_system ?? ''} className="input" placeholder="تنقيط / رش / غمر" /></Field>
      <Field label="مرحلة النمو الحالية"><input name="growth_stage" defaultValue={c.growth_stage ?? ''} className="input" /></Field>
      {c.id && <Field label="الحالة"><select name="status" defaultValue={c.status ?? 'active'} className="input">
        <option value="active">نشطة</option><option value="harvested">تم الحصاد</option><option value="abandoned">متوقفة</option></select></Field>}
    </ActionForm>
  );
}
