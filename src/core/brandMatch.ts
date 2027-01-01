import { editDistance, nameWords } from './brandName';
import { distanceM, type LatLon } from './geo';
import { isItemWord } from './itemPlace';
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
  /** ما لقينا اسمه، وهذا اللي يشبهه في نتائج Google: نعرضه وحنا نقول إنه مو هو بالضبط */
  similar?: true;
}

/** كم اختيار نعرض بالكثير */
const MAX_OPTIONS = 4;
const MAX_SIMILAR = 3;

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

/** صوت الكلمة بحروفها الساكنة، عشان «Al Safa Broasted» = «بروست الصفا» و«Cinnabon» = «سنابون». «ق» تنكتب للكاف وللجيم («كنق») */
const AR_SOUND: Record<string, string> = {
  ب: 'b', پ: 'b', ت: 't', ث: 's', ج: 'g', چ: 'c', ح: 'H', خ: 'x', د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 'c', ص: 's', ض: 'd', ط: 't', ظ: 'z',
  غ: 'g', ف: 'f', ڤ: 'f', ق: 'q', ك: 'k', گ: 'g', ل: 'l', م: 'm', ن: 'n', ه: 'h',
};
function sound(key: string): string {
  const s = isLatin(key)
    ? key.replace(/^x/, 'z').replace(/x/g, 'ks').replace(/zz/g, 'tz').replace(/tch|sh|ch/g, '$').replace(/kh/g, '%').replace(/th/g, 's').replace(/dh/g, 'z')
      .replace(/gh/g, 'g').replace(/ph/g, 'f').replace(/wh/g, 'w').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k')
      .replace(/[aeiouyw]/g, '').replace(/p/g, 'b').replace(/v/g, 'f').replace(/j/g, 'g').replace(/\$/g, 'c').replace(/%/g, 'x')
    : [...key.replace(/تش/g, 'چ')].map((c) => AR_SOUND[c] ?? (/[0-9]/.test(c) ? c : '')).join('');
  return s.replace(/(.)\1+/g, '$1').replace(/^(.+)h$/, '$1');
}
const isLatin = (k: string) => /^[a-z0-9]+$/.test(k);

/** نفس الصوت. «ح» و«ه» وحدة بالإنجليزي بس. بين العربي والإنجليزي «ز» = «s» («دومينوز» و«Domino's»)، وبين كلمتين عربي لا («لوزين» ≠ «لوسين») */
const sameSound = (cross: boolean) => (a: string, b: string) => a === b || (a === 'q' && 'gk'.includes(b)) || (b === 'q' && 'gk'.includes(a)) || (cross && (('sz'.includes(a) && 'sz'.includes(b)) || (a.toLowerCase() === 'h' && b.toLowerCase() === 'h')));

/** كم صوت يفرق بينهم، ويوقف عند ٢ */
function soundGap(a: string, b: string, cross: boolean): number {
  const same = sameSound(cross);
  if (Math.abs(a.length - b.length) > 1) return 2;
  let i = 0;
  while (i < a.length && i < b.length && same(a[i], b[i])) i++;
  if (i === a.length && i === b.length) return 0;
  const rest = (x: string, y: string) => x.length === y.length && [...x].every((c, k) => same(c, y[k]));
  return rest(a.slice(i + 1), b.slice(i + 1)) || rest(a.slice(i + 1), b.slice(i)) || rest(a.slice(i), b.slice(i + 1)) ? 1 : 2;
}

/** نفس الكلمة بخطأ كتابة أو نطق: «بروست» و«بروستد»، «الصفا» و«Safa» */
function closeWord(a: string, b: string): boolean {
  if (sameWord(a, b)) return true;
  if (isLatin(a) !== isLatin(b)) {
    const [x, y] = [sound(a), sound(b)];
    return x.length >= 2 && (soundGap(x, y, true) === 0 || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)) && Math.abs(x.length - y.length) === 1));
  }
  return Math.min(a.length, b.length) >= 4 && editDistance(a, b) <= 1;
}

// ——— نفس الاسم بكتابة ثانية: «دايت ون» و«دايت وان» و«Diet One» و«دايتون» ———

/** أرقام تنكتب حروف في أسماء المحلات: «ون» و«وان» و«One» و«1» */
const NUMBERS = new Map(['1 one ون وان', '2 two تو', '3 three ثري', '4 four فور', '5 five فايف', '6 six سكس سيكس', '7 seven سفن سيفن', '8 eight ايت', '9 nine ناين', '10 ten تن', '11 eleven ايلفن اليفن']
  .flatMap((l) => { const [n, ...w] = l.split(' '); return [n, ...w].map((x) => [x, w[0]] as const); }));
