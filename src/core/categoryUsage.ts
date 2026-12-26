import { sourcesOf } from './placeSource';
import type { CategoryId, Reminder } from './types';

/**
 * الفئات المطلوبة مرتبة بالأكثر استخدامًا عند المستخدم (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): أول فئة هي اللي تاخذ طلب Google الثاني
 * في المربع الزحمة. من تذاكيره في الجوال، الحالية واللي خلصت؛ والغرض اللي ينفع لفئتين («شامبو») نصف لكل فئة.
 */
export function rankCategories(needed: CategoryId[], reminders: Reminder[]): CategoryId[] {
  const score = new Map<CategoryId, number>();
  for (const r of reminders) {
    if (r.target?.kind !== 'category') continue;
    const shops = sourcesOf(r.target.categories);
    for (const c of shops) score.set(c, (score.get(c) ?? 0) + 1 / shops.length);
  }
  return [...needed].sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));
}
