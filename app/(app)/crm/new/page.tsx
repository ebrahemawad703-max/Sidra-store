import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import CycleForm from '../cycle-form';

export default async function NewCyclePage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { customer } = await searchParams;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('crm.manage')) redirect('/crm');
  const { data } = await supabase.from('customers').select('id, name').eq('is_active', true).order('name');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">دورة زراعية جديدة</h1>
      <CycleForm cycle={{ customer_id: customer }} customers={data ?? []} />
    </div>
  );
}
