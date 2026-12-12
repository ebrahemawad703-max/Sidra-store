import Link from 'next/link';
import { getSession } from '@/lib/session';
import { signOut } from '@/app/login/actions';

type NavItem = { href: string; label: string; perm: string; ready: boolean };

// `ready` flips to true as each module is built.
const NAV: NavItem[] = [
  { href: '/dashboard', label: 'لوحة التحكم', perm: 'products.view', ready: true },
  { href: '/pos', label: 'نقطة البيع', perm: 'pos.sell', ready: true },
  { href: '/returns', label: 'مرتجعات المبيعات', perm: 'pos.return', ready: true },
  { href: '/products', label: 'المنتجات', perm: 'products.view', ready: true },
  { href: '/inventory', label: 'المخزون', perm: 'inventory.view', ready: true },
  { href: '/purchases', label: 'المشتريات', perm: 'purchases.view', ready: true },
  { href: '/customers', label: 'العملاء', perm: 'customers.view', ready: true },
  { href: '/suppliers', label: 'الموردون', perm: 'suppliers.view', ready: true },
  { href: '/finance', label: 'الحسابات', perm: 'finance.view', ready: true },
  { href: '/crm', label: 'المتابعة الزراعية', perm: 'crm.view', ready: true },
  { href: '/reports', label: 'التقارير', perm: 'reports.view', ready: true },
  { href: '/admin/users', label: 'المستخدمون', perm: 'users.manage', ready: true },
  { href: '/admin/audit', label: 'سجل النشاط', perm: 'audit.view', ready: true },
];

const ROLE_AR = { owner: 'مالك', manager: 'مدير المتجر', sales: 'موظف مبيعات', accountant: 'محاسب' } as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { profile, permissions } = await getSession();

  if (!profile || !profile.is_active) {
    return (
      <main className="grid min-h-screen place-items-center p-4">
        <div className="card max-w-md space-y-3 text-center">
          <h1 className="text-xl font-bold">حسابك في انتظار التفعيل</h1>
          <p className="text-sm">اطلب من مالك المتجر تفعيل حسابك وتحديد صلاحياتك، ثم أعد تسجيل الدخول.</p>
          <form action={signOut}><button className="btn">تسجيل الخروج</button></form>
        </div>
      </main>
    );
  }

  const items = NAV.filter((n) => permissions.has(n.perm));

  return (
    <div className="min-h-screen md:flex">
      <aside className="bg-forest-deep text-beige md:w-64 md:shrink-0">
        <div className="px-5 py-4">
          <div className="text-xl font-extrabold">سيدرا</div>
          <div className="text-xs text-beige/70">للتنمية الزراعية</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:pb-6">
          {items.map((n) =>
            n.ready ? (
              <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-lg px-3 py-2 text-sm hover:bg-forest">
                {n.label}
              </Link>
            ) : (
              <span key={n.href} className="flex cursor-not-allowed items-center justify-between whitespace-nowrap rounded-lg px-3 py-2 text-sm text-beige/40">
                {n.label}
                <span className="mr-2 rounded bg-olive/50 px-1.5 text-[10px]">قريبًا</span>
              </span>
            ),
          )}
        </nav>
      </aside>

      <div className="flex-1">
        <header className="flex items-center justify-between border-b border-beige-dark bg-white px-5 py-3">
          <div>
            <div className="font-semibold">{profile.full_name}</div>
            <div className="text-xs text-olive">
              {ROLE_AR[profile.role]}{profile.is_specialist ? ' · أخصائي زراعي' : ''}
            </div>
          </div>
          <form action={signOut}><button className="rounded-lg px-3 py-1.5 text-sm text-forest ring-1 ring-forest/30 hover:bg-beige">خروج</button></form>
        </header>
        <main className="p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
