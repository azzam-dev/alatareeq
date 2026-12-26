import { editDistance, nameWords } from './brandName';
import { distanceM, type LatLon } from './geo';
import { BRANDS, CATEGORIES, type BrandDef } from './lexicon';
import { INVISIBLE, normalize } from './normalize';
import type { CategoryId } from './types';

/**
 * البراند من نتائج بحث Google بالاسم: وش الاسم اللي نسأل عنه («تقصد: دانكن دونتس؟»)، وأي الفروع له فعلًا. البحث يرجّع
 * أحيانًا محلات ثانية («جرير» في الزلفي ← «مكتبة التيسير»)، فما ينبه إلا اللي اسمه يبدأ بالبراند.
 * مبني على نتائج فعلية (٢٤ ديسمبر ٢٠٢٦، `brandMatch.fixtures.ts`).
 */

/** الاسم وأجزاؤه: «Dunkin' - دانكن» و«مكتبة جرير | JARIR BOOKSTORE» و«AL SAFA BROASTED بروست الصفا» اسمين */
function segments(name: string): string[] {
  const clean = name.replace(INVISIBLE, '').trim();
  return [...new Set([clean, ...partsOf(clean)].map(tidy).filter(Boolean))];
}

/** أجزاء الاسم: بالفواصل، ولما يتغير الخط من عربي لإنجليزي. بدون lookbehind: Safari القديم يوقف التطبيق كله عليه */
function partsOf(name: string): string[] {
  const arabic = (w: string) => (/\p{Script=Arabic}/u.test(w) ? true : /\p{Script=Latin}/u.test(w) ? false : null);
  return name.replace(INVISIBLE, '').trim().split(/\s*[|–—•·~/()،,]\s*|\s+-\s+/).flatMap((s) => {
    const out: string[] = [];
    let script: boolean | null = null;
    for (const w of s.split(/\s+/).filter(Boolean)) {
      const now = arabic(w);
      if (!out.length || (now !== null && script !== null && now !== script)) out.push(w);
      else out[out.length - 1] += ` ${w}`;
      script = now ?? script;
    }
    return out;
  });
}

/** بدون نقطة أو فاصلة في الأطراف («مكتبة جرير.») */
function tidy(s: string): string {
  return s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}'’]+$/gu, '');
}

interface Word {
  orig: string;
  key: string;
}

/** كلمات الاسم للمقارنة، بدون كلمة النوع («مكتبة») و«ال» */
function wordsOf(text: string): Word[] {
  return nameWords(text).map((w) => ({ orig: w.orig, key: w.key.replace(/[^\p{L}\p{N}]/gu, '') })).filter((w) => w.key);
}

/** «دانكن» = «دنكن»: حروف المد تختلف بالكتابة. «لوزين» ≠ «لوسين» لأن الحرف الساكن مختلف */
function skeleton(key: string): string {
  return key[0] + key.slice(1).replace(/[اويء]/g, '');
}

function sameWord(x: string, y: string): boolean {
  // «الصفاء» = «الصفا»
  const [a, b] = [x, y].map((w) => w.replace(/^(..+)ء$/, '$1'));
  if (a === b) return true;
  const s = skeleton(a);
  // القصير («كودو»، «بيك») لازم يطابق بالضبط، وإلا يصير أي شي
  return s.length >= 3 && s === skeleton(b);
}

interface Hit {
  /** الجزء اللي طابق مثل ما هو مكتوب («دانكن دونتس») */
  label: string;
  /** لين آخر كلمة طابقت، بدون الباقي («كافيه دوز» من «كافيه دوز حي الملقا») */
  short: string;
  core: string;
}

function hitOf(name: string, keys: string[]): Hit | null {
  const parts = keys.map((k) => k.split(' ').filter(Boolean)).filter((k) => k.length);
  for (const label of segments(name)) {
    const w = wordsOf(label);
    for (const p of parts) {
      if (w.length < p.length || !p.every((k, i) => sameWord(k, w[i].key))) continue;
      const last = w[p.length - 1].orig;
      return { label, short: label.slice(0, label.indexOf(last) + last.length), core: w.slice(0, p.length).map((x) => x.key).join(' ') };
    }
  }
  return null;
}

/** مفتاح الاسم اللي كتبه المستخدم */
export function brandCore(text: string): string {
  return wordsOf(text).map((w) => w.key).join(' ');
}

