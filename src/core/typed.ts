import { cityAt } from './cities';
import { looksLikeStore, guessWord } from './itemGuess';
import { isItemWord } from './itemPlace';
import { isPlainWord } from './items';
import { COMMANDS, STRONG_BUY, TASK_VERBS, WEAK_BUY } from './lexicon';
import { normalize, tokenize } from './normalize';

/**
 * كلام المستخدم مثل ما ينكتب فعلًا (اختبار ٣١ ديسمبر ٢٠٢٦): إيموجي ورموز وروابط ملصوقة، حروف مكررة («خبززززز»)، كلمتين بدون مسافة
 * («خبزوحليب»)، رقم ملزوق («3خبز»). ننظفه قبل ما نقرأه، بدون ما نغيّر الكلام نفسه.
 */

const LINK = /(?:https?:\/\/|www\.)\S+/gi;
const TAG = /<\/?[a-z][^<>]*>/gi;
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u20E3]+/gu;
/** «خبز من 5 الى 7»، «بين 5 و 7»: قبل ٧. مو «من 5 الى 7 حبات» */
const BETWEEN = /(^|\s)(?:من|بين)\s+(?:الساعة\s+)?[\d٠-٩]{1,2}\s*(?:الى|إلى|لين|حتى|و|-)\s*(?:الساعة\s+)?([\d٠-٩]{1,2})(?=\s*$|\s*[،,\n]|\s+(?:و|ال|بال|ص|م|pm|am))/g;
/** «قائمة المشتريات:» عنوان مو غرض */
const HEADING = /(^|\n)[^\n:،,]{0,15}(?:قائم[ةه]|مشتريات|مقاضي|اغراض|أغراض|طلبات)[^\n:،,]{0,15}:/g;
/** «بس مو من النهدي»: كان ياخذ النهدي محل */
const NOT_FROM = /(?:^|\s)(?:بس\s+)?(?:مو|مب|ماهو|غير)\s+من\s+[^\s،,.\n]+/g;
const REST = '[^،,.\\n]*?(?=\\s+و|[،,.\\n]|$)';
/** «من البقالة اللي جنب البيت»، «خبز قبل ما اروح البيت» */
const NEXT_TO = new RegExp(`\\sاللي\\s+(?:ب?جنب|قدام|قريب|في|عند|على|ورا|مقابل|تحت|فوق|ب)${REST}`, 'g');
const BEFORE_I = new RegExp(`(^|\\s)(?:قبل|بعد)\\s+ما\\s${REST}`, 'g');
/** «خبز لما ارجع»، «اذا طلعت جيب خبز»: متى يتذكر، مو من الغرض */
const WHEN_I = /(^|\s)(?:لما|اذا|إذا|لو|وقت ما)\s+(?:[اأ]رجع|رجعت|[اأ]طلع|طلعت|[اأ]خلص|خلصت|[اأ]فضى|[اأ]فضي|فضيت|قدرت|صحيت|[اأ]صحى|قمت|نزلت)(?:\s+(?:من|الى|إلى|للبيت|البيت|الدوام|الشغل|المدرسة|الجامعة|النوم))*(?=\s|[،,.]|$)/g;
const WEEK = 'جمعة|خميس|[اأ]ربعاء|ثلاثاء|[اإ]ثنين|[اأ]حد|سبت';
/** نفس الكلام بلهجتنا: «عقب بكرة»، «لين ٥»، «على الساعة ٥»، «لبكرة»، «مساء الغد» */
const SAME: [RegExp, string][] = [
  [/(^|\s)عقب(?=\s+(?:بكر|صلا|ساع|يوم|[اأ]سبوع|نص|ربع|ما\s|ال(?:فجر|ظهر|عصر|مغرب|عش)|[\d٠-٩]))/g, '$1بعد'],
  [/(^|\s)(?:لين|لحد|حتى)\s+(?:الساعة\s+)?(?=[\d٠-٩]{1,2}(?:[\s،,.]|$))/g, '$1قبل الساعة '],
  [/(^|\s)على\s+(?=الساع[ةه]\s)/g, '$1'],
  [/(^|\s)(مساء|صباح|عصر|ليلة?|فجر)\s+الغد(?=\s|[،,.]|$)/g, '$1بكرة $2'],
  [/(^|\s)ل(?=(?:بكر[ةه]|يوم\s))/g, '$1'],
  [new RegExp(`(^|\\s)لل(?=(?:${WEEK})(?:\\s|[،,.]|$))`, 'g'), '$1ال'],
  [/(بكر[ةه]|الصباح|الصبح)\s+بدري(?=\s|[،,.]|$)/g, '$1'],
  [/(\S)\s+مع بعض(?=\s|[،,.]|$)/g, '$1'],
  [/(\S)\s+و?(?:ثم|بعدين)\s+(?=\S)/g, '$1 و '],
];
const DAY = 'بكر[ةهاى]|غدا|باكر|بعد|اليوم|الليل[ةه]|قبل|الساع[ةه]|يوم';