/** حروف إنجليزي مكتوبة عربي: «اتش اند ام» ← «H&M» */
const LETTERS = new Map(Object.entries({
  ايه: 'a', بي: 'b', سي: 'c', دي: 'd', اي: 'e', اف: 'f', جي: 'g', اتش: 'h', جيه: 'j', كي: 'k', ال: 'l', ام: 'm', ان: 'n', او: 'o', كيو: 'q', ار: 'r', اس: 's', تي: 't', يو: 'u', في: 'v', دبليو: 'w', اكس: 'x', زد: 'z',
}));
const DOCTOR = new Set(['د', 'دكتور', 'دكتوره', 'doctor', 'dr']);
const FILLERS = new Set(['al', 'el', 'the', 'and', 'اند', 'و']);

interface Said {
  /** بدون «ال» */
  key: string;
  full: string;
  /** رقم («ون»): مفتاحه إنجليزي حتى لو انكتب عربي */
  num: boolean;
}

/** كلمات الاسم للمقارنة بالصوت: بدون نوع المحل، و«د.كيف» كلمتين، و«Domino's» وحدة */
function saidWords(text: string): Said[] {
  return normalize(text.replace(/['’`]/g, '')).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !FILLERS.has(w)).flatMap((w) => {
    const full = DOCTOR.has(w) ? 'dr' : NUMBERS.get(w) ?? w;
    const [typed] = nameWords(full);
    return typed ? [{ key: typed.key, full, num: NUMBERS.has(w) }] : [];
  });
}

/** ٣ نفس الكلمة، ٢ قريبة منها (حرف واحد، أو نفس الصوت)، ١ نفس الصوت بس قصيرة («نور» و«نار»): ما تكفي لحالها */
function wordLevel(a: Said, b: Said): 0 | 1 | 2 | 3 {
  if (sameWord(a.key, b.key)) return 3;
  const cross = isLatin(a.key) !== isLatin(b.key);
  const gap = (x: string, y: string) => { const [s, t] = [sound(x), sound(y)]; return s && t && soundGap(s, t, cross) === 0 ? s.length : 0; };
  // «الماس» و«ألمياس»: «ال» من الكلمة نفسها. و«البيك» و«Albaik»: «ال» مكتوبة معها
  const al = (w: Said) => (/^al..../.test(w.key) ? w.key.slice(2) : w.key);
  const n = Math.max(gap(a.key, b.key), cross ? gap(al(a), al(b)) : 0, (a.full === a.key) !== (b.full === b.key) ? gap(a.full, b.full) : 0);
  if (n >= 3) return cross ? 3 : 2;
  if (closeWord(a.key, b.key) || (cross && n === 2)) return 2;
  // «وي» و«واي»: حروف مد بس
  return n || (!cross && skeleton(a.key) === skeleton(b.key)) ? 1 : 0;
}

/** ٣ نفس الاسم من أوله، ٢ نفس الكلمات بخطأ أو بترتيب ثاني، ٠ لا */
type Level = 0 | 2 | 3;

/** الاسم ملزوق أو مفصول: «هافمليون» و«هاف مليون»، «Centrepoint» و«سنتر بوينت» */
function joinedLevel(q: Said[], n: Said[]): Level {
  const join = (list: Said[], f: 'key' | 'full') => list.map((w) => sound(w[f])).join('').replace(/(.)\1+/g, '$1');
  const latin = (list: Said[]) => list.some((w) => !w.num && isLatin(w.key));
  const cross = latin(q) !== latin(n);
  let best: Level = 0;
  for (let k = 1; k <= n.length; k++) {
    if (k === q.length && !cross) continue;
    for (const f of ['key', 'full'] as const) {
      const [a, b] = [join(q, f), join(n.slice(0, k), f)];
      // «Subway» = «سب واي»: صوتين بس، فلازم الاسم كامل
      if (Math.min(a.length, b.length) < (cross && k === n.length ? 2 : 3)) continue;
      const gap = soundGap(a, b, cross);
      if (gap === 0 && (a.length >= 4 || (cross && a.length === 3 && q.length > 1 && k > 1))) return 3;
      if (gap === 0 || (gap === 1 && Math.min(a.length, b.length) >= 5)) best = 2;
    }
  }
  return best;
}

function saidLevel(q: Said[], n: Said[]): Level {
  if (!q.length || !n.length) return 0;
  const inOrder = q.map((w, i) => (n[i] ? wordLevel(w, n[i]) : 0));
  if (inOrder.every((l) => l === 3)) return 3;
  const joined = joinedLevel(q, n);
  if (joined === 3) return 3;
  const left = [...n];
  const any = q.map((w) => {
    let at = -1;
    let top = 0;
    left.forEach((x, i) => { const l = wordLevel(w, x); if (l > top) { top = l; at = i; } });
    if (at >= 0) left.splice(at, 1);
    return top;
  });
  // كلمة قصيرة لحالها ما تكفي: «ون» و«ان»
  if (any.every(Boolean) && any.some((l) => l >= 2) && q.map((w) => w.key).join('').length >= 3) return 2;
  return joined;
}

/** «اتش اند ام» ← «hm». `null` لو فيه كلمة مو حرف */
function lettersOf(text: string): string | null {
  const w = normalize(text).split(/[^\p{L}\p{N}]+/u).filter((x) => x && x !== 'اند' && x !== 'و');
  return w.length > 1 && w.every((x) => LETTERS.has(x)) ? w.map((x) => LETTERS.get(x)).join('') : null;
}

/** نفس الاسم من أوله بلغة أو كتابة ثانية («دايت وان» و«Diet One»)؟ */
export function sameSaidName(a: string, b: string): boolean {
  const q = saidWords(a);
  return isLettersOf(a, b) || partsOf(b).concat(b).some((part) => saidLevel(q, saidWords(part)) === 3);
}

/** اسمين من نتائج Google لنفس المحل: «تيم هورتنز» و«تيم هورتونز» و«Tim Horton Coffee House» */
function sameStoreName(a: string, b: string): boolean {
  if (sameSaidName(a, b) || sameSaidName(b, a)) return true;
  const [x, y] = [saidWords(a), saidWords(b)];
  return isLatin(x[0]?.key ?? '') !== isLatin(y[0]?.key ?? '') && saidLevel(x, y) > 0;
}

/** «اتش اند ام» و«H&M Al Nakheel» */
function isLettersOf(query: string, name: string): boolean {
  const letters = lettersOf(query);
  if (!letters) return false;
  let built = '';
  for (const w of name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
    built += w;
    if (built === letters) return true;
    if (!letters.startsWith(built)) return false;
  }
  return false;
}

/** كل كلمات اللي كتبه موجودة في الاسم بأي ترتيب أو كتابة: «الصفا بروست» و«Broast Al Safa» و«بروست طازج الصفا». يرجع أجزاء الاسم اللي طابقت */
function looseHits(name: string, text: string, query: Said[]): { labels: string[]; level: Level } {
  if (isLettersOf(text, name)) return { labels: [tidy(name)], level: 3 };
  // الجزء قبل الاسم كامل: «AL SAFA BROASTED بروست الصفا، حي الحزم» ← «بروست الصفا»
  const all = [...partsOf(name).map(tidy).filter(Boolean), tidy(name)].map((label) => ({ label, level: saidLevel(query, saidWords(label)) })).filter((x) => x.level);
  const list = all.length > 1 ? all.slice(0, -1) : all;
  const level = Math.max(0, ...list.map((x) => x.level)) as Level;
  return { labels: list.filter((x) => x.level === level).map((x) => x.label), level };
}

/** كلمات في أسماء محلات كثيرة، فما تكفي نقول «يشبهه» */
const COMMON = new Set(['بيت', 'ركن', 'دار', 'مركز', 'عالم', 'قصر', 'زهره', 'واحه', 'روضه', 'سله', 'نجمه', 'مؤسسه', 'موسسه', 'شركه', 'مجموعه', 'محل', 'محلات', 'متجر', 'سنتر', 'مول', 'هاوس', 'center', 'centre', 'house', 'store', 'shop', 'group', 'mall', 'new', 'جديد']);
const telling = (w: Said) => !COMMON.has(w.key) && !KIND_WORDS.has(w.key) && !KIND_WORDS.has(w.full) && !GOODS_WORDS.has(w.key) && !isItemWord(w.full);

/** كم من كلامه موجود في الاسم (٠ لين ١)، بالكلمات اللي تميّز المحل بس */
function alike(query: Said[], name: string): number {
  const mine = query.filter(telling);
  const theirs = saidWords(name);
  const best = (w: Said) => Math.max(0, ...theirs.map((x) => [0, 0.5, 1, 1][wordLevel(w, x)]));
  return mine.length ? mine.reduce((n, w) => n + best(w), 0) / mine.length : 0;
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

  const said = saidWords(query);
  const loose: { labels: string[]; keys: Set<string>; list: P[]; level: Level }[] = [];
  for (const p of places) {
    const { labels, level } = looseHits(p.name, query, said);
    if (!labels.length) continue;
    const [label] = labels;
    // «بروست الصفا المحترف» مع «بروست الصفا»: نفس قاعدة الفروع (الاسم يبدأ به). و«Diet One» مع «دايت وان»
    const g = loose.find((x) => labels.some((l) => sameWrittenKind(x.labels[0], l) && (brandCore(l) === brandCore(x.labels[0]) || brandCore(l).startsWith(`${brandCore(x.labels[0])} `)))
      || (likelySameKind(x.labels[0], label) && sameStoreName(x.labels[0], label)));
    if (g) { g.list.push(p); g.labels.push(label); g.keys.add(brandCore(label)); }
    else loose.push({ labels: [label], keys: new Set([brandCore(label)]), list: [p], level });
  }
  if (loose.length) {
    return loose.sort((a, b) => b.level - a.level).slice(0, MAX_OPTIONS)
      .map(({ labels, keys, list, level }) => option({ label: labels.find((l) => /\p{Script=Arabic}/u.test(l)) ?? labels[0], keys: [...keys].filter(Boolean) }, list, level === 3));
  }

  const again = repeatedGuess(places.map((p) => p.name));
  // «كنتاكي» ← «KFC» اسم ثاني لنفس المحل، و«بروست المروة» ← «بروست الصفا» محل ثاني: كلمة طابقت وكلمة لا
  const words = again ? wordsOf(again.label).map((w) => w.key) : [];
  const partly = core.split(' ').filter((w) => words.some((k) => closeWord(w, k) || k.startsWith(w))).length;
  // لازم أكثر النتائج له: سلسلة طلعت مرتين بين محلات كثيرة مو جواب
  const often = again ? places.filter((p) => isBrandName(p.name, again.keys)).length * 2 >= places.length : false;
  if (again && often && (partly === 0 || partly === core.split(' ').length)) return [option(again, places.filter((p) => isBrandName(p.name, again.keys)), false)];

  // ما فيه نفس الاسم: اللي يشبهه، أو كل اللي رجّعه Google لو قليل («اتش اند ام» ← «H&M»). مو بثقة، فنقول «ما لقيناه بالضبط»
  const ranked = places.map((p) => ({ p, n: alike(said, p.name) })).filter((x) => x.n >= 0.5).sort((a, b) => b.n - a.n).map((x) => x.p);
  const seen = new Set<string>();
  return (ranked.length ? ranked : places.length <= MAX_SIMILAR ? places : []).flatMap((p) => {
    const label = segments(p.name).find((l) => /\p{Script=Arabic}/u.test(l) && l !== tidy(p.name)) ?? tidy(p.name);
    const key = brandCore(label);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ ...option({ label, keys: [key] }, places.filter((x) => isBrandName(x.name, [key])), false), similar: true as const }];
  }).slice(0, MAX_SIMILAR);
}

