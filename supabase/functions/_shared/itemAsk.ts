// منسوخ من src/core/itemAsk.ts بـ npm run functions. لا تعدّله هنا
import { itemKey, normalize, tokenize } from './normalize.ts';
import type { CategoryId } from './types.ts';

/**
 * الغرض اللي ما يعرفه القاموس نسأل عنه Claude Haiku عن طريق سيرفرنا (قرار صاحب المشروع ١ يناير ٢٠٢٧: «باخلّي القاموس موجود، والكلمات اللي
 * ما يعرفها يكون هايكيو نفسه يضبطها»). القاموس أول دايم، وهذا يشتغل قبل سؤال «من وين؟» بس. أي شي يتعطل (النت، السيرفر، الرصيد، الحد) ← السؤال مثل أول.
 * هنا الجزء المشترك بين الجوال ودالة `item-place`: وش ينرسل، ووش ينقبل من الرد. بدون استيراد القاموس، لأن الملف ينسخ للسيرفر.
 */

/** أنواع المحلات اللي يختار منها، ووصفها له. كل نوع لازم يكون له أماكن (`placeSource.ts`) */
export const ASK_SHOPS = {
  grocery: 'supermarket: food, drinks, fruit, vegetables, cleaning, tissues, baby and personal basics',
  pharmacy: 'medicine, vitamins, skin and hair care, baby care, medical supplies',
  bookstore: 'stationery, school and office supplies, books, printing',
  houseware: 'kitchenware, home organisers, small household goods',
  hardware: 'tools, plumbing, electrical, lighting, paint, bathroom fittings',
  building: 'cement, tiles, wood, bulk building materials',
  electronics: 'home appliances, computers, screens, cameras',
  mobile: 'phones, chargers, phone accessories',
  clothes: 'clothes',
  shoes: 'shoes',
  cosmetics: 'makeup, beauty products',
  jewelry: 'gold, jewellery',
  toys: 'toys, video games',
  gifts: 'gifts, gift wrapping, party supplies',
  florist: 'cut flowers, bouquets',
  furniture: 'furniture, mattresses',
  sports: 'sports, camping and fishing gear, protein supplements',
  pets: 'pet food and supplies',
  garden: 'plants, soil, gardening',
  carParts: 'car parts, oils, car accessories',
  tires: 'tyres',
  bakery: 'bread, pastries',
  sweets: 'cakes, sweets, chocolate shops',
  cafe: 'coffee and drinks to go, coffee beans',
  restaurant: 'cooked meals',
  butcher: 'fresh meat',
  spices: 'spices, herbs, incense (attar shop)',
  tailor: 'fabric, sewing, tailoring',
  fuel: 'petrol',
} as const satisfies Partial<Record<CategoryId, string>>;

export type AskShop = keyof typeof ASK_SHOPS;
export const isAskShop = (v: unknown): v is AskShop => typeof v === 'string' && Object.hasOwn(ASK_SHOPS, v);

/** بالطلب الواحد. الباقي ينسأل عنه «من وين؟» */
export const ASK_MAX = 5;
const MAX_CHARS = 40;
const MAX_WORDS = 5;

/** كلام عن ناس مو عن غرض: ما يطلع من الجوال */
const PEOPLE = new Set((
  'امي ابوي ابي يمه يبه زوجي زوجتي مرتي رجلي ولدي بنتي عيالي اولادي بناتي اخوي اخي اختي خواتي اخواني جدي جدتي عمي عمتي خالي خالتي حبيبتي حبيبي صديقي صديقتي خويي جاري جارتي مديري '
  + 'خادمتي الشغاله السواق دكتور دكتوره الدكتور الدكتوره استاذ استاذه حي شارع عماره شقه رقم جوالي ايميلي حسابي'
).split(' '));

/**
 * الكلمة اللي تنرسل بدل الغرض كله، أو `null` لو ما تنرسل أبد: رقم جوال، أو رابط، أو إيميل، أو كلام طويل، أو عن ناس.
 * «زعبوط لسارة» ← «زعبوط». `known`: كلمة في القاموس، فـ«لحم» و«ليمون» مو «لـ» وبعدها اسم.
 */
export function toSend(title: string, known: (norm: string) => boolean): string | null {
  const words: string[] = [];
  for (const { orig, norm } of tokenize(title)) {
    if (PEOPLE.has(norm) || PEOPLE.has(norm.replace(/^(و|ل|ال)/, ''))) return null;
    if (words.length && /^ل[^ل]../.test(norm) && !known(norm)) break;
    words.push(orig);
  }
  return readWord(words.join(' '));
}

/** نفس الشروط في السيرفر: طلب من برا التطبيق ما يعدي فيه كلام طويل */
export function readWord(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 200) return null;
  const word = normalize(v).replace(/\s+/g, ' ').replace(/[.،\-–_]+$/, '').trim();
  const letters = word.replace(/[^ء-يa-z]/g, '');
  if (word.length > MAX_CHARS || letters.length < 2 || word.split(' ').length > MAX_WORDS) return null;
  // حروف وأرقام قصيرة وفواصل المقاسات بس: لا رابط ولا إيميل ولا رقم جوال
  if (!/^[ء-يa-z0-9 %+\-./×*]+$/.test(word) || /\d{4}|\d[\d .\-]{5}\d|www|http|\.(com|net|sa)\b/.test(word)) return null;
  return word;
}

/** مفتاحها في القاموس اللي يكبر (جدول `item_words`) */
export const askKey = (word: string) => itemKey(word);

/**
 * `item`: عرف محله، فينضاف بدون سؤال. `store`: اسم محل، فنسأله «اسم محل؟». `unclear`: نسأل «من وين؟» و`shops` أول الأزرار.
 */
export interface AskAnswer { kind: 'item' | 'store' | 'unclear'; shops: AskShop[] }

/** جواب غرض واحد، من السيرفر أو المحفوظ في الجوال. أي شي غريب `null` */
export function readAnswer(v: unknown): AskAnswer | null {
  const o = v as { kind?: unknown; shops?: unknown } | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.shops)) return null;
  const shops = [...new Set(o.shops.filter(isAskShop))].slice(0, 2);
  if (o.kind === 'store') return { kind: 'store', shops: [] };
  if (o.kind === 'item' && shops.length) return { kind: 'item', shops };
  return o.kind === 'item' || o.kind === 'unclear' ? { kind: 'unclear', shops } : null;
}
