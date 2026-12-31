import type { City } from './cities';
import { onlyGoing, splitErrands } from './clauses';
import { categoriesOfToks, clothesUse, isItemWord, type ClothesUse } from './itemPlace';
import { namedProduct } from './itemSpelling';
import { guessPlace, looksLikeStore } from './itemGuess';
import { onePlace } from './oneItem';
import { cleanTitle, isPlainWord, splitItems, stripPolite } from './items';
import { itemKey, learnedLike, type Learned } from './learned';
import { stems, tokenize, type Tok } from './normalize';
import { ITEM_CATEGORIES, STRONG_BUY, TASK_VERBS, WASH_WORDS, WEAK_BUY } from './lexicon';
import { cityInText, nameAfterItem, NOT_STORES, parseReminder, splitCity, storeAfterFrom, storeMention, type ParsedReminder } from './parser';
import { hasPlaceSource } from './placeSource';
import { priorityFromText, stripPriority } from './priority';
import { parseTime } from './time';
import { cleanTyped, notErrand, withoutHello, withoutRefused } from './typed';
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
  /** غرض ما نعرفه ومحله ما نعرفه: نسأل «من وين؟» بأزرار، وجوابه ينحفظ (`itemGuess.ts`) */
  askPlace?: true;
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
    if (explicit) return null;
    const l = learned[itemKey(itemTitle)] ?? (categoriesFor(itemTitle, use).length ? null : learnedLike(learned, itemTitle));
    const t = supported(l?.target ?? null);
    if (!t) return null;
    // اسم محل قال «نعم» عليه قبل: نتأكد بضغطة، بدون «اسم محل؟»
    return l?.named && t.kind === 'brand' ? { ...one(itemTitle, t), otherwise: byItem(itemTitle) } : { ...one(itemTitle, t), learned: true };
  };

  // «أمر على الصيدلية»: مشوار بدون غرض، وكان عنوانه «على»
  if (explicit && onlyGoing(title)) return [one('', explicit)];

  // «سنس شوكليت»: كلمة ما نعرفها قبل «شوكليت» ممكن تكون اسم محل، ولو أخذنا الغرض بس ضاعت
  if (!explicit && title === raw.trim() && nameWithItem(title)) return [fromLearned(title) ?? { ...one(title, null), askPlace: true }];

  // «عداد ماء»، «منظم ملابس»: الغرض هو الكلمة اللي ما نعرفها، مو الماء. كان يضيع ويبقى «ماء»
  if (!explicit && headBefore(title)) {
    const g = onePlace(title, use);
    const cats = g?.sure ? g.cats : [];
    return [fromLearned(title) ?? (cats.length ? one(title, { kind: 'category', categories: cats }) : { ...one(title, null), askPlace: true })];
  }

  const items = splitItems(title);
  const guess = (input: ReminderInput): ReminderInput => {
    if (explicit || input.learned) return input;
    const s = splitCity(input.title.replace(/\s+في(\s.*)?$/, ''));
    const at = city ?? s.city;
    const store = { maybeStore: s.name, ...(at ? { city: at } : {}) };
    if (maybeStoreName(s.name, raw, input.needsPlace && items.length < 2)) {
      // «دايت ون بالزلفي»: الغرض ما له مدينة، فهذا اسم محل
      return input.needsPlace && !s.city && !looksLikeStore(s.name, raw) ? unknownItem(input) : { ...input, ...store };
    }
    return input.needsPlace ? unknownItem(input) : input;
  };

  if (!items.length) {
    const whole = cleanTitle(title);
    return [guess(fromLearned(whole) ?? one(p.trigger === 'time' && whole === 'تذكير' ? '' : whole, explicit ?? fallback))];
  }
  return items.map((item) => {
    if (explicit) return one(item, explicit);
    const l = fromLearned(item);
    if (l) return l;
    // «حوض مغسلة»: المحل من الغرض كله. ولو له أكثر من معنى نسأل، وما ناخذ محل كلمة ثانية في الجملة
    const whole = talksOfPeople(item) ? null : onePlace(item, use);
    if (whole && !(looksLikeStore(item, raw) && !whole.sure)) return guess(one(item, whole.sure ? { kind: 'category', categories: whole.cats } : null));
    const exact = categoriesFor(item, use);
    // «فصوليا»: كتابة قريبة من غرض نعرفه
    const near = exact.length || isErrand(item) || looksLikeStore(item, raw) ? null : guessPlace(item);
    const categories = near?.sure ? near.cats : exact;
    // غرض ما نعرفه مع أغراض نعرفها نسأل عنه: محل الخبز مو محله. والكلام عن الناس ياخذ محل الجملة، والمهمة («قهوة وأغسل السيارة») واللي نعرفه وما له محلات («خبز وعطر») لا
    const toks = tokenize(item);
    const own = items.length > 1 && (TASK_VERBS.includes(toks[0]?.norm) || categoriesOfToks(toks, use).length > 0);
    const other = own || (items.length > 1 && !isErrand(item)) ? null : fallback;
    return guess(one(item, categories.length ? { kind: 'category', categories } : other));
  });
}

