import { knownBrand } from './brandMatch';
import { cityAt, type City } from './cities';
import { categoriesOfToks, clothesUse, isItemWord } from './itemPlace';
import {
  ARRIVE_VERBS, BRANDS, CATEGORIES, COMMANDS, CONDITIONALS, CONNECTORS, PASS_VERBS,
  PLACE_MODIFIERS, PREPS, ROUTE_PHRASES, TASK_VERBS, type CategoryDef,
} from './lexicon';
import { placeIsPart } from './oneItem';
import { normalize, stems, tokenize, type Tok } from './normalize';
import { parseTime } from './time';
import type { Target, TriggerKind } from './types';

export interface ParsedReminder {
  title: string;
  trigger: TriggerKind;
  target: Target | null;
  at?: number;
  notBefore?: number;
  deadline?: number;
  /** الفئات جات من الغرض نفسه، مو من كلمة مكان صريحة */
  inferred: boolean;
  /** ما عرفنا المكان ولا الوقت: المحرر يطلب من المستخدم يحدد */
  needsTarget: boolean;
  /** الوقت اللي انقال فيه ساعة («الساعة ٥»)، مو يوم بس («بكرة») */
  hasClock?: boolean;
  /** «قبل الخميس» بدون ساعة: لين نهاية اليوم اللي قبله */
  before?: true;
}

interface Match { start: number; end: number } // end حصري

const phrase = (s: string) => normalize(s).split(/\s+/);
const has = (list: string[], t: string) => list.includes(t);

/** يطابق عبارة (كلمة أو أكثر) عند الموضع i. الكلمة الأولى تُقارن بصيغها بدون «ال» وحروف الجر */
function matchPhraseAt(toks: Tok[], i: number, words: string[]): Match | null {
  let best: Match | null = null;
  for (const w of words) {
    const parts = phrase(w);
    if (i + parts.length > toks.length) continue;
    let ok = true;
    for (let k = 0; k < parts.length; k++) {
      const cand = stems(toks[i + k].norm);
      if (!cand.includes(parts[k])) { ok = false; break; }
    }
    if (ok && (!best || i + parts.length > best.end)) best = { start: i, end: i + parts.length };
  }
  return best;
}

/** «في الباحة» بعد اسم المحل: مكانه، مو من اسمه. كم كلمة */
function placeHint(toks: Tok[], i: number): number {
  const c = cityAt(toks, i);
  return c?.sure ? c.words : 0;
}

export function isStop(t: string): boolean {
  // «البنك وأسدد القرض»: الفعل بعد واو يبدأ مهمة ثانية، مو من اسم المحل
  return has(TASK_VERBS, t) || (t.startsWith('و') && has(TASK_VERBS, t.slice(1))) || has(CONNECTORS, t) || has(COMMANDS, t) || has(CONDITIONALS, t) ||
    t === 'الساعه' || t === 'بكره' || t === 'بعد' || t === 'قبل' || t === 'اليوم' || t === 'الليله';
}

interface PlaceHit { target: Target; match: Match }

