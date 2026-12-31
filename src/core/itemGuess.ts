import { CATEGORIES, COMMANDS, CONDITIONALS, CONNECTORS, ITEM_CATEGORIES, PASS_VERBS, PLACE_MODIFIERS, PREPS, ARRIVE_VERBS, STRONG_BUY, TASK_VERBS, WASH_WORDS, WEAK_BUY } from './lexicon';
import { NAMED_PRODUCT_WORDS } from './itemSpelling';
import { cityAt } from './cities';
import { normalize, stems, tokenize } from './normalize';
import { hasPlaceSource } from './placeSource';
import { BRANDS, GENERIC_WORDS, QUANTITIES } from './products';
import type { CategoryId } from './types';

/**
 * الكلمة اللي مو في القاموس (قرار صاحب المشروع ٣٠ ديسمبر ٢٠٢٦: «ابي كل شيء زي كذا مابي كل مره ارجع لك»):
 * ١. كتابتها قريبة من كلمة نعرفها («فصوليا»، «مناديييل»، «شامبوهات») ← نفس محلها بدون سؤال.
 * ٢. فيها علامة محل («الضيافة»، «ركن الشاي»، «هرفي») ← «اسم محل؟».
 * ٣. غيرها غرض ما نعرفه ← المستخدم يختار وين بضغطة، وتنحفظ (`learned.ts`) فما نسأل عنها مرة ثانية ولو كتبها بشكل قريب.
 * التخمين يغلط أسوأ من السؤال، فأي شك يصير سؤال.
 */

// ——— الكتابة القريبة ———

/** حروف تتبدل في كتابة الناس تصير حرف واحد، والتكرار ينشال */
function fold(w: string): string {
  return w.replace(/ط/g, 'ت').replace(/ظ/g, 'ض').replace(/ذ/g, 'د').replace(/[ثص]/g, 'س').replace(/[قغ]/g, 'ج').replace(/ڤ/g, 'ف').replace(/پ/g, 'ب').replace(/[چگ]/g, 'ج')
    .replace(/ء/g, '').replace(/(.)\1+/g, '$1').replace(/[اه]$/, 'ه');
}
const gulf = (w: string) => w.replace(/[^قغج]/g, '').replace(/(.)\1+/g, '$1');
const bare = (f: string) => f.replace(/[اوي]/g, '').replace(/ه$/, '').replace(/(.)\1+/g, '$1');

/** عدد الحروف المختلفة (ومنها حرفين مقلوبين)، ونوقف بعد `max` */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/** نفس الكلمة بكتابة قريبة؟ `close`: حروفها نفسها والفرق في المد، و`near`: فرق حرف واحد في كلمة طويلة */
function likeness(a: string, b: string): 'close' | 'near' | null {
  const [x, y] = [fold(a), fold(b)];
  // «غوري» و«جوري»: ق وغ وج تتبدل، بس في الكلمة القصيرة ممكن تكون كلمة ثانية
  if (gulf(a) !== gulf(b) && Math.min(a.length, b.length) < 6) return null;
  if (x === y) return 'close';
  // «سمعت» فعل، مو «سماعات»
  if (a.length < 5 && a.endsWith('ت') && b.endsWith('ات')) return null;
  if (x[0] !== y[0] || Math.min(x.length, y.length) < 4) return null;
  const [p, q] = [bare(x), bare(y)];
  if (p === q && p.length >= 3 && distance(x, y, 2) <= (p.length > 3 && Math.min(x.length, y.length) > 6 ? 2 : 1)) {
    // «منقل» مو «منقلة»: التاء المربوطة بكلمة قصيرة تغيّر المعنى. و«صفارة» مو «سفرة»، و«بوصلة» مو «بصلة»: ثلاث حروف ومد مختلف كلمة ثانية
    const short = Math.min(x.length, y.length);
    const ends = [x, y].filter((w) => w.endsWith('ه')).length;
    return (x.length < 6 && ends === 1) || (p.length < 4 && short < 5 && ends === 2 && x.length > y.length) ? 'near' : 'close';
  }
  return Math.min(x.length, y.length) >= 5 && distance(x, y, 1) <= 1 ? 'near' : null;
}

