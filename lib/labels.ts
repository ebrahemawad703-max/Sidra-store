export const CATEGORY_AR: Record<string, string> = {
  insecticide: 'مبيد حشري', fungicide: 'مبيد فطري', herbicide: 'مبيد حشائش',
  fertilizer: 'سماد', seed: 'بذور وتقاوي', growth_regulator: 'منظم نمو', other: 'أخرى',
};
export const MOVEMENT_AR: Record<string, string> = {
  purchase: 'شراء', sale: 'بيع', sale_return: 'مرتجع بيع', purchase_return: 'مرتجع شراء',
  adjustment_in: 'تسوية بالزيادة', adjustment_out: 'تسوية بالنقص', damage: 'تالف', expiry_writeoff: 'إعدام منتهي الصلاحية',
};
export const UNITS = ['لتر', 'كجم', 'زجاجة', 'عبوة', 'كيس', 'علبة', 'قطعة'];

export function pgMessage(e: { code?: string; message: string }): string {
  if (e.code === '23505') return 'القيمة مستخدمة بالفعل (الباركود أو الاسم مكرر).';
  if (e.code === '42501' || e.message.includes('permission denied') || e.message.includes('row-level security')) return 'ليست لديك صلاحية لهذه العملية.';
  return e.message;
}
