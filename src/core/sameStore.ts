import { distanceM } from './geo';
import { normalize, stems } from './normalize';

/**
 * هل المكانين نفس المحل؟ البلاغ «المحل مقفل» ينحفظ برقم المحل عند مصدر الأماكن، ورقم Google غير رقم TomTom. فنطابق بالمكان
 * والاسم: قريبين (٦٠ م بالكثير، المصدرين يختلفون أمتار) ويشتركون في كلمة تميّز المحل (مو كلمة عامة مثل «محطة» أو «صيدلية»).
 * مثال حقيقي: «محطة اليمامة» عند TomTom وعند Google على بعد ١٤ م.
 */
export const SAME_STORE_M = 60;

/** كلمات عامة ما تميّز المحل (مطبّعة، بعد نزع «ال») */
const GENERIC = new Set([
  'محطه', 'محطات', 'وقود', 'بنزين', 'صيدليه', 'صيدليات', 'بقاله', 'تموينات', 'اسواق', 'سوق', 'سوبرماركت', 'ماركت', 'هايبر', 'مركز',
  'مخبز', 'مخابز', 'مقهي', 'كافيه', 'مطعم', 'مكتبه', 'مغسله', 'شركه', 'مؤسسه', 'موسسه', 'محل', 'محلات', 'فرع', 'خدمات', 'للخدمات',
  'store', 'market', 'supermarket', 'pharmacy', 'station', 'gas', 'petrol', 'fuel', 'cafe', 'coffee', 'bakery', 'restaurant',
]);

/** كلمات الاسم المميّزة بكل صيغها («اليمامه» ← اليمامه، يمامه) */
function keyWords(name: string): Set<string> {
  const out = new Set<string>();
  for (const tok of normalize(name).split(/[^0-9a-z؀-ۿ]+/)) {
    if (tok.length < 3) continue;
    const forms = stems(tok);
    if (forms.some((f) => GENERIC.has(f))) continue;
    for (const f of forms) if (f.length >= 3) out.add(f);
  }
  return out;
}

export interface StorePoint {
  name: string;
  lat: number;
  lon: number;
}

export function sameStore(a: StorePoint, b: StorePoint): boolean {
  if (distanceM(a, b) > SAME_STORE_M) return false;
  const ka = keyWords(a.name);
  for (const w of keyWords(b.name)) if (ka.has(w)) return true;
  return false;
}
