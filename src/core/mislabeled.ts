import { normalize } from './normalize';
import type { CategoryId } from './types';

/**
 * Google يصنّف بعض المحلات غلط: محل ورد أو عود أو مفروشات أو قطع سيارات أو مواد بناء نوعه «بقالة»، ومغسلة سيارات نوعها «مغسلة»، وبنشر نوعه «محطة وقود»، فكان الخبز يودّي لمحل ورد (طلب
 * صاحب المشروع ٢٧ ديسمبر ٢٠٢٦). نشوف اسم المحل: كلمات كاملة بس («سعود» و«العويس» ما فيها «عود»)، والشك يبقى.
 * يشيل النوع الغلط بس: نفس المحل يطلع لـ«ورد»، ولو كتب المستخدم اسمه. ومحلات الحلويات والقهوة والعطارة تروح لنوعها (`rightCategory`).
 */

/** «للورود» و«والورد» ← الكلمة. «الورود» لحالها حي في الرياض («الورود فوود»)، و«العود» اسم حي وعايلة، فما يكفون. «دهليز الزهور» تكفي، و«الزهور» لحالها لا */
const FLOWERS = /^(و?(لل?)?(ورد|ورده|ورود|زهور)|و?الورد|و?للزهور|flowers?|florist|fleurs)$/;
const PERFUME = /^(و?(لل?)?(عود|عطور|بخور)|و?العطور|و?البخور|perfu[a-z]*)$/;
const FURNITURE = /^(و?(لل?|ال)?(مفروشات|اثاث|موبيليا)|furniture)$/;
const CLOTHES = /^(و?(لل?|ال)?(عبايات|عبايه))$/;
const CARS = /^(و?(لل?|بال|ال)?(سيارات|سياره)|carwash)$/;
/** محل سجاد أو مغسلة سجاد ما تغسل ثوب، إلا لو اسمه يقول ملابس: «غسيل وصيانة السجاد الفاخر» انعرض لـ«ثوبي» في «رايح لوجهة» */
const CARPETS = /^(و?(لل?|ال)?(سجاد|موكيت)|carpets?)$/;
const WASHES_CLOTHES = /^(و?(لل?|ال)?(ملابس|ثياب|ثوب|بطانيات|بطاطين)|laundry|clothes|garments?|dry)$/;

/** «بنشر» و«زينة سيارات» و«تغيير بطاريات» نوعها عند Google «محطة وقود»، و«أعبي السيارة» راح لها */
const CAR_SHOP = /^(و?(لل?|ال)?(بنشر|بناشر|كفرات|بطاريات|زيت|زيوت|زينه|سطحه|صيانه|ورشه|ديزل|غيار)|tires?|tyres?|batteries|oils)$/;
const STATION = /^(و?(لل?|ال)?(محطه|محطات|وقود|بنزين|محروقات)|gas|station|petrol|fuel)$/;
const SWEETS = /^(و?(لل?|ال)?(حلويات|سكاكر|كيك|شوكولاته|شوكولا|كنافه|بقلاوه)|sweets?|chocolates?|cakes?|pastry|candy)$/;
/** صيدلية بيطرية وطب شعبي ما تبيع بنادول */
const NOT_PHARMACY = /^(و?(لل?|ال)?(بيطريه|بيطري|بيطره|شعبي|حيوانات)|vet|veterinary)$/;
const NOT_BOOKS = /^(و?(لل?|ال)?(ستائر|ستاير|ورشه|ديزل|محامص|محمصه)|coffee)$/;

/** اسم يقول إنه بقالة في أي مكان منه يكفي: «تموينات ورد التوفير» */
const GROCERY = /^(و?(لل?|ال)?(بقاله|بقالات|بقالا|تموينات|تموين|سوبرماركت|سوبر|ماركت|هايبر|غذاييه|غذاءيه|خضار|خضروات|فواكه|فواكة|مخابز|غذاء)|bakala|grocery|supermarket|hypermarket|minimarket|market|mart|foods?)$/;
/** «عسل عرش الزهور» محل عسل مو ورد */
const HONEY = /^(و?(لل?|ال)?عسل)$/;
/** «الخزف السعودي»: بلاط وأدوات صحية */
const BUILDING = /مواد ?(ال)?بناء|(^| )(ال)?(خزف|سيراميك)( |$)|\bceramics?\b/;
/** «أسواق» تحمي الجزء اللي هي فيه بس: «مركز خالد للعود، أسواق طيبة» محل عود، و«أسواق ورد الياسمين» بقالة */
const MARKET = /^(و?(لل?|ال)?(اسواق|سوق))$/;

/**
 * «عدد وأدوات» عند Google (`home_improvement_store`) أغلبها أثاث ومفارش ومطابخ: من ١٣٥ محل محفوظ حول الرياض والزلفي وبريدة ٦ بس تبيع عدد، و٥ إنارة،
 * و«حوض مغسلة» نبّه عند محل مفارش. فهالنوع بالعكس: ما يطلع إلا اللي اسمه يقول إنه عدد أو سباكة أو كهرباء. تنبيه عند محل غلط أسوأ من ولا تنبيه.
 */
