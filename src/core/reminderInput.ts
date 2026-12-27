import type { City } from './cities';
import { onlyGoing, splitErrands } from './clauses';
import { categoriesOfToks, clothesUse, isItemWord, type ClothesUse } from './itemPlace';
import { cleanTitle, splitItems } from './items';
import { learnedTarget, type Learned } from './learned';
import { stems, tokenize } from './normalize';
import { STRONG_BUY, TASK_VERBS, WEAK_BUY } from './lexicon';
import { cityInText, nameAfterItem, NOT_STORES, parseReminder, splitCity, storeAfterFrom, storeMention, type ParsedReminder } from './parser';
import { hasPlaceSource } from './placeSource';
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
  /**
   * ممكن يكون اسم محل بدون «من» («بروست الصفا»)، أو معها وهو غرض كمان («طلبي من كرز»). نسأل المستخدم «اسم محل ولا غرض؟» قبل ما ندوّر عليه، لأن كل بحث يصرف طلب Google.
   * `target` محله من القاموس لو قال غرض
   */
  maybeStore?: string;
  /** المدينة المكتوبة مع المحل («بروست الصفا في الباحة»): ندوّر حولها بدل موقعه */
  city?: City;
}

function endOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/**
 * فئات الأغراض المذكورة في النص: «هدية» ← هدايا، «شامبو» ← صيدلية وبقالة.
 * بدون الفئات اللي ما لها محلات («عطر» ← المستخدم يختار). `use`: الملابس في الجملة تنغسل ولا تنشرى، وبدونها الاثنين.
 */
export function categoriesFor(text: string, use: ClothesUse | 'both' = 'both'): CategoryId[] {
  return categoriesOfToks(tokenize(text), use).filter(hasPlaceSource);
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
 * `named`: محل باسمه انشال من الجملة (`storeMention`). الموعد والأولوية مشتركة. المحلل ما يستنتج الفئة لما يكون فيه وقت (لأنه كان يعتبره تذكير بوقت)، فنستنتجها هنا.
 */
export function toReminderInputs(p: ParsedReminder, raw: string, learned: Learned = {}, named?: string): ReminderInput[] {
  const title = stripPriority(p.title);
  const use = clothesUse(tokenize(raw));
  let explicit = p.target && !p.inferred ? supported(p.target) : null;
  let fallback = supported(p.target);
  if (!fallback) {
    const categories = categoriesFor(title, use);
    if (categories.length) fallback = { kind: 'category', categories };
  }
  // «دونات من دنكن»: محل بالاسم ما نعرفه. القاموس يعطي فئة الغرض بس لو المستخدم قال «لا»
  if (!explicit) {
    const label = named ?? storeAfterFrom(stripPriority(raw));
    if (label) explicit = { kind: 'brand', brandId: `name:${label}`, label };
  }
  // «مطعم بروست الصفا الباحة»: المدينة مو من الاسم
  let city = cityInText(raw) ?? undefined;
  if (explicit?.kind === 'brand' && explicit.brandId.startsWith('name:')) {
    const s = splitCity(explicit.label);
    if (s.city) explicit = { kind: 'brand', brandId: `name:${s.name}`, label: s.name };
    city ??= s.city;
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
    ...(target?.kind === 'brand' && target === explicit ? { otherwise: byItem(itemTitle), ...(city ? { city } : {}) } : {}),
  });
  const byItem = (itemTitle: string): Target | null => {
    const categories = categoriesFor(itemTitle, use);
    return categories.length ? { kind: 'category', categories } : null;
  };
  // تفضيل المستخدم يغلب القاموس، والمحل الصريح في الجملة يغلبه
  const fromLearned = (itemTitle: string): ReminderInput | null => {
    // تفضيل محفوظ لنوع ما عاد له محلات (نظارات) ما ينفع
    const t = explicit ? null : supported(learnedTarget(learned, itemTitle));
    return t ? { ...one(itemTitle, t), learned: true } : null;
  };

  // «أمر على الصيدلية»: مشوار بدون غرض، وكان عنوانه «على»
  if (explicit && onlyGoing(title)) return [one('', explicit)];

  const items = splitItems(title);
  const guess = (input: ReminderInput): ReminderInput => {
    if (explicit || input.learned) return input;
    const s = splitCity(input.title.replace(/\s+في(\s.*)?$/, ''));
    const at = city ?? s.city;
    return maybeStoreName(s.name, raw, input.needsPlace && items.length < 2) ? { ...input, maybeStore: s.name, ...(at ? { city: at } : {}) } : input;
  };

  if (!items.length) {
    const whole = cleanTitle(title);
    return [guess(fromLearned(whole) ?? one(p.trigger === 'time' && whole === 'تذكير' ? '' : whole, explicit ?? fallback))];
  }
  return items.map((item) => {
    if (explicit) return one(item, explicit);
    const l = fromLearned(item);
    if (l) return l;
    const categories = categoriesFor(item, use);
    // غرض ما نعرفه مع أغراض نعرفها ياخذ محلها («خبز وهيل»)، والمهمة («قهوة وأغسل السيارة») واللي نعرفه وما له محلات («خبز وعطر») لا
    const toks = tokenize(item);
    const own = items.length > 1 && (TASK_VERBS.includes(toks[0]?.norm) || categoriesOfToks(toks, use).length > 0);
    const other = own ? null : fallback;
    return guess(one(item, categories.length ? { kind: 'category', categories } : other));
  });
}