export interface BrandGuess {
  /** اللي نسأل عنه ونحفظه: «دانكن دونتس» */
  label: string;
  /** الكتابات اللي نعتبرها نفس البراند، منها الإنجليزي: «دانكن»، «dunkin» */
  keys: string[];
}

function mostCommon(list: string[]): { value: string; n: number } | null {
  const m = new Map<string, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  let best: { value: string; n: number } | null = null;
  for (const [value, n] of m) if (!best || n > best.n) best = { value, n };
  return best;
}

/** الفروع اللي اسمها يبدأ باللي كتبه، واسمها المتكرر */
function namedGuess(core: string, names: string[]): BrandGuess | null {
  const hits = names.map((n) => hitOf(n, [core])).filter((h): h is Hit => !!h);
  if (!hits.length) return null;
  const top = mostCommon(hits.map((h) => h.label))!;
  // ما تكرر (كل فرع باسم حيّه، أو «دانكن افضل فرع فالقهوه»): ناخذ اسم البراند بس
  const label = top.n > 1 ? top.value : mostCommon(hits.map((h) => h.short))!.value;
  return { label, keys: keysOf(hits, names) };
}

/** ما طابق شي (كتب «ماك» وGoogle رجّع «ماكدونالدز»): الاسم اللي متكرر في النتائج مرتين أو أكثر */
function repeatedGuess(names: string[]): BrandGuess | null {
  const top = mostCommon(names.map((n) => segments(n).find((s) => /\p{Script=Arabic}/u.test(s) && s !== tidy(n)) ?? tidy(n.replace(INVISIBLE, ''))));
  if (!top || top.n < 2) return null;
  return { label: top.value, keys: keysOf(names.map((n) => hitOf(n, [brandCore(top.value)])).filter((h): h is Hit => !!h), names) };
}

function keysOf(hits: Hit[], names: string[]): string[] {
  const keys = new Set(hits.map((h) => h.core));
  // الاسم الإنجليزي: يتكرر مرتين أو أكثر، ونصف النتائج أو أكثر للبراند (وإلا ممكن يكون براند ثاني)
  if (hits.length * 2 >= names.length) {
    const size = Math.min(...[...keys].map((k) => k.split(' ').length));
    const latin = names.flatMap((n) => [...new Set(segments(n)
      .map((s) => wordsOf(s).slice(0, size).map((w) => w.key))
      .filter((w) => w.length === size && w.every((k) => /^[a-z0-9]+$/.test(k)))
      .map((w) => w.join(' ')))]);
    for (const k of new Set(latin)) if (latin.filter((x) => x === k).length >= 2) keys.add(k);
  }
  return [...keys];
}

/** وش يقصد: أكثر اسم متكرر بين الفروع اللي تطابق كلامه، وإلا الاسم المتكرر. المستخدم يأكد دايم، فالتخمين الغلط ما ينحفظ */
export function guessBrand(query: string, names: string[]): BrandGuess | null {
  const core = brandCore(query);
  return core ? namedGuess(core, names) ?? repeatedGuess(names) : null;
}

// ——— أي محل باسمه («بروست الصفا»): الاختيارات اللي نعرضها ———

export interface NamedPlace extends LatLon {
  name: string;
  branch?: string;
}

export interface StoreOption<P extends NamedPlace = NamedPlace> extends BrandGuess {
  /** فروعه في النتائج، الأقرب أول */
  places: P[];
  /** اسمه يبدأ باللي كتبه. غيره نفس الكلمات بترتيب أو كتابة ثانية، أو الاسم المتكرر */
  exact: boolean;
}

/** كم اختيار نعرض بالكثير */
const MAX_OPTIONS = 4;

/** نوع المحل من كلمة قبل اسمه: «صيدلية الصفا» غير «مطعم الصفا». الأكل كله نوع واحد («كافيه دوز»، «مطعم دوز») */
type Family = CategoryId | 'food';
const FOOD: CategoryId[] = ['restaurant', 'cafe', 'bakery', 'sweets'];
const familyOf = (c: CategoryId): Family => (FOOD.includes(c) ? 'food' : c);