/** يحاول يلقى مكان (براند، فئة، أو اسم حر) يبدأ عند i */
function placeAt(toks: Tok[], i: number, allowFree: boolean): PlaceHit | null {
  let start = i;
  while (start < toks.length && has(PLACE_MODIFIERS, toks[start].norm)) start++;
  if (start >= toks.length) return null;

  for (const b of BRANDS) {
    const m = matchPhraseAt(toks, start, b.words);
    if (m) return { target: { kind: 'brand', brandId: b.id, label: b.label }, match: { start: i, end: m.end + placeHint(toks, m.end) } };
  }

  // أطول اسم فئة يغلب: «مغسلة سيارات» مو «مغسلة». البضاعة («ألعاب») فئة بعد «محل» بس، ولحالها غرض
  let best: { c: CategoryDef; m: Match } | null = null;
  for (const c of CATEGORIES) {
    const m = matchPhraseAt(toks, start, start > i && c.goods ? [...c.words, ...c.goods] : c.words);
    if (m && (!best || m.end > best.m.end)) best = { c, m };
  }
  if (best) {
    const { c, m } = best;
    // «مكتبة الجامعة»: فئة + اسم معرّف ← اسم مكان حر.
    // الفئات الإضافية أسماؤها غالبًا بدون «ال»: «كافيه دوز»، «صراف الراجحي»
    const extra: number[] = [];
    let k = m.end;
    while (k < toks.length && extra.length < 3) {
      const t = toks[k].norm;
      if ((!t.startsWith('ال') && !c.more) || isStop(t) || t === 'في' || placeHint(toks, k) || stems(t).some((s) => NOT_NAMED.has(s))
        // «مطعم بروست الصفا»: «بروست» من اسمه
        || (isItemWord(t) && (extra.length > 0 || !nameAfterItem(toks, k))) || parseTime([toks[k]], new Date())) break;
      extra.push(k++);
    }
    if (extra.length) {
      const label = toks.slice(start, k).map((t) => t.orig).join(' ');
      return { target: { kind: 'brand', brandId: `name:${label}`, label }, match: { start: i, end: k + placeHint(toks, k) } };
    }
    // «صيدلية قريبة»: وصف للمحل، مو غرض
    let end = m.end;
    while (end < toks.length && PLACE_LOOKS.has(toks[end].norm)) end++;
    return { target: { kind: 'category', categories: [c.id] }, match: { start: i, end } };
  }

  if (!allowFree) return null;
  const words: number[] = [];
  let k = start;
  while (k < toks.length && words.length < 4) {
    const t = toks[k].norm;
    if (!t || isStop(t) || (words.length && (t === 'في' || placeHint(toks, k)))) break;
    words.push(k++);
  }
  if (!words.length) return null;
  // «وأنا راجع من الدوام»: مو اسم محل
  const first = toks[start + (has(PREPS, toks[start].norm) && words.length > 1 ? 1 : 0)].norm;
  if (stems(first).some((s) => NOT_STORES.has(s))) return null;
  // «وانا راجع خبز»: غرض، مو محل اسمه «خبز»
  if (!toks[start].norm.startsWith('ال') && isItemWord(first) && !nameAfterItem(toks, start)) return null;
  const label = toks.slice(start, k).map((t) => t.orig.replace(/[،,.؟?!]+$/, '')).join(' ');
  return { target: { kind: 'brand', brandId: `name:${label}`, label }, match: { start: i, end: k + placeHint(toks, k) } };
}

/** بعد «من» وهي مو محل: أشخاص وأماكن ما ينشرى منها ووصف («هدية من أمي»، «حليب من النوع الكبير») */
export const NOT_STORES = new Set([
  'امي', 'ابوي', 'ابي', 'اخوي', 'اختي', 'زوجتي', 'زوجي', 'ولدي', 'بنتي', 'خالي', 'خالتي', 'عمي', 'عمتي', 'جدي', 'جدتي', 'صديقي', 'خويي',
  'جاري', 'زميلي', 'بيت', 'بيتنا', 'مدرسه', 'دوام', 'شغل', 'عمل', 'مكتب', 'جامعه', 'مطار', 'مزرعه', 'استراحه', 'نوع', 'حجم', 'هنا', 'هناك',
  'سوق', 'بلد', 'خارج', 'عندي', 'عندنا', 'عنده', 'فضلك', 'غير', 'اي', 'كل', 'اول', 'جديد', 'هذا', 'هذي', 'ذا', 'شارع', 'طريق', 'حي',
]);

/** بعد غرض الأكل وهي مو اسم محل: مناسبة وناس ووصف («عشاء العيال»، «كيكة الميلاد»، «قهوة الصباح») */
const NOT_NAMES = new Set([
  'عيال', 'اهل', 'شباب', 'بنات', 'ضيوف', 'عايله', 'موظفين', 'رجال', 'حريم', 'عيد', 'ميلاد', 'عزيمه', 'حفله', 'تخرج', 'زواج', 'رحله', 'كشته',
  'صباح', 'صبح', 'ظهر', 'ليل', 'مدرسه', 'كبير', 'كبيره', 'صغير', 'صغيره', 'وسط', 'حار', 'بارد', 'لذيذ', 'جاهز', 'جاهزه', 'مفضل', 'مفضله', 'تحضير', 'والد', 'والده', 'جيران', 'دكتور',
]);