/**
 * جملة المستخدم كاملة ← تذاكيرها. لو فيها أكثر من محل («اشتري خبز وأمر المغسلة») كل جزء ينقرأ لحاله (`clauses.ts`)، والموعد والأولوية
 * مشتركة لو الجزء ما قال موعده.
 */
export function readReminders(raw: string, learned: Learned = {}, now: Date = new Date()): ReminderInput[] {
  const parts = splitErrands(raw);
  const read = (text: string) => readOne(text, learned, now);
  if (parts.length < 2) return read(raw);
  const priority = priorityFromText(raw);
  const deadline = read(raw).find((i) => i.deadline !== undefined)?.deadline;
  return parts.flatMap(read).map((i) => ({ ...i, priority, deadline: i.deadline ?? deadline }));
}

/** جزء بمحل واحد. اسم المحل ينشال من الجملة أول، عشان الغرض يبقى لحاله: «وجباتي من دايت ون بالزلفي» ← «وجباتي» */
function readOne(text: string, learned: Learned, now: Date): ReminderInput[] {
  const p = parseReminder(text, now);
  const old = () => toReminderInputs(p, text, learned);
  const m = storeMention(stripPriority(text));
  const known = p.target && !p.inferred ? p.target : null;
  if (!m || (known?.kind === 'brand' && !known.brandId.startsWith('name:'))) return old();
  // «من صيدلية ليمون»: الصيدلية معروفة، و«ليمون» اسمها. «أمر على الصيدلية» مو اسم
  if (known && !m.sure && tokenize(m.label).length < 2) return old();
  if (known?.kind === 'brand' && !m.sure) return old();
  const { name, city: after } = splitCity(m.label);
  const city = cityInText(text) ?? after;
  const priority = priorityFromText(text);
  const left = (target: Target | null) => {
    // «غدا من بيت البخاري»: الأكل، مو بكرة
    const rest = m.rest.replace(/(^|\s)غدا(?=\s|$)/, '$1غداء');
    const list = toReminderInputs(parseReminder(rest, now), rest, learned, target?.kind === 'brand' ? target.label : undefined);
    return list.map((i): ReminderInput => ({ ...i, priority, maybeStore: undefined }));
  };
  if (m.sure) return left({ kind: 'brand', brandId: `name:${name}`, label: name }).map((i) => ({ ...i, ...(city ? { city } : {}) }));
  const maybe = { maybeStore: name, ...(city ? { city } : {}) };
  if (!tokenize(m.rest).some((t) => t.norm && !WEAK_BUY.includes(t.norm))) {
    const [first] = old();
    return [{ ...first, title: name, ...maybe }];
  }
  return left(null).map((i) => (known ? { ...i, target: known, needsPlace: false, ...maybe } : { ...i, ...maybe }));
}

/** أكل ينقال باسم محله: «بروست الصفا»، «حلويات الحمود». «حليب المراعي» و«زيت العافية» لا: هذي ماركة الغرض */
const NAMED_FOOD: CategoryId[] = ['restaurant', 'cafe', 'sweets', 'bakery'];

/**
 * الغرض ممكن يكون اسم محل انكتب بدون «من»:
 * - أكل نكرة بعده اسم معرّف: «بروست الصفا»، «ابي اشتري شاورما الضيعة».
 * - ما نعرفه أبد (`unknown`: لحاله وما له محل) وما قال إنه يشتريه: «هرفي»، «رايح الصفا». ولو قال يشتريه لازم الكلمة الثانية معرّفة
 *   («بطاقة سوا» غرض).
 * المهمة («أتصل على أبوي»، «ادفع الفاتورة») لا.
 */
export function maybeStoreName(name: string, raw: string, unknown: boolean): boolean {
  const toks = tokenize(name);
  if (!toks.length || toks.length > 4) return false;
  if (toks.some((t) => TASK_VERBS.includes(t.norm) || PREP_WORDS.has(t.norm) || stems(t.norm).some((s) => NOT_STORES.has(s)))) return false;
  if (isItemWord(toks[0].norm)) {
    return categoriesOfToks(toks.slice(0, 1), 'both').some((c) => NAMED_FOOD.includes(c)) && nameAfterItem(toks, 0);
  }
  if (!unknown || toks.some((t) => isItemWord(t.norm) || /^[0-9]/.test(t.norm))) return false;
  const buying = tokenize(raw).some((t) => STRONG_BUY.includes(t.norm) || WEAK_BUY.includes(t.norm));
  return name.replace(/\s/g, '').length >= 3 && (!buying || toks.slice(1).some((t) => t.norm.startsWith('ال')));
}

const PREP_WORDS = new Set(['على', 'علي', 'مع', 'عن', 'الى', 'الي', 'عند', 'حق', 'عشان', 'انا', 'حنا', 'لا', 'ما', 'مو']);
