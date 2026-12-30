import { categoriesOfToks, clothesUse } from './itemPlace';
import { ARRIVE_VERBS, BRAND_BY_ID, CONDITIONALS, PASS_VERBS, PREPS, STRONG_BUY, TASK_VERBS, WEAK_BUY } from './lexicon';
import { cityAt } from './cities';
import { normalize, tokenize, type Tok } from './normalize';
import { parseReminder, storeAfterFrom } from './parser';
import type { CategoryId, Target } from './types';

/**
 * جملة فيها أكثر من مشوار: «اشتري خبز وأمر المغسلة»، «حليب من بنده وبنادول من النهدي». المحل المكتوب يخص اللي معه بس، وقبل كان ينحط على
 * كل الأغراض (الخبز من المغسلة). هنا نقسم الجملة، وكل جزء ينقرأ لحاله (`readReminders` في `reminderInput.ts`).
 *
 * ما نقسم إلا لما القسمة تغيّر المحل: «خبز وحليب من بنده» و«أمر على الصيدلية وأجيب بنادول» و«إذا مريت على جرير أشتري دفتر وقلم» جزء واحد.
 */

const set = (words: readonly string[]) => new Set(words.map(normalize));
/** «أمر المغسلة»، «أروح للبقالة»: مشوار لمحل */
const GO = set([...PASS_VERBS, ...ARRIVE_VERBS, 'نروح', 'بروح', 'روح', 'بمر', 'مر']);
const BUY = set([...STRONG_BUY, ...WEAK_BUY]);
const TASK = new Set([...set(TASK_VERBS)].filter((v) => !BUY.has(v)));
const IF = set(CONDITIONALS);
const PREP = set(PREPS);

type Kind = 'if' | 'go' | 'buy' | 'task' | 'item';
interface Chunk { toks: Tok[]; kind: Kind; place: Target | null; cats: CategoryId[] }

/** بدون الواو الملزوقة: «وأمر» ← «امر» */
const bare = (n: string) => (n.startsWith('و') && n.length > 2 ? n.slice(1) : n);
const verbKind = (n: string): Kind | null => (GO.has(n) ? 'go' : BUY.has(n) ? 'buy' : TASK.has(n) ? 'task' : null);

/** «إذا مريت على»، «لما أوصل»، «أول ما أوصل»: المحل لكل اللي بعده */
function ifAt(toks: Tok[], i: number): boolean {
  const n = toks[i].norm;
  if (!IF.has(n) && !IF.has(bare(n))) return false;
  const k = toks[i + 1]?.norm === 'ما' ? i + 2 : i + 1;
  return GO.has(toks[k]?.norm ?? '');
}

const textOf = (toks: Tok[]) => toks.map((t) => t.orig).join(' ');

/** المحل المكتوب في الجزء، مو المستنتج من الغرض */
function placeOf(text: string): Target | null {
  const p = parseReminder(text);
  if (p.target && !p.inferred) return p.target;
  const label = storeAfterFrom(text);
  return label ? { kind: 'brand', brandId: `name:${label}`, label } : null;
}

function chunksOf(toks: Tok[]): Chunk[] {
  const use = clothesUse(toks);
  const starts: { at: number; kind: Kind }[] = [];
  toks.forEach((t, i) => {
    if (ifAt(toks, i)) { starts.push({ at: i, kind: 'if' }); return; }
    const afterComma = i > 0 && /[،,؛;.]$/.test(toks[i - 1].orig);
    const alone = t.norm === 'و' && i + 1 < toks.length;
    const joined = t.norm.startsWith('و') && t.norm.length > 2;
    if (i > 0 && toks[i - 1].norm === 'و') return; // بدأ من الواو اللي قبله
    if (i > 0 && !afterComma && !alone && !joined) return;
    const n = alone ? toks[i + 1].norm : i > 0 ? bare(t.norm) : t.norm;
    starts.push({ at: i, kind: verbKind(n) ?? 'item' });
  });
  if (!starts.length || starts[0].at > 0) starts.unshift({ at: 0, kind: 'item' });
  return starts.map(({ at, kind }, k) => {
    const part = toks.slice(at, starts[k + 1]?.at ?? toks.length);
    // «ذكرني أمر المغسلة»: أول فعل في الجزء
    const first = kind === 'item' ? part.map((t) => verbKind(t.norm)).find(Boolean) ?? 'item' : kind;
    return { toks: part, kind: first, place: placeOf(textOf(part)), cats: categoriesOfToks(part, use) };
  });
}

/** أكل من محل واحد عادي: «دونات من دنكن وقهوة» */
const FOOD: CategoryId[] = ['restaurant', 'cafe', 'sweets', 'bakery'];
const placeCats = (t: Target): CategoryId[] => {
  if (t.kind === 'category') return t.categories;
  const b = t.kind === 'brand' ? BRAND_BY_ID[t.brandId] : undefined;
  return b ? b.kinds : [];
};
/** نعرف إن الغرض ما ينباع في هالمحل. `false` لو ما ندري */
function clash(items: CategoryId[], shop: CategoryId[]): boolean {
  if (!items.length || !shop.length || items.some((c) => shop.includes(c))) return false;
  return !(items.some((c) => FOOD.includes(c)) && shop.some((c) => FOOD.includes(c)));
}