/** «بيت الشاورما»، «مزرعة الوادي»: اسم محل لو بعدها كلمة معرّفة مو ناس («بيت الوالد»، «مزرعة ابوي»: لا) */
const HOUSES = new Set(['بيت', 'مزرعه', 'سوق']);
/** بعد نوع المحل وهي وصف مو اسم: «صيدلية قريبة»، «مطعم حلو» */
const NOT_NAMED = new Set([
  'مدينه',   'قريب', 'قريبه', 'بعيد', 'بعيده', 'رخيص', 'رخيصه', 'زين', 'زينه', 'نظيف', 'نظيفه', 'ثاني', 'ثانيه', 'جديده', 'حلو', 'حلوه', 'مفتوح', 'مفتوحه', 'معروف', 'معروفه',
  'شعبي', 'جنب', 'حول', 'قدام', 'قبل', 'بعد', 'على', 'مع', 'فيه', 'فيها', 'عنده', 'عندها', 'زمان', 'بدري', 'بسرعه', 'حين', 'نت', 'انترنت',
  'قطن', 'صوف', 'حرير', 'ذهب', 'فضه', 'خشب', 'حديد', 'جلد', 'بلاستيك', 'زجاج',
]);
const PLACE_LOOKS = new Set(['قريب', 'قريبه', 'مني', 'رخيص', 'رخيصه', 'زين', 'زينه', 'نظيف', 'نظيفه', 'مفتوح', 'مفتوحه', 'كبير', 'كبيره', 'صغير', 'صغيره', 'حلو', 'حلوه']);
/** بعد اسم المحل: وين مكانه، مو من اسمه («هاف مليون حي الياسمين») */
const WHERE = new Set(['حي', 'بحي', 'شارع', 'بشارع', 'طريق', 'مخرج', 'فرع', 'جنب', 'قدام', 'مقابل', 'قبال', 'ورا', 'خلف', 'حول', 'قريب', 'بقرب', 'عند', 'على']);
const AREA = new Set(['حي', 'بحي', 'شارع', 'بشارع', 'طريق', 'مخرج']);
const GOING = new Set(['امر', 'نمر', 'بمر', 'اروح', 'نروح', 'بروح', 'رايح', 'رايحين', 'اوقف', 'نوقف']);

const notName = (norm: string) => stems(norm).some((s) => NOT_STORES.has(s) || NOT_NAMES.has(s) || NOT_NAMED.has(s));

export interface StoreMention {
  label: string;
  /** اسم محل أكيد («من دايت ون»). غيره نسأل «اسم محل؟» قبل ما ندوّر («من كرز»، «من صيدلية ليمون»، «عند دايت ون») */
  sure: boolean;
  /** الجملة بدون المحل ومكانه: «وجباتي» */
  rest: string;
}

/** اسم المحل اللي يبدأ عند i، بكلامه مثل ما كتبه */
function nameAt(toks: Tok[], i: number): { label: string; sure: boolean; end: number } | null {
  const words: string[] = [];
  let k = i;
  for (; k < toks.length && words.length < 4; k++) {
    const t = toks[k];
    if (!t.norm || t.norm === 'في' || isStop(t.norm) || parseTime([t], new Date()) || placeHint(toks, k) || (words.length && (WHERE.has(t.norm) || t.norm === 'من'))) break;
    // «من دانكن دونات» اسم، و«من هرفي وخبز» غرض ثاني
    if (words.length && t.norm.startsWith('و') && isItemWord(t.norm)) break;
    words.push(t.orig.replace(/[،,.؟?!]+$/, ''));
    if (/[،,.؟?!]$/.test(t.orig)) { k++; break; }
  }
  const label = words.join(' ');
  // «خبز من جدة»: مدينة، مو محل
  if (cityAt(toks, i)?.words === words.length) return null;
  if (label.replace(/\s/g, '').length < 2) return null;
  const [first, second] = [toks[i].norm, words.length > 1 ? toks[i + 1].norm : ''];
  let sure = true;
  if (HOUSES.has(first)) {
    if (!second.startsWith('ال') || notName(second)) return null;
  } else if (first === 'ذا') {
    if (!second || second.startsWith('ال') || notName(second)) return null;
  } else if (stems(first).some((s) => NOT_STORES.has(s)) || (!second && notName(first))) return null;
  else if (stems(first).some((s) => CATEGORIES.some((c) => c.words.includes(s) || c.nameWords.includes(s))) || (isItemWord(first) && second)) {
    // «من بروست الصفا» و«من حلويات الحمود» أسماء، و«من صيدلية ليمون» و«من سكر لوز» ممكن
    // «صيدلية الدكتور عبدالله» اسم، و«صيدلية قريبة» و«صيدلية الحي» لا
    if (!second || (words.length < 3 ? notName(second) : stems(second).some((s) => NOT_NAMED.has(s)))) return null;
    sure = second.startsWith('ال') && (!isItemWord(first) || nameAfterItem(toks, i));
  } else if (isItemWord(first)) {
    // «من كرز» محل ولا فاكهة؟
    if (/^ال/.test(first)) return null;
    sure = false;
  }
  return { label, sure, end: k };
}

