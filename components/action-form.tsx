'use client';

import { useActionState } from 'react';

export type FormState = { error?: string; ok?: string } | undefined;

// Generic form wrapper: runs a server action, shows its error / success message.
export default function ActionForm({ action, children, submit, className }: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: React.ReactNode; submit: string; className?: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className={className ?? 'card grid gap-3 sm:grid-cols-2'}>
      {children}
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700 sm:col-span-2">{state.error}</p>}
      {state?.ok && <p className="rounded-lg bg-green-50 p-2 text-sm text-green-700 sm:col-span-2">{state.ok}</p>}
      <div className="sm:col-span-2"><button className="btn" disabled={pending}>{pending ? 'جارٍ الحفظ…' : submit}</button></div>
    </form>
  );
}

export function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <label className={`space-y-1 ${wide ? 'sm:col-span-2' : ''}`}><span className="text-sm font-semibold">{label}</span>{children}</label>;
}