interface Entry { word: string; cats: CategoryId[] }
const DICTIONARY: Entry[] = ITEM_CATEGORIES.flatMap(([words, cats]) => words.filter((w) => w.length >= 4).map((word) => ({ word, cats })));
const BY_FIRST = new Map<string, Entry[]>();
for (const e of DICTIONARY) {
  const k = fold(e.word)[0];
  BY_FIRST.set(k, [...(BY_FIRST.get(k) ?? []), e]);
}

/** كلام نعرفه وهو مو غرض: ما ندوّر له غرض يشبهه («سمعت» مو «سماعات») */
const KNOWN_TALK = new Set([
  ...CATEGORIES.flatMap((c) => [...c.words, ...c.nameWords]), ...COMMANDS, ...CONDITIONALS, ...CONNECTORS, ...PASS_VERBS, ...ARRIVE_VERBS, ...PREPS,
  // أسماء ناس تشبه أغراض: «سليمان» و«سالمون»، «سالم» و«سلالم»
  'سليمان', 'سلمان', 'سالم', 'شاكر', 'بدرية', 'سميرة', 'نجلاء', 'شمري', 'سبيعي',
  ...PLACE_MODIFIERS, ...TASK_VERBS, ...STRONG_BUY, ...WEAK_BUY, ...WASH_WORDS, ...QUANTITIES, ...GENERIC_WORDS, ...BRANDS, ...NAMED_PRODUCT_WORDS,
].flatMap((w) => normalize(w).split(' ')));

/** «شامبوهات»، «مسطرتين»، «شنطتي»: الكلمة بدون نهايتها */
function endings(w: string): string[] {
  const out: string[] = [];
  const cut = (end: string, add: string[], min = 3) => { if (w.endsWith(end) && w.length - end.length >= min) for (const a of add) out.push(w.slice(0, -end.length) + a); };
  cut('تين', ['ه', '']); cut('ين', ['']); cut('هات', ['', 'ه']); cut('ات', ['', 'ه']); cut('يات', ['', 'ي', 'يه']); cut('تي', ['ه']); cut('نا', ['']); cut('ي', ['', 'ه'], 5); cut('ه', ['']); cut('كم', ['']);
  return out;
}

export interface WordGuess {
  cats: CategoryId[];
  sure: boolean;
  /** كلمة القاموس اللي تشبهها */
  word: string;
  /** شبه ضعيف: «ستيكي» و«ستيك»، أو كلمة قصيرة. يكفي لكلمة لحالها، ومعها وصف نسأل */
  weak: boolean;
}

const wordCache = new Map<string, WordGuess | null>();

/** غرض في القاموس يشبه الكلمة ← محله. `sure`: نحفظ بدون سؤال. اللي يشبه غرضين بمحلين مختلفين `null` */
export function guessWord(token: string): WordGuess | null {
  let out = wordCache.get(token);
  if (out === undefined) {
    out = findWord(token);
    if (wordCache.size > 3000) wordCache.clear();
    wordCache.set(token, out);
  }
  return out;
}

function findWord(token: string): WordGuess | null {
  const forms = stems(token).filter((s) => s.length >= 4);
  if (stems(token).some((s) => KNOWN_TALK.has(s) || cityAt([{ norm: s }], 0))) return null;
  for (const s of forms) {
    for (const e of endings(s)) {
      const hit = DICTIONARY.find((d) => d.word === e);
      if (hit) return { cats: hit.cats, sure: true, word: hit.word, weak: !/[اه]ت$|ين$/.test(s) };
    }
  }
  for (const level of ['close', 'near'] as const) {
    const found = forms.flatMap((s) => (BY_FIRST.get(fold(s)[0]) ?? []).filter((e) => likeness(s, e.word) === level));
    if (!found.length) continue;
    // تشبه أكثر من غرض: المحل المشترك بينهم، ولو ما فيه ما نخمّن
    const cats = found[0].cats.filter((c) => found.every((e) => e.cats.includes(c)));
    return cats.length ? { cats, sure: level === 'close', word: found[0].word, weak: level === 'near' || Math.min(forms[0].length, found[0].word.length) < 6 && !forms.some((s) => fold(s) === fold(found[0].word)) } : null;
  }
  return null;
}