/**
 * المحل المكتوب باسمه في الجملة، وما نعرفه («وجباتي من دايت ون»، «أمر على دايت ون»، «شاورما من بيت الشاورما بالزلفي»). لتطبيق الجوال: المستخدم
 * يأكد الاسم قبل ما ينحفظ، فالتخمين الغلط ما يضر.
 */
export function storeMention(text: string): StoreMention | null {
  const toks = tokenize(text.trim());
  const n = (i: number) => toks[i]?.norm ?? '';
  for (let i = 0; i < toks.length; i++) {
    let from = i + 1;
    let start = i;
    let sure = true;
    if (n(i) === 'من') {
      while (['عند', 'محل', 'محلات', 'فرع'].includes(n(from))) from++;
    } else if (n(i) === 'عند' || (n(i) === 'في' && !cityAt(toks, i) && !/^ال/.test(n(i + 1)))) {
      if (has(ARRIVE_VERBS, n(from))) continue;
      sure = false;
    } else if (GOING.has(n(i))) {
      while (['على', 'علي', 'ل', 'الى', 'الي', 'محل'].includes(n(from))) from++;
      sure = false;
    } else if (!i || toks.slice(0, i).every((t) => has(COMMANDS, t.norm))) {
      // «بيت الشاورما» لحاله
      if (!HOUSES.has(n(i))) continue;
      from = i;
      sure = false;
    } else continue;
    const name = from < toks.length ? nameAt(toks, from) : null;
    if (!name) { if (n(i) === 'من') return null; continue; }
    if (start === from) start = i;
    let end = name.end + placeHint(toks, name.end);
    // «هاف مليون حي الياسمين»، و«دايت ون الزلفي» (المدينة آخر الاسم)
    if (WHERE.has(n(end))) while (end < toks.length && !isStop(n(end)) && !parseTime([toks[end]], new Date())) end++;
    const rest = [...toks.slice(0, start), ...toks.slice(end)].map((t) => t.orig).join(' ');
    return { label: name.label, sure: sure && name.sure, rest };
  }
  return null;
}

/** اسم المحل بعد «من» لو ما نعرفه وأكيد إنه محل («دونات من دنكن»، «برجر من هرفي»، «بروست من بروست الصفا في الباحة») */
export function storeAfterFrom(text: string): string | null {
  const m = storeMention(text);
  return m?.sure ? m.label : null;
}

/** «بروست الصفا»، «حلويات الحمود»: غرض نكرة وبعده اسم معرّف مو غرض ولا وصف معروف. «الغداء العائلي» و«عشاء العيال» لا */
export function nameAfterItem(toks: Tok[], i: number): boolean {
  if (/^[وبلف]?ال/.test(toks[i].norm)) return false;
  for (const { norm: t } of toks.slice(i + 1, i + 3)) {
    if (!t || t === 'في' || t.startsWith('و') || isStop(t) || isItemWord(t) || parseTime([{ orig: t, norm: t }], new Date())) return false;
    if (t.startsWith('ال')) return !stems(t).some((s) => NOT_STORES.has(s) || NOT_NAMES.has(s));
  }
  return false;
}

/** «بروست الصفا الباحة» ← «بروست الصفا» والباحة. «مطعم الباحة» يبقى: ممكن هذا اسمه */
export function splitCity(label: string): { name: string; city?: City } {
  const toks = tokenize(label);
  for (let i = 1; i < toks.length; i++) {
    const c = cityAt(toks, i);
    if (!c || i + c.words !== toks.length) continue;
    const [{ norm }] = toks;
    const kind = i === 1 && (isItemWord(norm) || CATEGORIES.some((x) => [...x.words, ...(x.goods ?? [])].includes(norm)));
    if (c.sure || !kind) return { name: toks.slice(0, i).map((t) => t.orig).join(' '), city: c.city };
  }
  return { name: label };
}

