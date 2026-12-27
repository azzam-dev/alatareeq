import { GOOGLE_TYPES } from './googlePlaces';
import type { CategoryId, Place, Target } from './types';

/**
 * وين ندوّر على كل فئة. أغلب الفئات لها نوع عند Google (`GOOGLE_TYPES`)، واللي ما له نوع ينربط بأقرب محل يبيعه صدق (طلب صاحب
 * المشروع ٢٦ ديسمبر ٢٠٢٦): كان ينحفظ وما ينبه أبد. واللي ما له محل واضح (نظارات، سجاد، ستائر، شنط، عطور) يبقى `null` وينخفي:
 * تنبيه عند محل غلط أسوأ من نوع مخفي، والمستخدم يقدر يكتب اسم المحل.
 *
 * الربط هنا في التطبيق بس: السيرفر ينسأل عن الفئة المربوط فيها («بقالة»)، فما يحتاج نشر ولا طلبات Google زيادة. التذكير يبقى محفوظ
 * بفئته الأصلية، فالمحفوظ من قبل يشتغل، ولو تغير مصدر الأماكن وصار له نوع يرجع لنوعه.
 *
 * محلات الخضار والأسماك عند Google نوعها «بقالة» أصلًا («العميم للخضار والفواكه»، «سوق الاسماك والدجاج» في `google_tiles`).
 */
const NEAREST: Partial<Record<CategoryId, { from: CategoryId; at?: string; only?: RegExp }>> = {
  produce: { from: 'grocery', at: 'البقالات ومحلات الخضار' },
  // بدون `at`: «أي عطارة (محلات العطارة)» تكرار
  spices: { from: 'grocery', only: /عطار[هة]|بهارات|spice/i },
  // التموينات الصغيرة ما تبيع سمك: السوبرماركت الكبير وسوق السمك بس، من الاسم
  fish: {
    from: 'grocery', at: 'السوبرماركت الكبير ومحلات السمك',
    only: /سمك|[اأ]سماك|بحري[هة]|هايبر|سوبر\s?ماركت|[اأ]سواق|بند[هة]|دانوب|تميمي|عثيم|كارفور|لولو|fish|seafood|hyper|super\s?market|panda|danube|tamimi|othaim|carrefour|lulu/i,
  },
  lighting: { from: 'hardware', at: 'محلات العدد والأدوات' },
  paint: { from: 'hardware', at: 'محلات العدد والأدوات' },
  kitchens: { from: 'hardware', at: 'محلات العدد والأدوات' },
  print: { from: 'bookstore', at: 'المكتبات والقرطاسية' },
  medicalSupplies: { from: 'pharmacy', at: 'الصيدليات' },
};

/** الفئة اللي نسأل عنها السيرفر بدل هذي، أو هي نفسها. `null` = ما لها محل، فتنخفي من الاختيار */
export function sourceOf(id: CategoryId): CategoryId | null {
  return GOOGLE_TYPES[id] ? id : NEAREST[id]?.from ?? null;
}

/** الفئة لها أماكن تنبه (غيرها تنخفي من الاختيار، والغرض يطلب من المستخدم يختار محله) */
export function hasPlaceSource(id: CategoryId): boolean {
  return sourceOf(id) !== null;
}

/** الفئات اللي نسأل عنها فعلًا، بدون تكرار */
export function sourcesOf(ids: CategoryId[]): CategoryId[] {
  return [...new Set(ids.map(sourceOf).filter((c): c is CategoryId => !!c))];
}

/** فئات ما تفرق محلاتها عن بعض تصير وحدة: «خضار» و«بقالة» نفس المحل، و«أسماك» لا (مو كل بقالة) */
export function sameShops(ids: CategoryId[]): CategoryId[] {
  return [...new Set(ids.filter(hasPlaceSource).map((c) => (NEAREST[c]?.only ? c : sourceOf(c)!)))];
}

/** المكان ينفع لهالفئة؟ بفئته نفسها، أو بالفئة المربوطة فيها */
export function sellsCategory(place: Pick<Place, 'name' | 'categories'>, id: CategoryId): boolean {
  if (place.categories.includes(id)) return true;
  const near = GOOGLE_TYPES[id] ? undefined : NEAREST[id];
  return !!near && place.categories.includes(near.from) && (!near.only || near.only.test(place.name));
}

/** «عند البقالات ومحلات الخضار»: وين ينبه فعلًا، للفئة المربوطة بغيرها بس، إذا اسمها ما يقوله */
export function alertsAt(id: CategoryId): string | undefined {
  return GOOGLE_TYPES[id] ? undefined : NEAREST[id]?.at;
}

/** كل فئاته ما لها محلات (تذكير نظارات محفوظ من قبل): ما ينبه أبد، فنطلب منه يختار محل */
export function isSilent(target: Target | null): boolean {
  return target?.kind === 'category' && !target.categories.some(hasPlaceSource);
}

/** وين ينبه تذكير كل فئاته مربوطة بغيرها («أي محل خضار» ← البقالات). بدونها ينبه عند نوعه */
export function alertNote(target: Target | null): string | undefined {
  if (target?.kind !== 'category' || target.categories.some((c) => GOOGLE_TYPES[c])) return undefined;
  const c = target.categories.find((x) => alertsAt(x));
  return c && alertsAt(c);
}
