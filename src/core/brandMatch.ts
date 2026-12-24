import { nameWords } from './brandName';
import { BRANDS } from './lexicon';
import { INVISIBLE, normalize, stems } from './normalize';

/**
 * البراند من نتائج بحث Google بالاسم: وش الاسم اللي نسأل عنه («تقصد: دانكن دونتس؟»)، وأي الفروع له فعلًا. البحث يرجّع
 * أحيانًا محلات ثانية («جرير» في الزلفي ← «مكتبة التيسير»)، فما ينبه إلا اللي اسمه يبدأ بالبراند.
 * مبني على نتائج فعلية (٢٤ ديسمبر ٢٠٢٦، `brandMatch.fixtures.ts`).
 */

/** الاسم وأجزاؤه: «Dunkin' - دانكن» و«مكتبة جرير | JARIR BOOKSTORE» اسمين */
function segments(name: string): string[] {
  const clean = name.replace(INVISIBLE, '').trim();
  return [...new Set([clean, ...clean.split(/\s*[|–—•·/()،,]\s*|\s+-\s+/)].map(tidy).filter(Boolean))];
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

function sameWord(a: string, b: string): boolean {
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

/**
 * وش يقصد: أكثر اسم متكرر بين الفروع اللي تطابق كلامه، ولو ما طابق شي (كتب «ماك» وGoogle رجّع «ماكدونالدز») الاسم اللي
 * متكرر في النتائج مرتين أو أكثر. المستخدم يأكد دايم، فالتخمين الغلط ما ينحفظ.
 */
export function guessBrand(query: string, names: string[]): BrandGuess | null {
  const core = brandCore(query);
  if (!core) return null;
  let hits = names.map((n) => hitOf(n, [core])).filter((h): h is Hit => !!h);
  let label: string;
  if (hits.length) {
    const top = mostCommon(hits.map((h) => h.label))!;
    // ما تكرر (كل فرع باسم حيّه، أو «دانكن افضل فرع فالقهوه»): ناخذ اسم البراند بس
    label = top.n > 1 ? top.value : mostCommon(hits.map((h) => h.short))!.value;
  } else {
    const top = mostCommon(names.map((n) => segments(n).find((s) => /\p{Script=Arabic}/u.test(s) && s !== tidy(n)) ?? tidy(n.replace(INVISIBLE, ''))));
    if (!top || top.n < 2) return null;
    label = top.value;
    hits = names.map((n) => hitOf(n, [brandCore(label)])).filter((h): h is Hit => !!h);
  }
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
  return { label, keys: [...keys] };
}

/** اسم المحل لهالبراند؟ */
export function isBrandName(name: string, keys: string[]): boolean {
  return !!hitOf(name, keys);
}

const KNOWN = BRANDS.map((b) => ({ id: b.id, label: b.label, re: new RegExp(b.osmRegex, 'i'), words: b.words.map((w) => normalize(w).split(' ')) }));

/** براند معروف في القاموس من كلام المستخدم («الباندا» ← بنده) */
export function knownBrand(text: string): { id: string; label: string } | null {
  const n = normalize(text).split(/\s+/).flatMap(stems);
  const b = KNOWN.find((k) => k.words.some((w) => w.every((part) => n.includes(part))));
  return b ? { id: b.id, label: b.label } : null;
}

/** فروع هالبراند من النتائج: المعروف بتعبيره (عربي وإنجليزي)، وغيره بكتاباته أو باسمه لو ما فيه */
export function brandFilter(brandId: string, label: string, keys?: string[]): (name: string) => boolean {
  const known = KNOWN.find((k) => k.id === brandId);
  if (known) return (name) => known.re.test(name);
  const own = keys?.length ? keys : [brandCore(label)];
  return (name) => isBrandName(name, own);
}
