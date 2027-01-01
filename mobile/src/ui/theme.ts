import { StyleSheet } from 'react-native';

/**
 * ألوان التطبيق كلها من هنا (حتى خرائط Leaflet). الهوية من ٢٧ ديسمبر ٢٠٢٦، بدل الأخضر بطلب صاحب المشروع («فريد وممزوج ومريح للعين»):
 * «خزامى وقت المغرب»، بنفسجي مطفي ممزوج بالرمادي، ومعه رملي دافي للمسات بس. الخلفيات مو أبيض صافي عشان راحة العين.
 * الوضع الداكن (طلب صاحب المشروع، زر في الإعدادات) نفس الهوية بالليل: `DARK` تحت، ونفس الأسماء بالضبط.
 */
const LIGHT = {
  bg: '#F6F3F1',
  card: '#FFFEFD',
  ink: '#2B2735',
  sub: '#675F73',
  line: '#DDD5D9',
  // رمادي يبان على الأبيض (حدود خانة الصح)
  mute: '#948D9E',
  soft: '#EDE8EB',
  /** المختار داخل خانات `soft` */
  segOn: '#FFFEFD',
  /** ورقة طالعة من تحت (نافذة +) */
  sheet: '#F6F3F1',
  /** خزامى: كلام وأيقونات وحدود المختار */
  brand: '#65588A',
  /** خزامى تحت كلام أبيض: الأزرار وعلامة الصح */
  brandFill: '#65588A',
  brandSoft: '#ECE7F2',
  /** خزامى غامق: بطاقة التنبيه، لازم تنقرا وأنت تسوق */
  sign: '#463B68',
  /** رملي: لمسة على الغامق بس (ما ينقرا على الفاتح) */
  sand: '#F0C4A0',
  /** كلام فوق الرملي */
  onSand: '#463B68',
  /** فوق اللون الغامق */
  on: '#FFFFFF',
  // ألوان لها معنى: ما تتغير مع الهوية
  warn: '#8A5E0E',
  warnSoft: '#F8EEDB',
  bad: '#AE3B36',
  /** أحمر تحت كلام أبيض */
  badFill: '#AE3B36',
  badSoft: '#F8E6E3',
  /** «نبّهك» في الخريطة الحية، نفس لونه على الخريطة */
  good: '#1E8A5A',
  /** نقاط الأولوية: عالية وعادية ومنخفضة. مستقلة عن ألوان الكلام، لأن الكلام في الداكن يفتح وتتشابه ألوانه */
  high: '#AE3B36',
  normal: '#8A5E0E',
  low: '#948D9E',
  /** رسالة «انضاف» تحت */
  toast: '#2B2735',
  shadow: '#2B2735',
  /** فوق الشاشة ورا النوافذ */
  shade: 'rgba(43,39,53,0.35)',
  shadeBox: 'rgba(43,39,53,0.45)',
  /** الجولة تعتّم كل شي إلا الزر اللي تأشر عليه */
  dim: 'rgba(30,24,44,0.62)',
  cardShadow: '0 4px 12px rgba(43,39,53,0.18)',
  /** شاشة الدخول (`Board`): وراها `board`، والشارع واللوحة اللي ينصب فيها `road`، والكلام فوقه */
  board: '#65588A',
  road: '#FFFFFF',
  onRoad: '#2B2735',
  onRoadSub: '#675F73',
  onRoadLink: '#65588A',
  go: '#65588A',
  goText: '#FFFFFF',
  /** زر Google: ألوانه من دليل Google، ما تتغير مع الهوية */
  google: '#FFFFFF',
  googleLine: '#747775',
  googleText: '#1F1F1F',
  /** شفافية الزر المقفل */
  off: 0.45,
};

/**
 * خزامى بالليل: الخلفية بنفسجي غامق مطفي مو أسود، والكلام أبيض دافي مو صافي. اللون اللي ينقرا على الفاتح ما ينقرا على الغامق، فالخزامى اثنين:
 * فاتح للكلام (`brand`) وأغمق تحت الكلام الأبيض (`brandFill`)، ومثله الأحمر.
 * الوضوح ينقاس بـAPCA مو بنسبة ٤٫٥: هالنسبة تمدح الكلام الفاتح على الغامق زيادة (أول نسخة عدّت فيها، وصاحب المشروع لقى الكلام مب واضح). كل كلام هنا ٧٠ أو
 * أكثر، يعني مثل وضوحه في الفاتح أو أحسن.
 */
