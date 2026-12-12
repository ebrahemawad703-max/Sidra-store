import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import ProductForm, { type ProductRow } from '../product-form';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, permissions } = await getSession();
  if (!permissions.has('products.manage')) redirect('/products');

  const { data: p } = await supabase.from('products').select('*, manufacturers(name)').eq('id', id).maybeSingle();
  if (!p) notFound();

  const canCost = permissions.has('inventory.view');
  let cost: number | null = null;
  if (canCost) {
    const { data } = await supabase.from('product_costs').select('reference_cost').eq('product_id', id).maybeSingle();
    cost = data ? Number(data.reference_cost) : 0;
  }

  const row: ProductRow = { ...p, manufacturer: p.manufacturers?.name ?? null, reference_cost: cost,
    selling_price: Number(p.selling_price), wholesale_price: Number(p.wholesale_price), min_stock: Number(p.min_stock) };
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">تعديل: {p.name_ar}</h1>
      <ProductForm product={row} canCost={canCost} />
    </div>
  );
}
