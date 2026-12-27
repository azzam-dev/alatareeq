/**
 * اسم المحل اللي نقدر نعرضه (طلب صاحب المشروع ٢٧ ديسمبر ٢٠٢٦): Google فيه محلات اسمها بلغة ما نقراها («তাইয়াবা» بقالة في العليا)، فنعرض
 * نوعها («بقالة») بدل اسمها. القاعدة من الحروف بس: العربي (ومعه حروف أردو وفارسي) واللاتيني يبقى مثل ما هو، فـ«Alyquth» و«KFC» يبقون.
 *
 * الاسم اللي فيه لغتين ناخذ منه المقروء: «利雅得中国超市 Chinese market أسواق حدائق التوت» ← «أسواق حدائق التوت». الاسم الأصلي يبقى في
 * البيانات (`Place.name` و`SpecificPlace.original`): البحث في الخرائط وبلاغ «المحل مقفل» منه.
 */

/** حروف غير العربي واللاتيني: يوناني، روسي، عبري، هندي، بنغالي، تاميل، تايلندي، كوري، ياباني، صيني… */
const FOREIGN = /[\u0370-\u05FF\u0700-\u074F\u0780-\u089F\u0900-\u1DFF\u1F00-\u1FFF\u2C00-\u2DFF\u2E80-\u2FFF\u3005-\u3007\u3031-\uA71F\uA800-\uAB2F\uAB70-\uD7FF\uF900-\uFAFF\uFF66-\uFFDC\u{10000}-\u{1D3FF}\u{20000}-\u{3FFFF}]/u;
const ARABIC = /[\u0620-\u064A\u066E-\u06D3\u06FA-\u06FF\u0750-\u077F\u08A0-\u08C9\uFB50-\uFDFB\uFE70-\uFEFC]/;
const LATIN = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/;
/** رموز تعبيرية وأعلام: ما تنطق وتخرب السطر («ليتل روز💐🇸🇦») */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\u2300-\u23FF\uFE0E\uFE0F\u200D\u20E3\uE000-\uF8FF]/gu;

/** لحالها ما هي اسم: «দোকান Store» */
const GENERIC = new Set([
  'store', 'shop', 'market', 'supermarket', 'minimarket', 'mini', 'mart', 'grocery', 'bakala', 'pharmacy', 'laundry', 'restaurant', 'cafe', 'coffee',
  'bakery', 'station', 'trading', 'est', 'co', 'company', 'center', 'centre', 'the', 'and', 'of', 'for',
]);

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-–—|·,،:_/\\.]+|[\s\-–—|·,،:_/\\]+$/g, '').trim();

/** المقروء من الاسم، أو `undefined` لو ما فيه شي ينقرا */
export function readableName(name: string | undefined): string | undefined {
  const clean = (name ?? '').replace(EMOJI, ' ');
  if (!FOREIGN.test(clean)) {
    const out = clean === name ? name.trim() : tidy(clean);
    return ARABIC.test(out) || LATIN.test(out) || /[0-9٠-٩]/.test(out) ? out : undefined;
  }
  const words = clean.split(/[\s|/\\()[\]،,·]+/).filter((w) => w && !FOREIGN.test(w));
  const arabic = tidy(words.filter((w) => ARABIC.test(w)).join(' '));
  if (arabic) return arabic;
  const latin = words.filter((w) => LATIN.test(w));
  return latin.some((w) => !GENERIC.has(w.toLowerCase().replace(/[^a-z]/g, ''))) ? tidy(latin.join(' ')) : undefined;
}

/** اسم انحفظ من قبل («بقالة · তাইয়াবা» في «تمت») */
export function savedName(name: string | undefined, or = 'محل'): string {
  return readableName(name) ?? or;
}

/** كلمات تجي من Google مكان اسم الحي: «الخزف السعودي · Dis»، «صيدلية · جنب» */
const NOT_HOOD = new Set([
  'فرعي', 'فرع', 'عام', 'جنب', 'سابقا', 'عريض', 'قديم', 'جديد', 'شارع', 'طريق', 'حي', 'مدينة', 'بجوار', 'مقابل', 'خلف',
  'dis', 'dist', 'district', 'branch', 'street', 'st', 'road', 'rd', 'and', 'the', 'riyadh', 'unnamed',
]);
const NOT_HOOD_START = /^(عمار[ةهہ]|مبن[ىي]|محل|عطار[ةهہ]|بجوار|جنب|مقابل|خلف)( |$)/;

/**
 * اسم الحي اللي ينعرض جنب المحل، أو `undefined` لو اللي عند Google ما هو اسم حي: رقم مبنى («7912»)، نص كلمة («Dis»)، أو وصف
 * («جنب»). بدون حي أحسن من حي غلط: المحل نفسه على الخريطة.
 */
export function hoodName(raw: string | undefined): string | undefined {
  const cut = tidy((readableName(raw) ?? '').replace(/[(（].*$/, '').replace(/\s*[0-9٠-٩]+\s*$/, '').replace(/^_+/, ''));
  if (!cut || /[0-9٠-٩]/.test(cut)) return undefined;
  const bare = cut.toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/^ال/, '');
  if (NOT_HOOD.has(bare) || NOT_HOOD_START.test(cut)) return undefined;
  if (ARABIC.test(cut)) return cut;
  return /^[A-Z]/.test(cut) && cut.length > 3 ? cut : undefined;
}

/** نفس المحلات بحي ينقرا */
export function withHood<T extends { branch?: string }>(list: T[]): T[] {
  return list.map((p) => (p.branch ? { ...p, branch: hoodName(p.branch) } : p));
}

/** نميّز بين اختيارات لها نفس الكلام: «بقالة» و«بقالة» ← «بقالة (1)» و«بقالة (2)» */
export function tellApart(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((l) => {
    if (labels.indexOf(l) === labels.lastIndexOf(l)) return l;
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return `${l} (${n})`;
  });
}

/**
 * يركّب الأسماء والأرقام بنقطة بينها. العلامة المخفية (RLM) تمنع الاسم اللاتيني يسحب الرقم اللي بعده: بدونها «Remann · 300 م» تطلع
 * «300 · Remann م».
 */
export const DOT = ' \u200F· ';
export function dots(...parts: (string | number | undefined | null | false)[]): string {
  return parts.filter(Boolean).join(DOT);
}