/** أجزاء الجملة، كل جزء بمحله. جزء واحد = الجملة مثل ما هي */
export function splitErrands(raw: string): string[] {
  const chunks = chunksOf(tokenize(raw.trim()));
  if (chunks.length < 2) return [raw];
  const out: { toks: Tok[]; kind: Kind; place: Target | null; cats: CategoryId[]; items: boolean }[] = [];
  for (const [i, c] of chunks.entries()) {
    const cur = out[out.length - 1];
    if (cur && !startsNew(cur, c) && !ofNext(cur.place, chunks, i)) {
      cur.toks.push(...c.toks);
      cur.place ??= c.place;
      cur.cats = [...cur.cats, ...c.cats];
      cur.items = true;
      continue;
    }
    out.push({ ...c, toks: [...c.toks], items: c.kind !== 'go' });
  }
  return out.length < 2 ? [raw] : out.map((c) => textOf(c.toks).replace(/^و\s+/, '').replace(/^و(?=\S{2})/, (w) => (verbKind(bare(normalize(c.toks[0].norm))) || c.kind === 'item' ? '' : w)));
}

const cityIn = (toks: Tok[]) => toks.some((_, i) => cityAt(toks, i)?.sure);

/** خدمات ما يبيعها أي محل: «قهوة من ستاربكس وبنزين» */
const SERVICES: CategoryId[] = ['fuel', 'laundry', 'carWash', 'barber', 'atm', 'bank', 'carRepair', 'tires', 'tailor', 'hospital'];
/** أكيد مو من هالمحل. السوبرماركت باسمه («بنده») يبيع أشياء كثيرة، فما نفصل عنه إلا الخدمات */
function elsewhere(place: Target, cats: CategoryId[], with_: CategoryId[] = []): boolean {
  const kinds = placeCats(place);
  // «برجر من هرفي وبنادول»: مطعم ما نعرفه، ونعرفه من أكله
  if (!kinds.length && with_.length && with_.every((c) => FOOD.includes(c))) return cats.length > 0 && !cats.some((c) => FOOD.includes(c) || c === 'grocery');
  return clash(cats, kinds) && (place.kind === 'category' || !kinds.includes('grocery') || cats.every((c) => SERVICES.includes(c)));
}

/** محل يبيع شي واحد (مقهى، صيدلية). «لعبة ودفتر من جرير»: جرير يبيع أشياء كثيرة، فاللي قبله منه إلا الخدمات */
const narrow = (place: Target, before: CategoryId[]) =>
  placeCats(place).every((c) => FOOD.includes(c) || c === 'pharmacy') || (before.length > 0 && before.every((c) => SERVICES.includes(c)));

function startsNew(cur: { toks: Tok[]; kind: Kind; place: Target | null; cats: CategoryId[]; items: boolean }, c: Chunk): boolean {
  if (c.kind === 'if') return true;
  if (c.kind === 'go') return true;
  // «دايت ون بالزلفي وبروست الصفا بالباحة»: كل محل بمدينته
  if (cityIn(cur.toks) && cityIn(c.toks)) return true;
  // «لو مريت على بنده خبز وعلى النهدي بنادول»
  if (cur.kind === 'if' && cur.place && c.place && PREP.has(bare(c.toks[c.toks[0].norm === 'و' ? 1 : 0]?.norm ?? ''))) return true;
  if (cur.kind === 'if') return !!cur.place && !c.place && elsewhere(cur.place, c.cats);
  // «زبدة وقهوة من ستاربكس»: الزبدة مو منه. «خبز وحليب من بنده» كلها منه
  if (!cur.place) return !!c.place && (c.kind !== 'item' || (narrow(c.place, cur.cats) && elsewhere(c.place, cur.cats, c.cats)));
  if (c.place) return true;
  const wrong = clash(c.cats, placeCats(cur.place).length ? placeCats(cur.place) : cur.cats);
  if (c.kind === 'item') return elsewhere(cur.place, c.cats, cur.cats);
  // «أمر البنك وأسدد القرض»: المهمة في هالمحل. «خبز من بنده وأسدد الفاتورة»: مشوار ثاني
  if (c.kind === 'task' && !c.cats.length) return cur.items;
  return wrong;
}

/** «حليب من بنده وبنادول وفيتامين من النهدي»: البنادول للمحل اللي بعده، لو ما ينباع في اللي قبله */
function ofNext(before: Target | null, chunks: Chunk[], i: number): boolean {
  if (!before || chunks[i].kind !== 'item' || chunks[i].place) return false;
  const rest = chunks.slice(i + 1);
  const end = rest.findIndex((c) => c.place || c.kind !== 'item');
  const next = end < 0 || rest[end].kind !== 'item' ? null : rest[end].place;
  return !!next && clash(chunks[i].cats, placeCats(before)) && !clash(chunks[i].cats, placeCats(next));
}

/** «أمر على الصيدلية»: كلها مشوار لمحل بدون غرض */
export function onlyGoing(title: string): boolean {
  const toks = tokenize(title);
  return toks.length > 0 && toks.every((t) => GO.has(bare(t.norm)) || GO.has(t.norm) || PREP.has(t.norm));
}
