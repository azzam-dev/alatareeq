// منسوخ من src/core/googlePlaces.ts بـ npm run functions. لا تعدّله هنا
import { isGroceryName } from './groceryName.ts';
import { inTile, TILE_SEARCH_RADIUS_M, tileCenter, type TilePlace } from './placeTiles.ts';
import type { CategoryId } from './types.ts';

/**
 * أماكن Google Places (New) بنفس مربعات TomTom (`placeTiles.ts`). الفروق من توثيق Google (٢٣ سبتمبر ٢٠٢٦):
 * - Nearby Search يرجّع ٢٠ نتيجة بالكثير وبدون صفحات. قرار صاحب المشروع (٢٤ ديسمبر ٢٠٢٦): طلب واحد لكل مربع فيه كل الفئات،
 *   ولو وصل الـ٢٠ طلب ثاني بالكثير لأكثر فئة يستخدمها المستخدم (`extraCategory`)، والناقص من الباقي مقبول.
 * - شروط Google: بيانات المكان ما تنحفظ أكثر من ٣٠ يوم، ورقم المكان مستثنى.
 * - المجاني ٥٠٠٠ طلب Nearby Search Pro بالشهر، وبعدها ٣٢ دولار لكل ألف.
 * - الحسابات السعودية لازم عن طريق موزّع معتمد. صاحب المشروع قرر (٨ ديسمبر ٢٠٢٦) ينتقل لـ Google بمفتاح التجربة (١٠٠ طلب باليوم)
 *   لين يجيه مفتاح رسمي، وعارف إن شروط مفتاح التجربة تمنع الاستخدام الفعلي.
 * - قاعدة صاحب المشروع «أي شك ما يطلع»: المكان اللي حالته غير «شغال» (أو بدون حالة) ما يطلع. «ممكن مغلق» اللي يطلع في تطبيق
 *   Google Maps ما يوصل للمطوّرين (مو من قيم `businessStatus`).
 */

export type PlacesProvider = 'tomtom' | 'google';

/** حد Google للنتائج في الطلب الواحد */
export const GOOGLE_MAX_RESULTS = 20;
/** أقصى مدة حفظ لبيانات المكان حسب شروط Google */
export const GOOGLE_TTL_DAYS = 30;
/** طلبات الشهر: تحت المجاني (٥٠٠٠) بهامش، ويساوي حد يومي ١٦٠ × ٣٠ في Google Cloud */
export const GOOGLE_MONTHLY_BUDGET = 4800;
/** حد Google لأنواع `includedTypes` في الطلب الواحد */
export const GOOGLE_MAX_TYPES = 50;
/**
 * حقول الرد، وكلها من فئة Pro. أي حقل من فئة Enterprise (مثل التقييم أو ساعات الدوام) يغلّي كل الطلب
 * ومجانيه ١٠٠٠ بس، فلا تضيف حقل بدون ما تتأكد من فئته في توثيق Nearby Search.
 */
export const GOOGLE_FIELD_MASK = 'places.id,places.displayName,places.location,places.types,places.addressComponents,places.businessStatus';

/**
 * أنواع Google لكل فئة (Table A في توثيق Place Types). `null` = ما لها نوع عند Google
 * (راجعنا القائمة ٢٦ ديسمبر ٢٠٢٦، آخر تحديث لها ١٦ ديسمبر): وين تنبه بدالها في `placeSource.ts`.
 */
