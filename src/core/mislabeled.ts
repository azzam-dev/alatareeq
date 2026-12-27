import { normalize } from './normalize';
import type { CategoryId } from './types';

/**
 * Google يصنّف بعض المحلات غلط: محل ورد أو عود أو مفروشات أو قطع سيارات أو مواد بناء نوعه «بقالة»، ومغسلة سيارات نوعها «مغسلة»، فكان الخبز يودّي لمحل ورد (طلب
 * صاحب المشروع ٢٧ ديسمبر ٢٠٢٦). نشوف اسم المحل: كلمات كاملة بس («سعود» و«العويس» ما فيها «عود»)، والشك يبقى.
 * يشيل النوع الغلط بس: نفس المحل يطلع لـ«ورد»، ولو كتب المستخدم اسمه.
 */

/** «للورود» و«والورد» ← الكلمة. «الورود» لحالها حي في الرياض («الورود فوود»)، و«العود» اسم حي وعايلة، فما يكفون. «دهليز الزهور» تكفي، و«الزهور» لحالها لا */
const FLOWERS = /^(و?(لل?)?(ورد|ورده|ورود|زهور)|و?الورد|و?للزهور|flowers?|florist|fleurs)$/;
const PERFUME = /^(و?(لل?)?(عود|عطور|بخور)|و?العطور|و?البخور|perfu[a-z]*)$/;
const FURNITURE = /^(و?(لل?|ال)?(مفروشات|اثاث|موبيليا)|furniture)$/;
const CLOTHES = /^(و?(لل?|ال)?(عبايات|عبايه))$/;
const CARS = /^(و?(لل?|ال)?(سيارات|سياره)|carwash)$/;
/** محل سجاد مو مغسلة، إلا لو يغسل: «مغسلة سجاد»، «غسيل وصيانة السجاد» */
const CARPETS = /^(و?(لل?|ال)?(سجاد|موكيت)|carpets?)$/;
const LAUNDRY = /^(و?(لل?|ال)?(مغسله|مغاسل|غسيل|تنظيف)|laundry|cleaning|clean)$/;

/** اسم يقول إنه بقالة في أي مكان منه يكفي: «تموينات ورد التوفير» */
const GROCERY = /^(و?(لل?|ال)?(بقاله|بقالات|بقالا|تموينات|تموين|سوبرماركت|سوبر|ماركت|هايبر|غذاييه|غذاءيه|خضار|خضروات|فواكه|فواكة|مخابز|غذاء|عسل)|bakala|grocery|supermarket|hypermarket|minimarket|market|mart|foods?)$/;
const BUILDING = /مواد ?(ال)?بناء/;
/** «أسواق» تحمي الجزء اللي هي فيه بس: «مركز خالد للعود، أسواق طيبة» محل عود، و«أسواق ورد الياسمين» بقالة */
const MARKET = /^(و?(لل?|ال)?(اسواق|سوق))$/;

const OTHER_KIND = [FLOWERS, PERFUME, FURNITURE, CLOTHES, CARS];

const wordsOf = (s: string) => normalize(s).split(/[^0-9a-z؀-ۿ]+/).filter(Boolean);

/** المحل نوعه عند Google `category`، واسمه يقول إنه شي ثاني */
export function isMislabeled(name: string, category: CategoryId): boolean {
  const all = wordsOf(name);
  if (category === 'laundry') {
    if (all.some((w) => CARS.test(w)) || /\bcar wash\b/.test(all.join(' '))) return true;
    return all.some((w) => CARPETS.test(w)) && !all.some((w) => LAUNDRY.test(w));
  }
  if (category !== 'grocery' || all.some((w) => GROCERY.test(w))) return false;
  return name.split(/[،,|]|\s[-–—]\s/).map(wordsOf).some((part) =>
    !part.some((w) => MARKET.test(w)) &&
    (BUILDING.test(part.join(' ')) || (part.length > 1 && part.includes('الزهور')) || part.some((w) => OTHER_KIND.some((k) => k.test(w)))));
}

/** يشيل الأماكن من النوع الغلط. نفس المحل بنوعه الصحيح يبقى */
export function rightlyLabeled<T extends { name: string; category: CategoryId }>(list: T[]): T[] {
  return list.filter((p) => !isMislabeled(p.name, p.category));
}
