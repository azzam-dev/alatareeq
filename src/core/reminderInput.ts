import { cleanTitle, splitItems } from './items';
import { learnedTarget, type Learned } from './learned';
import { ITEM_CATEGORIES } from './lexicon';
import { stems, tokenize } from './normalize';
import { storeAfterFrom, type ParsedReminder } from './parser';
import { hasPlaceSource } from './placeTiles';
import { priorityFromText, stripPriority } from './priority';
import type { CategoryId, Priority, Target } from './types';

/** تذكير تطبيق الجوال: غرض واحد أو مشوار له محل، والوقت آخر موعد له مو تنبيه مستقل */
export interface ReminderInput {
  title: string;
  target: Target | null;
  /** آخر موعد: الساعة لو انقالت («الساعة ٥»)، وإلا نهاية اليوم («الثلاثاء») */
  deadline?: number;
  priority: Priority;
  /** ما له محل («أتصل على أبوي»): ما ينحفظ لين يختار المستخدم وين */
  needsPlace: boolean;
  /** المحل من تفضيل المستخدم (`learned.ts`)، مو من القاموس */
  learned?: true;
  /** براند مكتوب في الجملة: لازم المستخدم يأكده («تقصد: دانكن؟») قبل ما ينحفظ، ولو قال «لا» هذا المحل من القاموس (أو ما فيه) */
  otherwise?: Target | null;
}

function endOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/**
 * فئات الأغراض المذكورة في النص: «هدية» ← هدايا، «شامبو» ← صيدلية وبقالة.
 * بدون الفئات اللي ما لها أماكن من TomTom («عطر» ← ما فيه محل، فالمستخدم يختار).
 */
export function categoriesFor(text: string): CategoryId[] {
  const cats: CategoryId[] = [];
  for (const t of tokenize(text)) {
    for (const [words, cs] of ITEM_CATEGORIES) {
      if (stems(t.norm).some((s) => words.includes(s))) for (const c of cs) if (!cats.includes(c)) cats.push(c);
    }
  }
  return cats.filter(hasPlaceSource);
}

/** المحل بدون الفئات اللي ما لها أماكن («إذا مريت على محل عطور» ← ما له محل) */
function supported(target: Target | null): Target | null {
  if (target?.kind !== 'category') return target;
  const categories = target.categories.filter(hasPlaceSource);
  return categories.length ? { kind: 'category', categories } : null;
}

/**
 * من جملة المستخدم لتذاكير، كل غرض تذكير مستقل: «ابي اشتري خبز وبنادول ضروري» ← خبز · بقالة، بنادول · صيدلية، والاثنين عالية.
 * المحل الصريح («إذا مريت على صيدلية»، «من جرير») لكل الأغراض، وإلا كل غرض بفئته، ولو ما له فئة ياخذ فئات الجملة.
 * الموعد والأولوية مشتركة. المحلل ما يستنتج الفئة لما يكون فيه وقت (لأنه كان يعتبره تذكير بوقت)، فنستنتجها هنا.
 */
export function toReminderInputs(p: ParsedReminder, raw: string, learned: Learned = {}): ReminderInput[] {
  const title = stripPriority(p.title);
  let explicit = p.target && !p.inferred ? supported(p.target) : null;
  let fallback = supported(p.target);
  if (!fallback) {
    const categories = categoriesFor(title);
    if (categories.length) fallback = { kind: 'category', categories };
  }
  // «دونات من دنكن»: محل بالاسم ما نعرفه. القاموس يعطي فئة الغرض بس لو المستخدم قال «لا»
  if (!explicit) {
    const label = storeAfterFrom(stripPriority(raw));
    if (label) explicit = { kind: 'brand', brandId: `name:${label}`, label };
  }
  let deadline: number | undefined;
  if (p.deadline !== undefined) deadline = p.deadline;
  else {
    const when = p.at ?? p.notBefore;
    if (when !== undefined) deadline = p.hasClock ? when : endOfDay(when);
  }
  const priority = priorityFromText(raw);
  const one = (itemTitle: string, target: Target | null): ReminderInput => ({
    title: itemTitle, target, deadline, priority, needsPlace: !target,
    ...(target?.kind === 'brand' && target === explicit ? { otherwise: byItem(itemTitle) } : {}),
  });
  const byItem = (itemTitle: string): Target | null => {
    const categories = categoriesFor(itemTitle);
    return categories.length ? { kind: 'category', categories } : null;
  };
  // تفضيل المستخدم يغلب القاموس، والمحل الصريح في الجملة يغلبه
  const fromLearned = (itemTitle: string): ReminderInput | null => {
    const t = explicit ? null : learnedTarget(learned, itemTitle);
    return t ? { ...one(itemTitle, t), learned: true } : null;
  };

  const items = splitItems(title);
  if (!items.length) {
    const whole = cleanTitle(title);
    return [fromLearned(whole) ?? one(whole, fallback)];
  }
  return items.map((item) => {
    if (explicit) return one(item, explicit);
    const l = fromLearned(item);
    if (l) return l;
    const categories = categoriesFor(item);
    return one(item, categories.length ? { kind: 'category', categories } : fallback);
  });
}