export function cleanTyped(text: string): string {
  if (/^\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(text)) return text.trim();
  let s = text
    // «ﺧﺒﺰ»: حروف نسخ من PDF
    .replace(/[\uFB50-\uFDFF\uFE70-\uFEFE]+/g, (x) => x.normalize('NFKC'))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/ـ+(?=[ء-ي])/g, '');
  const letters = (x: string) => /[\p{L}\p{N}]/u.test(x);
  const drop = (re: RegExp, to: string) => { const x = s.replace(re, to); if (letters(x)) s = x; };
  drop(LINK, ' ');
  drop(TAG, ' ');
  drop(EMOJI, ' ');
  drop(/[\\=]+/g, '، ');
  drop(/[*#@_~`^“”«»]+/g, ' ');
  // «55"» مقاس، و«don't» كلمة. بدون lookbehind: Safari قبل 16.4 يخرب عليه التطبيق كله
  drop(/(^|[^\d٠-٩])"/g, '$1 ');
  drop(/(^|[^A-Za-z])'|'(?![A-Za-z])/g, '$1 ');
  drop(HEADING, '$1');
  // «خبز:حليب»، «بنده: خبز». «5:30» وقت
  drop(/(^|[^\d٠-٩]):|:(?![\d٠-٩])/g, '$1 ');
  drop(NOT_FROM, ' ');
  drop(NEXT_TO, '');
  drop(BEFORE_I, '$1');
  drop(WHEN_I, '$1');
  drop(/(^|\s)بعد شوي[هة]?(?=\s|[،,.]|$)/g, '$1');
  s = s.replace(BETWEEN, '$1قبل الساعة $2');
  for (const [from, to] of SAME) s = s.replace(from, to);
  return s
    // «وبكرة حليب»، «وبعد بكرة»: الواو تفصل، والوقت ينقرأ
    .replace(new RegExp(`(^|\\s)و(${DAY})(?=\\s|$)`, 'g'), '$1و $2')
    // «3خبز»، «خبز3». «لاما1» اسم محل يبقى
    .replace(/([\d٠-٩]?)([ء-ي]{3,})([\d٠-٩]?)/g, (all, a: string, w: string, b: string) => ((a || b) && isItemWord(normalize(w)) ? [a, w, b].filter(Boolean).join(' ') : all))
    .split(/(\s+)/).map(word).join('')
    .trim() || text.trim();
}

/** ضحك وتردد: «هههه»، «ممم»، «اممم» */
const NOISE = /^(?:([هخامآ])\1{2,}|ا+م{2,}|اه+)$/;

function word(w: string): string {
  if (!/[ء-ي]{3}/.test(w)) return w;
  if (NOISE.test(w)) return '';
  // «خبززززز» ← «خبز». حرفين ورا بعض عادي («مدد»)
  const once = w.replace(/([ء-ي])\1{2,}/g, '$1');
  return apart(once);
}

/** «خبزوحليب»، «خبزحليب» ← كلمتين، لو الكلمة ما نعرفها وكل جزء غرض نعرفه */
function apart(w: string): string {
  const n = normalize(w);
  if (n.length < 6 || n.length > 24 || n !== n.replace(/[^ء-ي]/g, '') || isItemWord(n) || !isPlainWord(n) || guessWord(n) || looksLikeStore(n, n) || cityAt([{ norm: n }], 0)) return w;
  const parts = cut(n);
  if (!parts) return w;
  // بكتابته هو: «زبدةوجبن» ← «زبدة وجبن»
  let at = 0;
  return parts.map((x) => { at = n.indexOf(x, at); const own = w.length === n.length ? w.slice(at, at + x.length) : x; at += x.length; return own; }).join(' و');
}

function cut(n: string): string[] | null {
  for (let i = 3; i <= n.length - 3; i++) {
    const a = n.slice(0, i);
    if (!isItemWord(a) || /^(?:و|ال)/.test(a)) continue;
    const rest = n.slice(i).replace(/^و(?=.{3})/, '');
    if (isItemWord(rest) && !/^(?:و|ال)/.test(rest)) return [a, rest];
    const more = rest.length >= 6 ? cut(rest) : null;
    if (more) return [a, ...more];
  }
  return null;
}

// ——— كلام مو تذكير ———

/** «ما ابي خبز»، «لا تجيب خبز». «لا تنسى الخبز» تذكير */
const WANT = 'ابي|ابغي|ابغا|نبي|نبغي|احتاج|نحتاج|اريد|نريد';
const NOT_WANTED = new RegExp(`^(?:خلاص )?(?:بلاش|(?:ما|مو|مب|ماني) ?(?:${WANT})|(?:لا|ما) (?:تجيب|تجيبي|تجيبون|تشتري|تشترين|تشترون|تاخذ|تاخذين|اجيب|اشتري|نشتري|نجيب|يحتاج))(?= |$)`);
const ASKS = /^(?:من وين|وين|فين|متي|ليه|ليش|كيف|كم|منو|مين|وش|ايش|شنو|هل) /;
const HELLO = 'السلام عليكم(?: ورحمه الله(?: وبركاته)?)?|مرحبا|هلا والله|هلا|اهلا(?: وسهلا)?|هاي|هلو|صباح (?:الخير|النور)|مساء (?:الخير|النور)';
const CHAT = new RegExp(`^(?:${[
  `(?:${HELLO})(?: (?:يا|كيف).*)?`, 'سلام', 'تصبح علي خير', 'كيف(?:ك| الحال| حالك)(?: \\S+)?', 'شكرا(?: \\S+)?', 'مشكور', 'احبك',
  '(?:ولا |اي |كل |لا )?(?:شي|شيء|اشياء)', 'نعم', 'ايه', 'اوك', 'اوكي', 'طيب', 'خلاص', 'تمام', 'بس', 'اه', 'لا', 'hello', 'hi', 'ok', 'test', 'تست', 'تجربه',
].join('|')})$`);

/** سلام أو سؤال أو «ما ابي»: ما فيه شي ينضاف، فما نحفظه من نفسنا. المستخدم يشوف كلامه ويقرر */
export function notErrand(text: string): boolean {
  if (!/\p{L}/u.test(text) || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return true;
  const n = tokenize(text).map((t) => t.norm).filter(Boolean).join(' ');
  return NOT_WANTED.test(n) || CHAT.test(n) || (ASKS.test(n) && !/^(?:وش|ايش) (?:اشتري|اجيب)$/.test(n));
}

/** «صباح الخير ابي خبز» ← «ابي خبز». «مرحبا كافيه» اسم محل يبقى */
export function withoutHello(text: string): string {
  const toks = tokenize(text);
  const hello = new RegExp(`^(?:${HELLO})(?= )`).exec(toks.map((t) => t.norm).join(' '))?.[0];
  if (!hello) return text;
  const rest = toks.slice(hello.split(' ').length);
  return rest.some((t) => isItemWord(t.norm) || VERBS.has(t.norm)) ? rest.map((t) => t.orig).join(' ') : text;
}
const VERBS = new Set([...STRONG_BUY, ...WEAK_BUY, ...TASK_VERBS, ...COMMANDS]);

/** «خبز، لا تجيب حليب» ← «خبز» */
export function withoutRefused(text: string): string {
  const parts = text.split(/([،,؛;.\n]+|\s+و\s*(?=(?:لا|ما)\s))/);
  let out = '';
  for (let i = 0; i < parts.length; i += 2) if (!NOT_WANTED.test(tokenize(parts[i]).map((t) => t.norm).join(' '))) out += (out ? parts[i - 1] ?? '' : '') + parts[i];
  return out.trim() ? out : text;
}
