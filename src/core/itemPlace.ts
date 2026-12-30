import {
  CLOTHES_TO_BUY, COVERED_DEVICES, COVER_WORDS, ITEM_CATEGORIES, OWN_CLOTHES, STRONG_BUY, WASH_WORDS, WEAK_BUY,
} from './lexicon';
import { itemForms, namedProduct } from './itemSpelling';
import { stems, type Tok } from './normalize';
import type { CategoryId } from './types';

/**
 * الغرض ← فئات محله، مع الكلام حوله لما الكلمة لها محلين (قواعد بس، بدون ذكاء اصطناعي):
 * - «ابي اشتري ثوب» ملابس، و«اغسل الثوب» و«اجيب ثيابي» مغسلة. بدون أي علامة («ثوب» لحالها) تبقى مغسلة مثل أول.
 * - «كفر جوال» جوالات، و«كفرات» كفرات سيارة.
 */

/** بأي كتابة: «شوكلاطه» تطابق «شوكولاته» */
const hit = (t: string, words: readonly string[]) => itemForms(t).some((s) => words.includes(s));
const toBuy = (t: string) => CLOTHES_TO_BUY.find(([words]) => hit(t, words))?.[1];
/** كلمة تبدأ غرض جديد بواو («خبز وثوب») */
const joined = (t: string) => /^و/.test(t) && t.length > 3 && t !== 'وايت';

/** كلمتين معناهم غير معنى كل وحدة لحالها: «زيت السيارة» مو زيت طبخ. مطبّعة وبدون «ال»، والثانية ممكن تكون «للسيارة» */
const PHRASES: [string[], string[], CategoryId[]][] = [
  [['غيار', 'تغيير', 'اغير', 'ابدل'], ['زيت'], ['carRepair', 'carParts']],
  [['زيت', 'موي', 'مويه', 'ماء', 'بطاريه', 'لمبه', 'فلتر', 'قطع'], ['سياره', 'سيارتي', 'محرك', 'رديتر', 'مكينه', 'موتور', 'غيار', 'زيت'], ['carParts']],
  [['غسيل', 'غسل', 'اغسل', 'نغسل', 'بغسل', 'تغسيل'], ['سياره', 'سيارتي', 'موتر'], ['carWash']],
  [['اصلح', 'تصليح', 'اصلاح', 'صيانه', 'شاشه', 'بطاريه'], ['جوال', 'جوالي', 'ايفون'], ['mobile', 'electronics']],
  [['موس', 'امواس', 'مكينه', 'شفرات', 'كريم', 'معجون', 'رغوه'], ['حلاقه'], ['pharmacy', 'grocery']],
  [['رمل', 'اكل', 'طعام', 'علف', 'قفص', 'طوق'], ['قطط', 'قطوه', 'قطه', 'كلاب', 'كلب', 'طيور', 'عصافير'], ['pets']],
  [['اخيط', 'خياطه', 'تفصيل', 'افصل', 'تقصير'], ['ثوب', 'ثياب', 'ثوبي', 'عبايه', 'فستان', 'بنطلون'], ['tailor']],
  [['كوي', 'غسيل', 'تغسيل'], ['ثوب', 'ثياب', 'ثيابي', 'ثوبي', 'ملابس', 'ملابسي', 'بدله', 'شماغ', 'بشت', 'سجاد', 'بطانيه', 'بطانيات'], ['laundry']],
  [['اطبع', 'طباعه', 'انسخ'], ['ورق', 'اوراق', 'ملف', 'ملفات', 'صور', 'صوره', 'بحث', 'هويه'], ['print', 'bookstore']],
  [['رز'], ['بخاري', 'مندي', 'مظبي', 'زربيان'], ['restaurant']],
  [['ايس'], ['كريم'], ['grocery']],
  [['حلا'], ['قهوه'], ['sweets']],
  [['حبر'], ['طابعه'], ['bookstore', 'electronics']],
  // كلمتين غرض واحد، وكل وحدة لحالها ما تكفي أو معناها ثاني
  [['بطاريات'], ['سياره', 'سيارات', 'سيارتي'], ['carParts']],
  [['كلوركس', 'كومفورت', 'صابون'], ['الوان', 'ملابس', 'مواعين', 'صحون'], ['grocery']],
  [['مكعبات'], ['ماجي', 'مرقه'], ['grocery']],
  [['اندومي', 'نودلز'], ['دجاج', 'خضار', 'كاري', 'لحم', 'روبيان'], ['grocery']],
  [['حجر', 'احجار'], ['ريموت', 'بطاريه', 'بطاريات', 'ساعه'], ['grocery']],
  [['كيس', 'اكياس'], ['زباله', 'نفايات', 'قمامه'], ['grocery']],
  [['رول', 'ورق'], ['مطبخ', 'حمام', 'تواليت', 'قصدير', 'عنب'], ['grocery']],
  [['صحون', 'كاسات', 'اكواب', 'ملاعق', 'كوب', 'صحن'], ['ورق', 'ورقيه', 'بلاستيك'], ['grocery']],
  [['ورق'], ['غار'], ['grocery', 'spices']],
  [['حب'], ['شمسي', 'قرع'], ['grocery']],
  [['عين'], ['جمل'], ['grocery']],
  [['بوب'], ['كورن'], ['grocery']],
  [['كورن'], ['فليكس', 'فلكس'], ['grocery']],
  [['هوت'], ['دوق', 'دوج', 'دوغ'], ['grocery']],
  [['كب', 'تشيز'], ['كيك'], ['sweets']],
  [['فلات'], ['وايت'], ['cafe']],
  [['كولد'], ['برو'], ['cafe']],
  [['سبانش', 'ايس'], ['لاتيه'], ['cafe']],
  [['خيط', 'اعواد', 'عود'], ['اسنان', 'سنان', 'قطن'], ['pharmacy', 'grocery']],
  [['جهاز', 'شرايط', 'شريط'], ['ضغط', 'سكر', 'سكري'], ['pharmacy']],
  [['ابر', 'ابره'], ['انسولين'], ['pharmacy']],
  [['لاصق', 'حمايه'], ['شاشه', 'جوال', 'جوالي'], ['mobile', 'electronics']],
  [['انبوبه', 'اسطوانه', 'دبه'], ['غاز'], []],
];
const MEDICINE = ['دوا', 'دواء', 'علاج', 'ادويه', 'ابره', 'ابر', 'حبوب'];
const ILLNESS = ['سكر', 'ضغط', 'كحه', 'زكام', 'حساسيه', 'قلب', 'معده', 'سكري'];