const DARK: typeof LIGHT = {
  bg: '#1D1A1F',
  card: '#29252D',
  ink: '#FAF7F5',
  sub: '#D4CDD7',
  line: '#4A4350',
  mute: '#C8BFD0',
  soft: '#29252D',
  segOn: '#484055',
  sheet: '#242027',
  brand: '#D3C8F2',
  brandFill: '#675A8F',
  brandSoft: '#363044',
  sign: '#4F4377',
  sand: '#F7D3B5',
  onSand: '#2E2546',
  on: '#FFFFFF',
  warn: '#F2CC85',
  warnSoft: '#362C1D',
  bad: '#FCC3BC',
  badFill: '#B03F3A',
  badSoft: '#422829',
  good: '#A3E6C2',
  high: '#FF5247',
  normal: '#F2B33D',
  low: '#9189A0',
  toast: '#3E374A',
  shadow: '#000000',
  shade: 'rgba(8,6,12,0.6)',
  shadeBox: 'rgba(8,6,12,0.65)',
  dim: 'rgba(8,6,12,0.74)',
  cardShadow: '0 4px 16px rgba(0,0,0,0.5)',
  board: '#1D1A1F',
  road: '#5A4D82',
  onRoad: '#FAF7F5',
  onRoadSub: '#E9E4F2',
  onRoadLink: '#FFFFFF',
  go: '#FFFFFF',
  goText: '#463B68',
  google: '#131314',
  googleLine: '#8E918F',
  googleText: '#E3E3E3',
  off: 0.6,
};

/** ألوان الوضع الحالي. تتبدل قيمها في `paint`، فاقرأها وقت الرسم أو داخل `sheet`، لا تحفظها في ثابت فوق الملف */
export const C = { ...LIGHT };

let dark = false;
export const isDark = () => dark;

const repaint: (() => void)[] = [];

/** بدل `StyleSheet.create`: نفس الشي، وينحسب من جديد لما يتغير الوضع */
export function sheet<T extends StyleSheet.NamedStyles<T>>(make: () => T & StyleSheet.NamedStyles<any>): T {
  const out = {} as T;
  const fill = () => { Object.assign(out, StyleSheet.create(make())); };
  fill();
  repaint.push(fill);
  return out;
}

/** يبدّل الألوان كلها. ينادى من `App` قبل ما ترسم الشاشات */
export function paint(on: boolean) {
  if (on === dark) return;
  dark = on;
  Object.assign(C, on ? DARK : LIGHT);
  repaint.forEach((f) => f());
}

/** صف من اليمين لليسار سواء كانت لغة الجوال عربي أو إنجليزي: `App.tsx` يثبّت اتجاه الشاشة، فما ينقلب مرتين */
export const ROW: 'row' | 'row-reverse' = 'row-reverse';

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;

export const S = sheet(() => ({
  screen: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 16, paddingBottom: 40, gap: 14 },
  h1: { ...rtl, fontSize: 26, fontWeight: '700', color: C.ink },
  h2: { ...rtl, fontSize: 17, fontWeight: '700', color: C.ink },
  text: { ...rtl, fontSize: 15, color: C.ink, lineHeight: 22 },
  sub: { ...rtl, fontSize: 13, color: C.sub, lineHeight: 19 },
  card: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10 },
  row: { flexDirection: ROW, alignItems: 'center', gap: 10 },
  /** قائمة على الورقة نفسها: خط فوق وخط تحت، بدون صندوق */
  list: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line },
  input: {
    ...rtl, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 16, color: C.ink, backgroundColor: C.card,
  },
  /** شاشة فاضية: كلام بس، مكان ما بتبدأ القائمة */
  empty: { ...rtl, fontSize: 20, lineHeight: 30, fontWeight: '600', color: C.ink },
  emptySub: { ...rtl, fontSize: 16, lineHeight: 26, color: C.sub },
  note: { ...rtl, fontSize: 13, color: C.warn, backgroundColor: C.warnSoft, padding: 10, borderRadius: 10, overflow: 'hidden' },
}));
