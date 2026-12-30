import type { City } from './cities';
import { onlyGoing, splitErrands } from './clauses';
import { categoriesOfToks, clothesUse, isItemWord, type ClothesUse } from './itemPlace';
import { namedProduct } from './itemSpelling';
import { cleanTitle, isPlainWord, splitItems, stripPolite } from './items';
import { learnedTarget, type Learned } from './learned';
import { stems, tokenize, type Tok } from './normalize';
import { ITEM_CATEGORIES, STRONG_BUY, TASK_VERBS, WEAK_BUY } from './lexicon';
import { cityInText, nameAfterItem, NOT_STORES, parseReminder, splitCity, storeAfterFrom, storeMention, type ParsedReminder } from './parser';
import { hasPlaceSource } from './placeSource';
import { priorityFromText, stripPriority } from './priority';
import { parseTime } from './time';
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

function startOfDay(ts: number): number {
  return new Date(ts).setHours(0, 0, 0, 0);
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
export function toReminderInputs(p: ParsedReminder, raw: string, learned: Learned = {}, named?: string, now: Date = new Date()): ReminderInput[] {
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
  // «قبل الخميس»: لين آخر الأربعاء. و«قبل اليوم» ما لها معنى، فاليوم نفسه
  if (deadline !== undefined && p.before) deadline = Math.max(startOfDay(deadline) - 1, endOfDay(now.getTime()));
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

  // «سنس شوكليت»: كلمة ما نعرفها قبل «شوكليت» اسم محل، ولو أخذنا الغرض بس ضاع الاسم
  if (!explicit && title === raw.trim() && nameWithItem(title)) return [fromLearned(title) ?? { ...one(title, null), maybeStore: title }];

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
export function readReminders(text: string, learned: Learned = {}, now: Date = new Date()): ReminderInput[] {
  const raw = asList(stripPolite(text));
  const parts = splitErrands(raw);
  const read = (s: string) => readOne(s, learned, now);
  if (parts.length < 2) return unique(ownDeadlines(read(raw), raw, now));
  const priority = priorityFromText(raw);
  const deadline = read(raw).find((i) => i.deadline !== undefined)?.deadline;
  return unique(parts.flatMap((s) => ownDeadlines(read(s), s, now)).map((i) => ({ ...i, priority, deadline: i.deadline ?? deadline })));
}

/** قائمة ملصوقة من مكان ثاني: سطور، «- خبز»، «١. خبز»، «خبز / حليب»، «خبز + حليب» ← فواصل. «5/1» و«1/2 كيلو» يبقون */
export function asList(text: string): string {
  let s = text.replace(/[\r\n]+/g, '، ').replace(/(^|\s)[•▪●*·]\s*/g, '$1، ').replace(/\s*(?:[/+&])\s*(?![\d٠-٩])/g, '، ');
  const numbered = /(^|[\s،])\(?[\d٠-٩]{1,2}\s?[-.)]\s*(?=[^\d٠-٩\s.])/g;
  if (/^[\s،]*\(?[\d٠-٩]{1,2}\s?[-.)]\s*[^\d٠-٩\s.]/.test(s) || (s.match(numbered)?.length ?? 0) > 1) s = s.replace(numbered, '$1، ');
  const dash = /(^|\s)[-–—]+\s*(?=\S)/g;
  const dashes = s.match(dash)?.length ?? 0;
  // شرطة وحدة بالنص («ماء - حجم كبير») وصف، إلا لو بعدها غرض نعرفه
  if (dashes > 1 || /^\s*[-–—]/.test(s)) s = s.replace(dash, '$1، ');
  else if (dashes) s = s.replace(/\s[-–—]+\s*(\S+)/, (_, w: string) => (isItemWord(tokenize(w)[0]?.norm ?? '') ? `، ${w}` : ` ${w}`));
  return s.replace(/(?:\s*،\s*)+/g, '، ').replace(/^[\s،]+|[\s،]+$/g, '');
}

/** «خبز وخبز»: تذكير واحد */
function unique(list: ReminderInput[]): ReminderInput[] {
  const seen = new Set<string>();
  return list.filter((i) => {
    const key = JSON.stringify([i.title, i.target, i.deadline]);
    return !seen.has(key) && !!seen.add(key);
  });
}

/** «خبز اليوم وحليب بكرة»: كل غرض بموعده. «خبز وحليب بكرة» و«خبز اليوم وبكرة» موعد واحد */
function ownDeadlines(list: ReminderInput[], raw: string, now: Date): ReminderInput[] {
  if (list.length < 2) return list;
  const chunks: Tok[][] = [[]];
  for (const t of tokenize(raw)) {
    const cur = chunks[chunks.length - 1];
    if (cur.length && (/^و..+/.test(t.norm) && !/^و(نص|ربع|ثلث)$/.test(t.norm) || /[،,؛;.]$/.test(cur[cur.length - 1].orig) || cur[cur.length - 1].norm === 'و')) chunks.push([t]);
    else cur.push(t);
  }
  const groups: { words: Set<string>; deadline: number }[] = [];
  let waiting: Tok[] = [];
  for (const c of chunks) {
    const time = parseTime(c, now);
    waiting = [...waiting, ...c];
    if (!time) continue;
    // وقت بدون غرض («وبكرة»): تكملة للي قبله
    if (c.every((t, i) => time.consumed.includes(i) || t.norm === 'و')) return list;
    const [first] = toReminderInputs(parseReminder(waiting.map((t) => t.orig).join(' '), now), '', {}, undefined, now);
    if (first?.deadline === undefined) return list;
    groups.push({ words: new Set(waiting.flatMap((t) => stems(t.norm))), deadline: first.deadline });
    waiting = [];
  }
  if (groups.length < 2 || new Set(groups.map((g) => g.deadline)).size < 2) return list;
  return list.map((i) => {
    const words = tokenize(i.title);
    const g = groups.find((x) => words.length && words.every((w) => x.words.has(w.norm) || stems(w.norm).some((s) => x.words.has(s))));
    return g ? { ...i, deadline: g.deadline } : i;
  });
}

/** جزء بمحل واحد. اسم المحل ينشال من الجملة أول، عشان الغرض يبقى لحاله: «وجباتي من دايت ون بالزلفي» ← «وجباتي» */
function readOne(text: string, learned: Learned, now: Date): ReminderInput[] {
  const p = parseReminder(text, now);
  const old = () => toReminderInputs(p, text, learned, undefined, now);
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
    const list = toReminderInputs(parseReminder(rest, now), rest, learned, target?.kind === 'brand' ? target.label : undefined, now);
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
/** اسم آخره غرض بكتابة مو كتابة القاموس، وقبله كلمات ما نعرفها: «جوديفا شوكلاته» */
function nameWithItem(title: string): boolean {
  const norms = tokenize(title).map((t) => t.norm);
  const last = norms.pop() ?? '';
  if (!norms.length || norms.length > 3 || /[،,.\n]/.test(title)) return false;
  return isItemWord(last) && !stems(last).some((s) => ITEM_WORDS.has(s)) && !namedProduct(norms) && norms.every((n) => isPlainWord(n) && !n.startsWith('لل'));
}
const ITEM_WORDS = new Set(ITEM_CATEGORIES.flatMap(([words]) => words));

/** «دجاج البيك»: مطعم معروف، مو ماركة دجاج */
const EATERIES = new Set(['البيك', 'كنتاكي', 'هرفي', 'كودو', 'ماكدونالدز', 'شاورمر', 'دومينوز']);

export function maybeStoreName(name: string, raw: string, unknown: boolean): boolean {
  const toks = tokenize(name);
  if (!toks.length || toks.length > 4) return false;
  if (toks.length === 2 && EATERIES.has(toks[1].norm)) return true;
  if (toks.some((t) => TASK_VERBS.includes(t.norm) || PREP_WORDS.has(t.norm) || stems(t.norm).some((s) => NOT_STORES.has(s)))) return false;
  // «شوكولاته تويكس»، «ليز»: منتج معروف باسمه
  if (namedProduct(toks.map((t) => t.norm))) return false;
  if (isItemWord(toks[0].norm)) {
    return categoriesOfToks(toks.slice(0, 1), 'both').some((c) => NAMED_FOOD.includes(c)) && nameAfterItem(toks, 0);
  }
  if (!unknown || toks.some((t) => isItemWord(t.norm) || /^[0-9]/.test(t.norm))) return false;
  const buying = tokenize(raw).some((t) => STRONG_BUY.includes(t.norm) || WEAK_BUY.includes(t.norm));
  return name.replace(/\s/g, '').length >= 3 && (!buying || toks.slice(1).some((t) => t.norm.startsWith('ال')));
}

const PREP_WORDS = new Set(['على', 'علي', 'مع', 'عن', 'الى', 'الي', 'عند', 'حق', 'عشان', 'انا', 'حنا', 'لا', 'ما', 'مو']);