/** الكلمتين غرض واحد: فئات محله. `null` = كل كلمة لحالها */
export function pairPlace(a: string, b: string): CategoryId[] | null {
  if (!b || joined(b)) return null;
  const second = [...itemForms(b), b.replace(/^ل(?=...)/, '')];
  const is = (list: readonly string[]) => second.some((s) => list.includes(s));
  if (hit(a, MEDICINE) && is(ILLNESS)) return ['pharmacy'];
  return PHRASES.find(([x, y]) => hit(a, x) && is(y))?.[2] ?? null;
}

/** الملابس في الجملة ← ينغسل ولا ينشرى. تنحسب من الجملة كاملة، لأن الغرض لحاله («ثوب») يضيع منه الفعل */
export type ClothesUse = Map<string, 'buy' | 'wash'>;

export function clothesUse(toks: Tok[]): ClothesUse {
  const out: ClothesUse = new Map();
  let verb: 'strong' | 'weak' | 'wash' | null = null;
  toks.forEach(({ norm: t }, i) => {
    if (hit(t, WASH_WORDS)) verb = 'wash';
    else if (hit(t, STRONG_BUY)) verb = 'strong';
    // «ابي اغسل ثوب» و«ابي اشتري»: «ابي» ما تغيّر فعل جا بعدها، بس تبدأ وحدة جديدة
    else if (hit(t, WEAK_BUY)) verb = 'weak';
    if (!toBuy(t)) return;
    // «ثوب يبي له غسيل»: المغسلة بعد الكلمة وقبل الغرض الثاني
    let washAfter = false;
    for (let k = i + 1; k < toks.length && k <= i + 4 && !joined(toks[k].norm); k++) washAfter ||= hit(toks[k].norm, [...WASH_WORDS, 'مغاسل']) || /^لل(غسيل|كوي|مغسله)$/.test(toks[k].norm);
    const own = hit(t, OWN_CLOTHES) || /^[وبلف]?ال/.test(t);
    const use = washAfter || verb === 'wash' || !verb || (verb === 'weak' && own) ? 'wash' : 'buy';
    for (const s of stems(t)) if (!out.has(s)) out.set(s, use);
  });
  return out;
}

/**
 * فئات الأغراض في الكلمات، بترتيبها. `use` من `clothesUse` على الجملة كاملة. `both`: ما نعرف الفعل (اقتراحات المحرر)، فنعطي
 * المغسلة والملابس مع بعض.
 */
export function categoriesOfToks(toks: Tok[], use: ClothesUse | 'both'): CategoryId[] {
  const cats: CategoryId[] = [];
  const add = (list: CategoryId[]) => { for (const c of list) if (!cats.includes(c)) cats.push(c); };
  let skip = -1;
  toks.forEach(({ norm: t }, i) => {
    if (i === skip) return;
    const pair = pairPlace(t, toks[i + 1]?.norm ?? '');
    if (pair) { add(pair); skip = i + 1; return; }
    if (hit(t, COVER_WORDS)) {
      const next = toks.slice(i + 1, i + 3).map((x) => x.norm);
      const end = next.findIndex(joined);
      if ((end < 0 ? next : next.slice(0, end)).some((n) => hit(n, COVERED_DEVICES) || COVERED_DEVICES.includes(n.replace(/^ل/, '')))) {
        add(['mobile', 'electronics']);
        return;
      }
    }
    const buy = toBuy(t);
    if (buy && use !== 'both' && stems(t).some((s) => use.get(s) === 'buy')) { add(buy); return; }
    for (const [words, cs] of ITEM_CATEGORIES) if (hit(t, words)) add(cs);
    if (buy && use === 'both') add(buy);
  });
  // «تويكس» لحالها. مع غرض نعرفه، محل الغرض يكفي
  return cats.length ? cats : [...(namedProduct(toks.map((t) => t.norm)) ?? [])];
}

/** غرض يعرفه القاموس، حتى لو ما له محل */
export function isItemWord(t: string): boolean {
  return ITEM_CATEGORIES.some(([words]) => hit(t, words));
}
