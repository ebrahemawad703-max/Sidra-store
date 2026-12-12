const egp = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 3 });

export const money = (v: number | string | null | undefined) => egp.format(Number(v ?? 0));
export const qty = (v: number | string | null | undefined) => num.format(Number(v ?? 0));
export const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' }).format(new Date(iso));
