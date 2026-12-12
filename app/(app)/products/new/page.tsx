import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import ProductForm from '../product-form';

export default async function NewProductPage() {
  const { permissions } = await getSession();
  if (!permissions.has('products.manage')) redirect('/products');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">منتج جديد</h1>
      <ProductForm canCost={permissions.has('inventory.view')} />
    </div>
  );
}
