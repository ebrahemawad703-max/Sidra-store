import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import PosClient, { type PosProduct, type PosCustomer, type PosConfig } from './pos-client';

export default async function PosPage() {
  const { supabase, permissions } = await getSession();
  if (!permissions.has('pos.sell')) redirect('/dashboard');

  const [products, customers, balances, config] = await Promise.all([
    supabase.from('v_pos_products').select('*').order('name_ar'),
    supabase.from('customers').select('id, name, phone, village, credit_limit').eq('is_active', true).order('name'),
    supabase.from('v_customer_balances').select('id, balance'),
    supabase.rpc('pos_config'),
  ]);

  const balanceById = new Map<string, number>((balances.data ?? []).map((b: { id: string; balance: number }) => [b.id, Number(b.balance)]));
  const customerList: PosCustomer[] = (customers.data ?? []).map((c: { id: string; name: string; phone: string | null; village: string | null; credit_limit: number }) => ({
    ...c, credit_limit: Number(c.credit_limit), balance: balanceById.get(c.id) ?? 0,
  }));

  if (products.error) return <div className="card text-red-700">تعذّر تحميل المنتجات: {products.error.message}</div>;

  return (
    <PosClient
      products={(products.data ?? []) as PosProduct[]}
      customers={customerList}
      config={config.data as PosConfig}
      can={{
        discount: permissions.has('pos.discount'),
        credit: permissions.has('pos.credit_sale'),
        changeRates: permissions.has('pos.change_rates'),
        negative: permissions.has('inventory.allow_negative'),
      }}
    />
  );
}