/** كلمة ← الفئات اللي تدل عليها: «مكتبه» و«bookstore» ← مكتبة */
const KIND_WORDS = new Map<string, CategoryId[]>();
const GOODS_WORDS = new Map<string, CategoryId[]>();
for (const c of CATEGORIES) {
  for (const [list, map] of [[[...c.words, ...c.nameWords], KIND_WORDS], [c.goods ?? [], GOODS_WORDS]] as const) {
    for (const w of list) if (!w.includes(' ')) map.set(w, [...(map.get(w) ?? []), c.id]);
  }
}
for (const [w, c] of [['مطاعم', 'restaurant'], ['stores', 'mall'], ['markets', 'grocery'], ['restaurants', 'restaurant']] as const) if (!KIND_WORDS.has(w)) KIND_WORDS.set(w, [c]);

const rawWords = (s: string) => s.split(/\s+/).map((w) => normalize(w).replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);

/** نوع المحل المكتوب في أول الاسم، لو مكتوب */
function writtenFamily(label: string): Family | null {
  const first = rawWords(label)[0];
  const kinds = first ? KIND_WORDS.get(first) : undefined;
  return kinds && wordsOf(label)[0]?.key !== first.replace(/^ال/, '') ? familyOf(kinds[0]) : null;
}

/** نفس النوع المكتوب («مطعم الصفا» و«مطاعم الصفا»)، أو الاثنين بدون نوع */
export function sameWrittenKind(a: string, b: string): boolean {
  return writtenFamily(a) === writtenFamily(b);
}

/** صوت الكلمة بحروفها الساكنة، عشان «Al Safa Broasted» = «بروست الصفا» */
const AR_SOUND: Record<string, string> = {
  ب: 'b', ت: 't', ث: 's', ج: 'g', ح: 'h', خ: 'x', د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 'c', ص: 's', ض: 'd', ط: 't', ظ: 'z',
  غ: 'g', ف: 'f', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h',
};
function sound(key: string): string {
  const s = /^[a-z0-9]+$/.test(key)
    ? key.replace(/sh|ch/g, '$').replace(/kh/g, 'x').replace(/th/g, 's').replace(/dh/g, 'z').replace(/gh/g, 'g').replace(/ph/g, 'f').replace(/ck/g, 'k')
      .replace(/[aeiouyw]/g, '').replace(/p/g, 'b').replace(/v/g, 'f').replace(/[qc]/g, 'k').replace(/j/g, 'g').replace(/\$/g, 'c')
    : [...key].map((c) => AR_SOUND[c] ?? '').join('');
  return s.replace(/(.)\1+/g, '$1').replace(/^(.+)h$/, '$1');
}
const isLatin = (k: string) => /^[a-z0-9]+$/.test(k);

/** نفس الكلمة بخطأ كتابة أو نطق: «بروست» و«بروستد»، «الصفا» و«Safa» */
function closeWord(a: string, b: string): boolean {
  if (sameWord(a, b)) return true;
  if (isLatin(a) !== isLatin(b)) {
    const [x, y] = [sound(a), sound(b)];
    return x.length >= 2 && (x === y || (Math.min(x.length, y.length) >= 3 && Math.abs(x.length - y.length) === 1 && (x.startsWith(y) || y.startsWith(x))));
  }
  return Math.min(a.length, b.length) >= 4 && editDistance(a, b) <= 1;
}

/** كل كلمات اللي كتبه موجودة في الاسم بأي ترتيب: «الصفا بروست» و«Broast Al Safa» و«بروست طازج الصفا». يرجع أجزاء الاسم اللي طابقت */
function looseHits(name: string, core: string): string[] {
  const want = core.split(' ').filter((w) => w !== 'al');
  if (want.join('').length < 3) return [];
  // الجزء قبل الاسم كامل: «AL SAFA BROASTED بروست الصفا، حي الحزم» ← «بروست الصفا»
  const all = [...partsOf(name).map(tidy).filter(Boolean), tidy(name)].filter((label) => {
    const left = wordsOf(label).map((w) => w.key).filter((k) => k !== 'al');
    return want.every((w) => { const i = left.findIndex((k) => closeWord(w, k)); if (i >= 0) left.splice(i, 1); return i >= 0; });
  });
  return all.length > 1 ? all.slice(0, -1) : all;
}

/**
 * المحلات اللي ممكن يقصدها من نتائج Google، الأقرب للي كتبه أول، والمستخدم يختار: اسمه مثل ما كتبه، ولو فيه «مطعم الصفا» و«صيدلية
 * الصفا» اختيارين، ولو ما فيه: نفس الكلمات بترتيب أو كتابة ثانية، ولو ما فيه: الاسم المتكرر. `item`: فئات الغرض («بروست» ←
 * مطعم)، ومحلاتها أول.
 */