const HARDWARE = /سباك|خردوات|مواد ?(ال)?بناء|(^| )(ال)?ساكو( |$)|(ادوات|مواد) (ال)?(صحيه|كهربا|سباكه|بناء|صناعيه)|(^| )و?(لل?|ال)?(عدد|كهرباء|كهربا|كهربائيات|كهرباييات|مفاتيح|اقفال|مسامير|براغي|مواسير|مضخات|كيابل|اخشاب|خشب|دهانات|بويات|حدايد|هاردوير|بلوم|جوتن)( |$)|\b(hardware|tools?|saco|plumbing|electricals?|building materials?|paints?|locks?|yale|jotun)\b/;
/** «أدوات» لحالها تكفي، إلا لو بعدها شي ثاني: «أدوات المائدة»، «أدوات مكتبية» */
const TOOLS = /(^| )و?(لل?|ال)?ادوات(?! (ال)?(منزليه|مايده|مطبخ|طبخ|مطاعم|مكتبيه|مدرسيه|تجميل|رياضيه|طبيه|قهوه|حلاقه|زينه|رحلات|خياطه))( |$)/;
const APPLIANCES = /(اجهزه|جهاز) (ال)?(كهرباييه|كهربائيه|منزليه)|appliances?/;
const LIGHTING = /(^| )و?(لل?|ال)?(اناره|اضاءه|اضاء|لايت|ثريات|ثريا|نجف)( |$)|\blight(s|ing)?\b/;

function hardwareKind(name: string): CategoryId | null {
  const text = wordsOf(name).join(' ');
  if ((HARDWARE.test(text) || TOOLS.test(text)) && !(APPLIANCES.test(text) && !/سباك|(^| )(ال)?(عدد|ساكو)( |$)/.test(text))) return 'hardware';
  return LIGHTING.test(text) ? 'lighting' : null;
}

const OTHER_KIND = [FLOWERS, PERFUME, FURNITURE, CLOTHES, CARS];

const wordsOf = (s: string) => normalize(s).split(/[^0-9a-z؀-ۿ]+/).filter(Boolean);

const partsOf = (name: string) => name.split(/[،,|]|\s[-–—]\s/).map(wordsOf);

/** المحل نوعه عند Google `category`، واسمه يقول إنه شي ثاني */
export function isMislabeled(name: string, category: CategoryId): boolean {
  const all = wordsOf(name);
  if (category === 'hardware') return hardwareKind(name) === null;
  if (category === 'laundry') {
    if (all.some((w) => CARS.test(w)) || /\bcar wash\b/.test(all.join(' '))) return true;
    return all.some((w) => CARPETS.test(w)) && !all.some((w) => WASHES_CLOTHES.test(w));
  }
  if (category === 'fuel') return all.some((w) => CAR_SHOP.test(w)) && !all.some((w) => STATION.test(w));
  if (category === 'pharmacy') return all.some((w) => NOT_PHARMACY.test(w));
  if (category === 'bookstore') return all.some((w) => NOT_BOOKS.test(w) || CLOTHES.test(w));
  if (category === 'sweets') return all.some((w) => FLOWERS.test(w)) && !all.some((w) => SWEETS.test(w));
  if (category !== 'grocery' || all.some((w) => GROCERY.test(w) || HONEY.test(w))) return false;
  return partsOf(name).some((part) =>
    !part.some((w) => MARKET.test(w)) &&
    (BUILDING.test(part.join(' ')) || (part.length > 1 && part.includes('الزهور')) || part.some((w) => OTHER_KIND.some((k) => k.test(w)))));
}

/**
 * محلات أكل Google يحطها «بقالة»، وكل واحد يطلع للي يبيعه (طلب صاحب المشروع): الحلويات للحلا والكيك، والقهوة للقهوة، والعطارة
 * للبهارات والهيل والزعفران. الترتيب للاسم اللي فيه أكثر من نوع: «عطارة ومحامص …» عطارة.
 */
const FOOD_KIND: [CategoryId, RegExp][] = [
  ['spices', /^(و?(لل?|ال)?(عطاره|بهارات)|spices?)$/],
  ['sweets', SWEETS],
  ['cafe', /^(و?(لل?|ال)?(قهوه|مقهي|كافيه|كوفي)|coffee|cafe)$/],
];

/** النوع الصحيح لمحل نوعه عند Google `category`، أو `null` لو ما يخص هالنوع أبد. اسم فيه «تموينات» أو «ماركت» يبقى بقالة */
export function rightCategory(name: string, category: CategoryId): CategoryId | null {
  if (category === 'hardware') return hardwareKind(name);
  if (isMislabeled(name, category)) return null;
  if (category !== 'grocery' || wordsOf(name).some((w) => GROCERY.test(w))) return category;
  const words = partsOf(name).filter((part) => !part.some((w) => MARKET.test(w))).flat();
  return FOOD_KIND.find(([, re]) => words.some((w) => re.test(w)))?.[0] ?? category;
}

/** كل محل بنوعه الصحيح. نفس المحل لو Google عطاه نوع ثاني صحيح يبقى له */
export function rightlyLabeled<T extends { name: string; category: CategoryId }>(list: T[]): T[] {
  return list.flatMap((p) => {
    const category = rightCategory(p.name, p.category);
    return category === null ? [] : category === p.category ? [p] : [{ ...p, category }];
  });
}