/**
 * جملة المستخدم كاملة ← تذاكيرها. لو فيها أكثر من محل («اشتري خبز وأمر المغسلة») كل جزء ينقرأ لحاله (`clauses.ts`)، والموعد والأولوية
 * مشتركة لو الجزء ما قال موعده.
 */
export function readReminders(text: string, learned: Learned = {}, now: Date = new Date()): ReminderInput[] {
  const priority = priorityFromText(text);
  // «خبز مو ضروري»: الأولوية تنشال من الجملة كاملة أول، وكانت تترك «مو»
  const typed = stripPolite(withoutRefused(withoutHello(cleanTyped(text))));
  // سلام أو سؤال أو أرقام: ما ينحفظ من نفسه
  if (text.trim() && notErrand(typed)) return [{ title: typed.trim() || text.trim(), target: null, priority, needsPlace: true }];
  const raw = asList(typed);
  return understand(stripPriority(raw) || raw, learned, now).map((i) => ({ ...i, priority }));
}

function understand(raw: string, learned: Learned, now: Date): ReminderInput[] {
  const parts = splitErrands(raw);
  const read = (s: string) => readOne(s, learned, now);
  if (parts.length < 2) return unique(ownDeadlines(read(raw), raw, now));
  const pieces = parts.map((s) => ({ list: ownDeadlines(read(s), s, now), first: parseTime(tokenize(s), now)?.consumed[0] === 0 }));
  const due = pieces.map(({ list }) => list.find((i) => i.deadline !== undefined)?.deadline);
  // جزء بدون موعد ياخذ موعد اللي بعده («اشتري خبز وأمر المغسلة بكرة»)، إلا لو الموعد أول الجزء فهو له لحاله («خبز وبكرة لازم أروح للحلاق»)، وإلا اللي قبله
  const shared = (k: number) => due.find((d, j) => j > k && d !== undefined && !pieces[j].first) ?? due.slice(0, k).reverse().find((d) => d !== undefined);
  return unique(pieces.flatMap(({ list }, k) => list.map((i) => ({ ...i, deadline: i.deadline ?? due[k] ?? shared(k) }))));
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
/** كلمة ما نعرفها وبعدها غرض نكرة، والتقسيم يشيلها: هي الغرض واللي بعدها وصفها */
function headBefore(title: string): boolean {
  const norms = tokenize(title).map((t) => t.norm);
  const [first, next] = norms;
  if (norms.length < 2 || norms.length > 3 || /[،,.\n]/.test(title) || !/^[ء-ي]{3,}$/.test(first) || !isPlainWord(first) || WASH_WORDS.includes(first)) return false;
  return !/^(ال|و|لل|بال)/.test(next) && isItemWord(next) && !isErrand(title) && splitItems(title).every((x) => !x.startsWith(tokenize(title)[0].orig));
}
const ITEM_WORDS = new Set(ITEM_CATEGORIES.flatMap(([words]) => words));

/** «دجاج البيك»: مطعم معروف، مو ماركة دجاج */
const EATERIES = new Set(['البيك', 'كنتاكي', 'هرفي', 'كودو', 'ماكدونالدز', 'شاورمر', 'دومينوز']);

/** مواعيد وأفعال ما لها محل ينشرى منه: يفتح المحرر بدل «من وين؟» */
const NOT_BOUGHT = new Set(['اجتماع', 'موعد', 'مواعيد', 'اصلي', 'صلاه', 'انام', 'اصحي', 'اقوم', 'ارسل', 'ايميل', 'اذاكر', 'ادرس', 'اختبار', 'امتحان', 'عيال', 'العيال', 'الاولاد', 'مكالمه', 'فاتوره', 'فواتير', 'احول', 'ايجار', 'الايجار']);

/** مهمة أو كلام عن ناس، مو غرض ينشرى: «أتصل على أبوي» */
const isErrand = (title: string) =>
  tokenize(title).some((t) => TASK_VERBS.includes(t.norm) || NOT_BOUGHT.has(t.norm) || PREP_WORDS.has(t.norm) || stems(t.norm).some((s) => NOT_STORES.has(s)));

/** «ملابس عمل» غرض، ولو «عمل» لحالها مو محل. و«هدية لأمي» كلام عن ناس يبقى مثل ما كان */
const talksOfPeople = (title: string) => tokenize(title).some((t, i) => PREP_WORDS.has(t.norm) || (i === 0 && (TASK_VERBS.includes(t.norm) || NOT_STORES.has(t.norm))));

/** غرض بدون محل: نسأله «من وين؟»، إلا المهمة والكلام الطويل يفتح المحرر */
function unknownItem(input: ReminderInput): ReminderInput {
  return input.title && tokenize(input.title).length <= 5 && !isErrand(input.title) ? { ...input, askPlace: true } : input;
}

export function maybeStoreName(name: string, raw: string, unknown: boolean): boolean {
  const toks = tokenize(name);
  if (!toks.length || toks.length > 4) return false;
  if (toks.length === 2 && EATERIES.has(toks[1].norm)) return true;
  if (isErrand(name)) return false;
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