export function storeOptions<P extends NamedPlace>(query: string, places: P[], near: LatLon | null, item: CategoryId[] = []): StoreOption<P>[] {
  const core = brandCore(query);
  if (!core) return [];
  const byNear = (list: P[]) => (near ? [...list].sort((a, b) => distanceM(near, a) - distanceM(near, b)) : list);
  const option = (g: BrandGuess, list: P[], exact = true): StoreOption<P> => ({ ...g, places: byNear(list), exact });

  const asked = writtenFamily(query);
  const hits = places.flatMap((p) => { const h = hitOf(p.name, [core]); return h ? [{ p, family: writtenFamily(h.label) }] : []; });
  const fits = asked ? hits.filter((h) => !h.family || h.family === asked) : hits;
  const strict = fits.length ? fits : hits;
  if (strict.length) {
    const families = [...new Set(strict.map((h) => h.family).filter((f): f is Family => !!f))];
    if (families.length < 2) {
      const g = guessOf(core, strict.map((h) => h.p), places);
      return g ? [option(g, strict.map((h) => h.p))] : [];
    }
    const mine = new Set<Family>(item.map(familyOf));
    return [...families, null].flatMap((f) => {
      const list = strict.filter((h) => h.family === f).map((h) => h.p);
      const g = list.length ? guessOf(core, list, list) : null;
      return g ? [{ o: option(g, list), first: !!f && mine.has(f) }] : [];
    }).sort((a, b) => Number(b.first) - Number(a.first)).map((x) => x.o).slice(0, MAX_OPTIONS);
  }

  const loose = new Map<string, { label: string; list: P[] }>();
  for (const p of places) {
    const labels = looseHits(p.name, core);
    if (!labels.length) continue;
    const full = labels.map((l) => `${writtenFamily(l) ?? ''}|${brandCore(l)}`);
    // «بروست الصفا المحترف» مع «بروست الصفا»: نفس قاعدة الفروع (الاسم يبدأ به)
    const key = [...loose.keys()].find((k) => full.some((f) => f === k || f.startsWith(`${k} `))) ?? full[0];
    const [label] = labels;
    const g = loose.get(key) ?? { label, list: [] };
    g.list.push(p);
    loose.set(key, g);
  }
  if (loose.size) return [...loose.values()].slice(0, MAX_OPTIONS).map(({ label, list }) => option({ label, keys: [brandCore(label)] }, list, false));

  const again = repeatedGuess(places.map((p) => p.name));
  // «كنتاكي» ← «KFC» اسم ثاني لنفس المحل، و«بروست المروة» ← «بروست الصفا» محل ثاني: كلمة طابقت وكلمة لا
  const words = again ? wordsOf(again.label).map((w) => w.key) : [];
  const partly = core.split(' ').filter((w) => words.some((k) => closeWord(w, k) || k.startsWith(w))).length;
  return again && (partly === 0 || partly === core.split(' ').length) ? [option(again, places.filter((p) => isBrandName(p.name, again.keys)), false)] : [];
}

/** اسم المجموعة، والإنجليزي من كل النتائج (`all`) */
function guessOf(core: string, list: NamedPlace[], all: NamedPlace[]): BrandGuess | null {
  const g = namedGuess(core, list.map((p) => p.name));
  return g && { ...g, keys: [...new Set([...g.keys, ...(list.length * 2 >= all.length ? namedGuess(core, all.map((p) => p.name))?.keys ?? [] : [])])] };
}

/** اسم المحل لهالبراند؟ */
export function isBrandName(name: string, keys: string[]): boolean {
  return !!hitOf(name, keys);
}

// ——— البراندات المعروفة (`lexicon.ts`) ———

/** كلام قبل الاسم ما يغير المحل: «هايبر بنده»، «شركة النهدي»، «Al-Dawaa» */
const NEUTRAL = new Set([
  'فرع', 'شركه', 'مجموعه', 'محل', 'محلات', 'متجر', 'معرض', 'هايبر', 'سوبر', 'اي', 'اقرب', 'the', 'al', 'el', 'hyper', 'super', 'company', 'branch',
]);
/** شغل ثاني بعد «لل»: «التميمي للمقاولات» */
const TRADES = ['عقارات', 'عقاريه', 'عقار', 'مقاولات', 'نقليات', 'نقل', 'سياحه', 'سفر', 'محاماه', 'تكييف', 'ديكور', 'سيارات', 'زجاج', 'المنيوم'];