/** المدينة المكتوبة في الجملة: «في الباحة»، «بالباحة»، «منطقة الباحة» */
export function cityInText(text: string): City | null {
  const toks = tokenize(text);
  for (let i = 0; i < toks.length; i++) {
    const c = cityAt(toks, i);
    if (c?.sure) return c.city;
  }
  return null;
}

function notSoldAt(item: Tok, brandId: string): boolean {
  if (!isItemWord(item.norm)) return false;
  const kinds = BRANDS.find((b) => b.id === brandId)?.kinds ?? [];
  const cats = categoriesOfToks([item], 'both');
  return kinds.length > 0 && cats.length > 0 && !kinds.includes('grocery') && !cats.some((c) => kinds.includes(c)) && !/[،,.:]$/.test(item.orig);
}

export function parseReminder(text: string, now: Date = new Date()): ParsedReminder {
  const toks = tokenize(text.trim());
  const used = new Set<number>();
  const use = (a: number, b: number) => { for (let k = a; k < b; k++) used.add(k); };
  const n = (i: number) => toks[i]?.norm ?? '';

  // ١) أوامر «ذكرني» في أي مكان + «اني/ان» بعدها
  toks.forEach((t, i) => {
    if (has(COMMANDS, t.norm)) {
      used.add(i);
      if (['اني', 'ان', 'انه', 'بـ'].includes(n(i + 1))) used.add(i + 1);
    }
  });

  // ٢) التريغر
  let trigger: TriggerKind | null = null;
  let placeFrom = -1;
  for (let i = 0; i < toks.length && trigger === null; i++) {
    if (used.has(i)) continue;
    const route = matchPhraseAt(toks, i, ROUTE_PHRASES);
    if (route) {
      trigger = 'pass';
      let p = route.end;
      // «وأنا راجع أمر المغسلة»، «وأنا راجع من الدوام»: الفعل وحرف الجر مو من اسم المحل، و«الدوام» مو محل
      p = (matchPhraseAt(toks, p, PASS_VERBS) ?? matchPhraseAt(toks, p, ARRIVE_VERBS))?.end ?? p;
      while (p < toks.length && has(PREPS, n(p))) p++;
      if (p < toks.length && stems(n(p)).some((s) => NOT_STORES.has(s))) p++;
      else placeFrom = p;
      use(route.start, p);
      continue;
    }
    // «إذا مريت» / «لما أوصل» / «أول ما أوصل» / «عند وصولي»
    const vi = n(i) === 'اول' && n(i + 1) === 'ما' ? i + 2 : has(CONDITIONALS, n(i)) ? i + 1 : -1;
    if (vi < 0) continue;
    const pass = matchPhraseAt(toks, vi, PASS_VERBS);
    const verb = pass ?? matchPhraseAt(toks, vi, ARRIVE_VERBS);
    if (!verb) continue;
    trigger = pass ? 'pass' : 'arrive';
    use(i, verb.end);
    let p = verb.end;
    while (p < toks.length && has(PREPS, n(p))) { used.add(p); p++; }
    placeFrom = p;
  }

  // ٣) المكان
  let target: Target | null = null;
  if (placeFrom >= 0) {
    const hit = placeAt(toks, placeFrom, true);
    if (hit) { target = hit.target; use(hit.match.start, hit.match.end); }
  }
  if (!target) {
    for (let i = 0; i < toks.length; i++) {
      if (used.has(i)) continue;
      let hit = placeAt(toks, i, false);
      if (!hit) continue;
      // «خبز وحوض مغسلة»: المغسلة من اسم الغرض
      if (i > 0 && !used.has(i - 1) && hit.match.start === i && placeIsPart(n(i - 1), n(i))) continue;
      // «بنادول اكسترا»: من اسم الغرض، لأن المحل ما يبيعه. «شاحن اكسترا» محل
      if (hit.target.kind === 'brand' && i > 0 && !used.has(i - 1) && !['من', 'عند', 'على'].includes(n(i - 2)) && notSoldAt(toks[i - 1], hit.target.brandId)) continue;
      // «كيك من حلويات جرير»: محل باسمه، مو مكتبة جرير
      if (hit.target.kind === 'brand' && i > 1 && ['من', 'عند', 'على'].includes(n(i - 2)) && !used.has(i - 1) && isItemWord(n(i - 1)) && !knownBrand(`${n(i - 1)} ${n(i)}`)) {
        const label = `${toks[i - 1].orig} ${toks[i].orig}`;
        hit = { target: { kind: 'brand', brandId: `name:${label}`, label }, match: { start: i - 1, end: hit.match.end } };
      }
      target = hit.target;
      use(hit.match.start, hit.match.end);
      // «من صيدلية النهدي حي حطين»: العنوان مو من الغرض
      if (AREA.has(n(hit.match.end))) {
        let k = hit.match.end;
        while (k < toks.length && k <= hit.match.end + 3 && !isStop(n(k)) && !(k > hit.match.end && n(k).startsWith('و')) && !parseTime([toks[k]], now)) used.add(k++);
      }
      // «في الصيدلية» / «عند جرير» بدون فعل ← وصول
      const at = hit.match.start;
      const prev = n(at - 1);
      if (!trigger && (prev === 'في' || prev === 'عند') && !used.has(at - 1)) { trigger = 'arrive'; used.add(at - 1); }
      else if (!trigger && ['على', 'من', 'جنب', 'ب'].includes(prev) && !used.has(at - 1)) { used.add(at - 1); }
      break;
    }
  }

  // ٤) الوقت (على الكلمات الباقية فقط)
  const restIdx = toks.map((_, i) => i).filter((i) => !used.has(i));
  const timeMatch = parseTime(restIdx.map((i) => toks[i]), now);
  if (timeMatch) timeMatch.consumed.forEach((k) => used.add(restIdx[k]));

  // ٥) العنوان من الكلمات الباقية
  let titleToks = toks.filter((_, i) => !used.has(i));
  while (titleToks.length && (has(CONNECTORS, titleToks[0].norm) || /^[،,.:\-–—]+$/.test(titleToks[0].orig))) titleToks.shift();
  while (titleToks.length && (has(CONNECTORS, titleToks[titleToks.length - 1].norm) || /^[،,.:\-–—]+$/.test(titleToks[titleToks.length - 1].orig))) titleToks.pop();
  if (titleToks.length && /^بال/.test(titleToks[0].norm)) {
    titleToks = [{ ...titleToks[0], orig: titleToks[0].orig.replace(/^ب/, '') }, ...titleToks.slice(1)];
  }
  let title = titleToks.map((t) => t.orig).join(' ').replace(/[،,]+$/, '').trim();

  // ٦) استنتاج الفئة من الغرض
  let inferred = false;
  if (!target && (!timeMatch || trigger === 'pass')) {
    const cats = categoriesOfToks(titleToks, clothesUse(toks));
    if (cats.length) { target = { kind: 'category', categories: cats }; inferred = true; }
  }

  const out: ParsedReminder = { title, trigger: 'pass', target, inferred, needsTarget: false };
  if (timeMatch) {
    out.hasClock = timeMatch.hasClock;
    if (timeMatch.deadline && !timeMatch.hasClock) out.before = true;
  }
  if (target) {
    out.trigger = trigger === 'arrive' ? 'arrive' : 'pass';
    if (timeMatch) {
      if (timeMatch.deadline) out.deadline = endOf(timeMatch);
      else out.notBefore = timeMatch.hasClock ? timeMatch.date.getTime() : startOfDay(timeMatch.date);
    }
  } else if (timeMatch) {
    out.trigger = 'time';
    out.at = timeMatch.date.getTime();
  } else {
    out.trigger = trigger ?? 'pass';
    out.needsTarget = true;
  }
  if (!title) title = out.trigger === 'time' ? 'تذكير' : '';
  out.title = title;
  return out;
}

function startOfDay(d: Date): number {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

function endOf(m: { date: Date; hasClock: boolean }): number {
  if (m.hasClock) return m.date.getTime();
  const x = new Date(m.date);
  x.setHours(0, 0, 0, 0); // «قبل الخميس» = قبل بداية الخميس
  return x.getTime();
}
