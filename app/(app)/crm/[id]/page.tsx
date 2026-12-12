import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import ActionForm, { Field } from '@/components/action-form';
import CycleForm from '../cycle-form';
import { addObservation, addRecommendation, setRecommendationStatus, addFollowUp, completeFollowUp } from '../actions';

const STATUS_AR: Record<string, string> = { draft: 'مسودة', approved: 'معتمدة', rejected: 'مرفوضة' };
const inline = 'inline-flex items-center gap-2';

export default async function CyclePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, permissions, profile } = await getSession();
  if (!permissions.has('crm.view')) redirect('/dashboard');

  const { data: c } = await supabase.from('crop_cycles').select('*, customers(name)').eq('id', id).maybeSingle();
  if (!c) notFound();
  const canManage = permissions.has('crm.manage');
  const canApprove = permissions.has('crm.approve_recommendation') && !!profile?.is_specialist;

  const [obs, recs, fups, customers, products] = await Promise.all([
    supabase.from('field_observations').select('id, observed_at, problems, pest_disease, notes').eq('cycle_id', id).order('observed_at', { ascending: false }),
    supabase.from('treatment_recommendations').select('id, recommendation, status, created_at, products(name_ar)').eq('cycle_id', id).order('created_at', { ascending: false }),
    supabase.from('follow_ups').select('id, due_date, note, done').eq('cycle_id', id).order('due_date'),
    supabase.from('customers').select('id, name').eq('is_active', true).order('name'),
    supabase.from('products').select('id, name_ar').eq('is_active', true).order('name_ar'),
  ]);

  return (
    <div className="space-y-6">
      <div><h1 className="text-xl font-extrabold">{c.crop}{c.variety ? ` – ${c.variety}` : ''}</h1><p className="text-sm text-olive">{c.customers?.name}</p></div>

      {canManage ? <CycleForm cycle={{ ...c, area_feddan: c.area_feddan === null ? null : Number(c.area_feddan) }} customers={customers.data ?? []} /> : (
        <div className="card text-sm">{[c.growth_stage, c.soil_type, c.irrigation_system, c.planting_date].filter(Boolean).join(' · ')}</div>)}

      <section className="space-y-2">
        <h2 className="font-bold">ملاحظات حقلية</h2>
        {canManage && (
          <ActionForm action={addObservation} submit="إضافة ملاحظة">
            <input type="hidden" name="cycle_id" value={c.id} />
            <Field label="التاريخ"><input name="observed_at" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className="input" /></Field>
            <Field label="المشاكل الزراعية"><input name="problems" className="input" /></Field>
            <Field label="آفة / مرض"><input name="pest_disease" className="input" /></Field>
            <Field label="ملاحظات"><input name="notes" className="input" /></Field>
          </ActionForm>)}
        <div className="card divide-y divide-beige-dark text-sm">
          {(obs.data ?? []).map((o) => (<div key={o.id} className="py-2"><b>{o.observed_at}</b>{o.pest_disease && <span className="ms-2 text-red-700">{o.pest_disease}</span>}
            <div>{[o.problems, o.notes].filter(Boolean).join(' — ')}</div></div>))}
          {(obs.data ?? []).length === 0 && <p className="text-forest-deep/50">لا توجد ملاحظات.</p>}
        </div>
        <p className="text-xs text-forest-deep/60">رفع صور الحقل سيُضاف لاحقًا (يحتاج إعداد Storage).</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">التوصيات الفنية</h2>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">التوصية (المنتج والجرعة والتوقيت) يكتبها شخص مختص ويعتمدها أخصائي زراعي مؤهل. النظام لا يقترح مبيدات أو جرعات أو خلطات تلقائيًا.</p>
        {canManage && (
          <ActionForm action={addRecommendation} submit="حفظ كمسودة">
            <input type="hidden" name="cycle_id" value={c.id} />
            <Field label="المنتج (اختياري)"><select name="product_id" className="input"><option value="">—</option>
              {(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name_ar}</option>)}</select></Field>
            <Field label="نص التوصية (المنتج، الجرعة، التوقيت، الطريقة) *" wide><textarea name="recommendation" required rows={3} className="input" /></Field>
          </ActionForm>)}
        <div className="space-y-2">
          {(recs.data ?? []).map((r) => (
            <div key={r.id} className="card text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`rounded px-2 py-0.5 text-xs ${r.status === 'approved' ? 'bg-green-100 text-green-800' : r.status === 'rejected' ? 'bg-red-100 text-red-800' : 'bg-gray-100'}`}>{STATUS_AR[r.status]}</span>
                {r.products && <span className="text-olive">{(r.products as unknown as { name_ar: string }).name_ar}</span>}
              </div>
              <p className="mt-2 whitespace-pre-wrap">{r.recommendation}</p>
              {canApprove && r.status === 'draft' && (
                <div className="mt-3 flex gap-2">
                  {(['approved', 'rejected'] as const).map((s) => (
                    <ActionForm key={s} action={setRecommendationStatus} submit={s === 'approved' ? 'اعتماد' : 'رفض'} className={inline}>
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="cycle_id" value={c.id} /><input type="hidden" name="status" value={s} />
                    </ActionForm>))}
                </div>)}
            </div>))}
          {(recs.data ?? []).length === 0 && <p className="card text-sm text-forest-deep/50">لا توجد توصيات.</p>}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">مواعيد المتابعة</h2>
        {canManage && (
          <ActionForm action={addFollowUp} submit="إضافة موعد">
            <input type="hidden" name="cycle_id" value={c.id} />
            <Field label="التاريخ *"><input name="due_date" type="date" required className="input" /></Field>
            <Field label="ملاحظة"><input name="note" className="input" /></Field>
          </ActionForm>)}
        <ul className="card divide-y divide-beige-dark text-sm">
          {(fups.data ?? []).map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2 py-2">
              <span className={f.done ? 'text-forest-deep/40 line-through' : ''}>{f.due_date}{f.note ? ` — ${f.note}` : ''}</span>
              {canManage && !f.done && (
                <ActionForm action={completeFollowUp} submit="تمت" className={inline}>
                  <input type="hidden" name="id" value={f.id} /><input type="hidden" name="cycle_id" value={c.id} />
                </ActionForm>)}
            </li>))}
          {(fups.data ?? []).length === 0 && <li className="py-2 text-forest-deep/50">لا توجد مواعيد.</li>}
        </ul>
      </section>
    </div>
  );
}