/** «دايت وان» و«مطعم دايت وان» محل واحد، و«صيدلية الصفا» و«مطعم الصفا» لا */
function likelySameKind(a: string, b: string): boolean {
  const [x, y] = [writtenFamily(a), writtenFamily(b)];
  return !x || !y || x === y;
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
const isKnown = (name: string, b: KnownBrand): boolean => knownIn(readParts(name), b);

/** أجزاء الاسم بكلماتها. القراءة هي الثقيلة وما تتغير من براند لبراند، فتنقرا مرة للاسم */
const readParts = (name: string): string[][] => partsOf(name).map(rawWords);

function knownIn(parts: string[][], b: KnownBrand): boolean {
  const own = (kinds: CategoryId[]) => kinds.some((k) => b.def.kinds.includes(k));
  let first = true;
  for (const words of parts) {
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
  const read = names.map(readParts);
  return KNOWN.filter((b) => read.some((parts) => knownIn(parts, b))).map((b) => b.def.id);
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
  return (name) => {
    const h = hitOf(name, own);
    // «احفظه كذا» («دايت ون»)، أو فرع مكتوب بلغة ثانية («Herfy»)
    return h ? likelySameKind(label, h.label) : likelySameKind(label, name) && own.some((k) => sameSaidName(k, name));
  };
}
