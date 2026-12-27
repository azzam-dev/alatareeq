// منسوخ من src/core/groceryName.ts بـ npm run functions. لا تعدّله هنا
import { normalize } from './normalize.ts';

/**
 * بقالة من اسمها، حتى لو نوعها عند Google شي ثاني: «التعاونية للمواد الغذائية فرع السيح» في الزلفي نوعها عنده «مول»، فما كانت تطلع
 * للمقاضي. كلمتين بس بقرار صاحب المشروع (٢٧ ديسمبر ٢٠٢٦): «تموينات» و«مواد غذائية». «أسواق» لا، عشان «أسواق الذهب».
 * اللي اسمه جملة أو مستودع أو توزيع ما يدخل من هنا (ما يبيع للناس)، ولو Google نفسه حاطه بقالة يبقى مثل ما هو.
 */
const SUPPLIES = /(^| )و?(لل?|ال)?تموينات( |$)/;
/** بأخطاء الكتابة اللي في Google: «الغدائية»، «الغذئيه»، «موادغذائية» */
const FOODSTUFF = /(^| )و?(لل?|ال)?مواد ?(ال)?غ[ذد]ا?[يء]{1,2}ه( |$)/;
/** «الجمل» لحالها اسم عايلة، فما تكفي */
const NOT_RETAIL = /(^| )(و?(ال|لل?|بال|ب)?(جمله|مستودع|مستودعات|توزيع|موزع|موزعين)|بالجمل|wholesalers?|warehouse|distribut(ion|ors?))( |$)/;

export function isGroceryName(name: string): boolean {
  const words = normalize(name).split(/[^0-9a-z؀-ۿ]+/).filter(Boolean).join(' ');
  return (SUPPLIES.test(words) || FOODSTUFF.test(words)) && !NOT_RETAIL.test(words);
}
