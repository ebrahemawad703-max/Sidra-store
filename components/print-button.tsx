'use client';

export default function PrintButton({ label = 'طباعة' }: { label?: string }) {
  return <button type="button" className="btn no-print" onClick={() => window.print()}>{label}</button>;
}
