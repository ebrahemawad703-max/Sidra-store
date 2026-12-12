'use client';

import { useActionState } from 'react';
import { signIn } from './actions';

export default function LoginPage() {
  const [state, action, pending] = useActionState(signIn, undefined);

  return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-br from-forest-deep via-forest to-olive p-4">
      <form action={action} className="card w-full max-w-sm space-y-4">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-forest">سيدرا</h1>
          <p className="text-sm text-olive">للتنمية الزراعية</p>
        </div>
        <label className="block space-y-1">
          <span className="text-sm font-semibold">البريد الإلكتروني</span>
          <input name="email" type="email" dir="ltr" autoComplete="username" required className="input" />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-semibold">كلمة المرور</span>
          <input name="password" type="password" dir="ltr" autoComplete="current-password" required className="input" />
        </label>
        {state?.error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{state.error}</p>}
        <button className="btn w-full" disabled={pending}>{pending ? 'جارٍ الدخول…' : 'دخول'}</button>
      </form>
    </main>
  );
}