interface KnownBrand { def: BrandDef; names: string[][] }
const plain = (w: string) => w.replace(/^ال(?=..)/, '');
const KNOWN: KnownBrand[] = BRANDS.map((def) => ({
  def,
  names: [...new Set([...def.words.map(brandCore), ...def.latin])].filter(Boolean).map((n) => n.split(' ')),
}));

/** «hyperpanda» و«aldawaa» و«هايبربنده»: الاسم وقبله كلمة ملزوقة */
const sameKey = (word: string, key: string) => word === key || (key.length >= 4 && word.endsWith(key) && ['al', 'el', 'hyper', 'super', 'هايبر', 'سوبر'].includes(word.slice(0, -key.length)));

/**
 * اسم المحل لهالبراند فعلًا؟ لازم يبدأ به: قبله نوعه بس («مكتبة جرير»، «أسواق التميمي»)، فـ«حلويات جرير» و«صيدلية جواهر الدواء» و«مواقف
 * أسواق العثيم» محلات ثانية. وبعده أي شي (الحي، رقم الفرع) إلا نوع محل ثاني («لولو للورود»، «بنده كافيه»).
 */
function isKnown(name: string, b: KnownBrand): boolean {
  const own = (kinds: CategoryId[]) => kinds.some((k) => b.def.kinds.includes(k));
  let first = true;
  for (const part of partsOf(name)) {
    const words = rawWords(part);
    let i = 0;
    let typed = false;
    for (; i < words.length; i++) {
      const w = words[i];
      if (NEUTRAL.has(w)) continue;
      const kinds = KIND_WORDS.get(w) ?? KIND_WORDS.get(plain(w)) ?? (typed ? KIND_WORDS.get(w.replace(/^و/, '')) : undefined);
      if (!kinds || b.names.some((n) => n[0] === plain(w))) break;
      if (!own(kinds)) { i = -1; break; }
      typed = true;
    }
    if (i === words.length) continue; // نوع بس: «هايبر ماركت - بنده»
    const n = i < 0 ? undefined : b.names.find((keys) => keys.every((k, j) => words[i + j] !== undefined && sameKey(plain(words[i + j]), k)));
    // الجزء الثاني ممكن يكون مكان («كافيه دوز - جرير»)، فلازم معه نوعه («الملقا | مكتبة جرير»)
    if (n && (first || typed) && !elsewhere(words[i + n.length], b.def, own)) return true;
    first = false;
  }
  return false;
}

function elsewhere(next: string | undefined, def: BrandDef, own: (kinds: CategoryId[]) => boolean): boolean {
  if (!next) return false;
  if (def.not?.includes(next)) return true;
  if (/^لل./.test(next)) {
    const w = next.slice(2);
    const kinds = KIND_WORDS.get(w) ?? GOODS_WORDS.get(w);
    return kinds ? !own(kinds) : TRADES.includes(w);
  }
  const kinds = KIND_WORDS.get(next);
  // «بنده مول النخيل» مكان الفرع
  return !!kinds && !own(kinds) && !kinds.includes('mall');
}

/** البراندات المعروفة لمحل من اسمه، وأسماء البراند عند TomTom */
export function knownBrandsOf(names: string[]): string[] {
  return KNOWN.filter((b) => names.some((n) => isKnown(n, b))).map((b) => b.def.id);
}

/** براند معروف في القاموس من كلام المستخدم («الباندا» ← بنده). «حلويات جرير» مو جرير */
export function knownBrand(text: string): { id: string; label: string } | null {
  const b = KNOWN.find((k) => isKnown(text, k));
  return b ? { id: b.def.id, label: b.def.label } : null;
}

/** فروع هالبراند من النتائج: المعروف باسمه (عربي وإنجليزي)، وغيره بكتاباته أو باسمه لو ما فيه، ونفس نوعه لو مكتوب في الاثنين */
export function brandFilter(brandId: string, label: string, keys?: string[]): (name: string) => boolean {
  const known = KNOWN.find((k) => k.def.id === brandId);
  if (known) return (name) => isKnown(name, known);
  const own = keys?.length ? keys : [brandCore(label)];
  const family = writtenFamily(label);
  return (name) => {
    const h = hitOf(name, own);
    const theirs = h && writtenFamily(h.label);
    return !!h && (!family || !theirs || theirs === family);
  };
}