export const GOOGLE_TYPES: Record<CategoryId, string[] | null> = {
  pharmacy: ['pharmacy', 'drugstore'],
  grocery: ['grocery_store', 'supermarket', 'hypermarket', 'discount_supermarket', 'convenience_store', 'market'],
  bookstore: ['book_store'],
  fuel: ['gas_station'],
  laundry: ['laundry'],
  charging: ['electric_vehicle_charging_station'],
  toys: ['toy_store'],
  electronics: ['electronics_store'],
  mobile: ['cell_phone_store'],
  clothes: ['clothing_store', 'womens_clothing_store'],
  shoes: ['shoe_store'],
  perfume: null,
  jewelry: ['jewelry_store'],
  florist: ['florist'],
  gifts: ['gift_shop'],
  houseware: ['home_goods_store'],
  furniture: ['furniture_store'],
  hardware: ['hardware_store', 'home_improvement_store'],
  sports: ['sporting_goods_store', 'sportswear_store'],
  pets: ['pet_store'],
  bakery: ['bakery'],
  sweets: ['candy_store', 'confectionery', 'dessert_shop', 'chocolate_shop', 'pastry_shop'],
  cafe: ['cafe', 'coffee_shop'],
  restaurant: ['restaurant'],
  atm: ['atm'],
  bank: ['bank'],
  clinic: ['doctor', 'medical_clinic', 'medical_center', 'dentist', 'dental_clinic'],
  hospital: ['hospital', 'general_hospital'],
  optician: null,
  barber: ['barber_shop', 'hair_salon'],
  beauty: ['beauty_salon', 'nail_salon'],
  carWash: ['car_wash'],
  carParts: ['auto_parts_store'],
  carRepair: ['car_repair'],
  post: ['post_office'],
  tailor: ['tailor'],
  butcher: ['butcher_shop'],
  mall: ['shopping_mall'],
  gym: ['gym', 'fitness_center'],
  // فئات TomTom الجديدة: أغلبها ما لها نوع عند Google. `null` هنا لأن السيرفر ينسأل عن الفئة المربوطة فيها (`placeSource.ts`)
  produce: null,
  spices: null,
  fish: null,
  carpets: null,
  curtains: null,
  lighting: null,
  paint: null,
  building: ['building_materials_store'],
  garden: ['garden_center'],
  kitchens: null,
  cosmetics: ['cosmetics_store'],
  bags: null,
  print: null,
  medicalSupplies: null,
  tires: ['tire_shop'],
  carRental: ['car_rental'],
  vet: ['veterinary_care'],
};

/** فئاتنا لمكان من أنواعه عند Google. هايبر فيه صيدلية يطلع للاثنين، والأنواع العامة («store») ما تطابق شي */
export function categoriesOfTypes(types: string[]): CategoryId[] {
  return (Object.entries(GOOGLE_TYPES) as [CategoryId, string[] | null][])
    .filter(([, list]) => list?.some((t) => types.includes(t)))
    .map(([id]) => id);
}

/** فئات المكان من أنواعه، والبقالة من اسمه كمان (`groceryName.ts`) */
function categoriesOf(types: string[], name: string): CategoryId[] {
  const list = categoriesOfTypes(types);
  return !list.includes('grocery') && isGroceryName(name) ? [...list, 'grocery'] : list;
}

/**
 * نوع غلط نسأل عنه مع الفئة، ومن رده ما ناخذ إلا اللي اسمه يقول إنه منها: بقالات نوعها «مول». في نفس الطلب، فما يزيد طلب.
 * «مكتب شركة» و«مستودع» لا: أغلبها موزعين، وتاخذ من الـ٢٠ نتيجة.
 */
const MISTYPED: Partial<Record<CategoryId, string[]>> = { grocery: ['shopping_mall'] };

/** أنواع Google لسؤال عن فئات (بدون تكرار). `exact` = أنواع الفئة نفسها بس (الطلب الثاني لمنطقة مزحومة) */
export function googleTypesFor(categories: CategoryId[], exact = false): string[] {
  return [...new Set(categories.flatMap((c) => [...(GOOGLE_TYPES[c] ?? []), ...(exact ? [] : MISTYPED[c] ?? [])]))];
}