/** الغرض من عنوان ما عرفنا فيه شي: أول كلمة فيه (بعد الكمية) تشبه غرض نعرفه. كلمة ما نعرفها قبله تخلي الجواب اقتراح */
export function guessPlace(title: string): { cats: CategoryId[]; sure: boolean } | null {
  let sure = true;
  for (const { norm } of tokenize(title)) {
    if (/^[0-9]/.test(norm) || stems(norm).some((s) => QUANTITY.has(s))) continue;
    const g = guessWord(norm);
    const cats = g?.cats.filter(hasPlaceSource) ?? [];
    if (g && cats.length) return { cats, sure: sure && g.sure };
    sure = false;
  }
  return null;
}
const QUANTITY = new Set([...QUANTITIES, ...GENERIC_WORDS].map(normalize));

/** غرض كتبه بشكل قريب من غرض حفظناه له: «كيتوو» و«كيتو» */
export function sameWord(a: string, b: string): boolean {
  return a === b || likeness(a, b) === 'close';
}

// ——— علامات المحل ———

/** أول اسم محل: «ركن الشاي»، «دار القهوة»، «عالم الجوال» */
const STORE_HEADS = new Set([
  'ركن', 'دار', 'عالم', 'قصر', 'واحه', 'مملكه', 'مدينه', 'بيت', 'مركز', 'معرض', 'سنتر', 'مول', 'هايبر', 'سوبر', 'اسواق', 'شركه', 'مؤسسه', 'موسسه', 'مجموعه', 'ابو', 'ام', 'ابن', 'ال',
  'مغاسل', 'افران', 'مشويات', 'كوفي', 'كافي', 'ستور', 'شوب', 'هاوس', 'لاونج', 'صالون', 'مشغل', 'مؤسسات', 'مطابخ', 'محامص', 'محمصه', 'حلواني', 'كبابجي', 'فوال',
]);
/** سلاسل معروفة في السعودية تنكتب لحالها. مو لازم تكون كاملة: اللي مو هنا يختار «اسم محل» بنفس العدد من الضغطات */
const CHAINS = new Set(
  ('هرفي كودو دانكن دنكن ماكدونالدز ماك كنتاكي برجركنج هارديز صبواي صبوي دومينوز شاورمر شاورماك بروستيد ستاربكس بارنز هاف كيان كاريبو تيم تمهورتنز سينابون كريسبي '
  + 'باسكن ماربل باتشي باتيل انوش سعدالدين الرومانسيه مامانورا بابلز نمشي نون امازون زارا سنتربوينت ريدتاج ماكس سبلاش ايكيا ساكو هوم سنتر ابيات اكسترا المنيع بلاكتوريد '
  + 'نايس دايسو ميلانو لولو كارفور نستو بنده مانويل فارم الدانوب العثيم التميمي النهدي وايتس كنوز لمسات سيفورا فيسز بوتس ايهيرب جرير ديكاتلون سنسبورت نايكي اديداس '
  + 'موبايلي ارامكس سمسا دلتا ساسكو نقرو بترومين فيتبوكس كالو سبار قلقاش').split(' '),
);
const GOING = new Set(['امر', 'نمر', 'بمر', 'اروح', 'نروح', 'بروح', 'رايح', 'رايحين', 'اوقف', 'نوقف', 'مريت']);

/** الكلام اللي ما نعرفه فيه علامة إنه اسم محل: أوله معرّف («الضيافة»)، أو أوله من كلام أسماء المحلات، أو سلسلة معروفة، أو رايح له */
export function looksLikeStore(name: string, raw: string): boolean {
  const norms = tokenize(name).map((t) => t.norm);
  if (!norms.length) return false;
  return /^ال.{3,}/.test(norms[0]) || STORE_HEADS.has(norms[0]) || stems(norms[0]).some((s) => CHAINS.has(s))
    || tokenize(raw).some((t) => GOING.has(t.norm));
}