/** الفئات مجموعات بحيث أنواعها ٥٠ بالكثير لكل سؤال، والفئة اللي ما لها نوع تنشال */
export function combineGoogleCategories(categories: CategoryId[]): CategoryId[][] {
  const groups: CategoryId[][] = [];
  let cur: CategoryId[] = [];
  for (const c of categories) {
    if (!GOOGLE_TYPES[c]) continue;
    if (cur.length && googleTypesFor([...cur, c]).length > GOOGLE_MAX_TYPES) {
      groups.push(cur);
      cur = [];
    }
    cur.push(c);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

export interface SearchCircle {
  lat: number;
  lon: number;
  radiusM: number;
}

/** دائرة البحث للمربع: حول وسطه وتغطي زواياه */
export function searchCircle(tile: string): SearchCircle {
  return { ...tileCenter(tile), radiusM: TILE_SEARCH_RADIUS_M };
}

/**
 * الطلب الثاني (والأخير) للمربع: لو الطلب المشترك وصل حد الـ٢٠، أكثر فئة يستخدمها المستخدم (أول `group`، التطبيق يرتبها).
 * فئة وحدة وصلت الحد: نفس الطلب بيرجع نفس النتيجة، فما نعيده.
 */
export function extraCategory(group: CategoryId[], results: number): CategoryId | null {
  return results >= GOOGLE_MAX_RESULTS && group.length > 1 ? group[0] : null;
}

/** مكان مثل ما يرجّعه Nearby Search بحقول `GOOGLE_FIELD_MASK` */
export interface GooglePlace {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
  types?: string[];
  addressComponents?: { longText?: string; types?: string[] }[];
  /** OPERATIONAL، CLOSED_TEMPORARILY، CLOSED_PERMANENTLY، FUTURE_OPENING */
  businessStatus?: string;
}

/** الحي من العنوان («العليا»)، مثل `municipalitySubdivision` عند TomTom */
const BRANCH_TYPES = ['neighborhood', 'sublocality_level_1', 'sublocality', 'route'];

function branchOf(p: GooglePlace): string | undefined {
  for (const type of BRANCH_TYPES) {
    const c = p.addressComponents?.find((x) => x.types?.includes(type) && x.longText);
    if (c) return c.longText;
  }
  return undefined;
}

/**
 * نتائج أسئلة Google لمربع ← أماكن كل فئة مطلوبة: اللي داخل المربع بس (الدائرة تطلع برّاه)، وبدون تكرار لو نفس المكان
 * رجع من الطلبين، وكل فئة مطلوبة لها قائمة ولو فاضية عشان المربع ينحفظ «ما فيه» وما ينسأل عنه مرة ثانية.
 */
export function googleToTile(results: GooglePlace[], tile: string, categories: CategoryId[]): Map<CategoryId, TilePlace[]> {
  const out = new Map<CategoryId, TilePlace[]>(categories.map((c) => [c, []]));
  const seen = new Set<string>();
  for (const p of results) {
    const name = p.displayName?.text?.trim();
    const lat = p.location?.latitude;
    const lon = p.location?.longitude;
    if (!p.id || !name || lat === undefined || lon === undefined) continue;
    // أي شك ما يطلع: مغلق مؤقتًا أو نهائيًا أو بيفتح بعدين، أو Google ما عطانا حالته
    if (p.businessStatus !== 'OPERATIONAL') continue;
    if (seen.has(p.id) || !inTile(tile, lat, lon)) continue;
    seen.add(p.id);
    const branch = branchOf(p);
    for (const category of categoriesOf(p.types ?? [], name)) {
      out.get(category)?.push({ id: `gp:${p.id}`, name, lat, lon, branch, category });
    }
  }
  return out;
}

/** فرع براند من البحث بالاسم (Text Search) */
export interface BrandPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  branch?: string;
  categories: CategoryId[];
}

/** نتائج البحث بالاسم ← فروع، بنفس قاعدة «أي شك ما يطلع». المطابقة بالاسم في التطبيق (`brandMatch.ts`) */
export function googleToBrand(results: GooglePlace[]): BrandPlace[] {
  const out: BrandPlace[] = [];
  for (const p of results) {
    const name = p.displayName?.text?.trim();
    const lat = p.location?.latitude;
    const lon = p.location?.longitude;
    if (!p.id || !name || lat === undefined || lon === undefined || p.businessStatus !== 'OPERATIONAL') continue;
    if (out.some((x) => x.id === `gp:${p.id}`)) continue;
    out.push({ id: `gp:${p.id}`, name, lat, lon, branch: branchOf(p), categories: categoriesOf(p.types ?? [], name) });
  }
  return out;
}
