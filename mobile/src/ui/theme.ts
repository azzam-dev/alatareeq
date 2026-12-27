import { I18nManager, StyleSheet } from 'react-native';

/**
 * ألوان التطبيق كلها من هنا (حتى خرائط Leaflet). الهوية من ٢٧ ديسمبر ٢٠٢٦، بدل الأخضر بطلب صاحب المشروع («فريد وممزوج ومريح للعين»):
 * «خزامى وقت المغرب»، بنفسجي مطفي ممزوج بالرمادي، ومعه رملي دافي للمسات بس. الخلفيات مو أبيض صافي عشان راحة العين.
 */
export const C = {
  bg: '#F6F3F1',
  card: '#FFFEFD',
  ink: '#2B2735',
  sub: '#675F73',
  line: '#DDD5D9',
  // رمادي يبان على الأبيض (نقطة الأولوية المنخفضة)
  mute: '#948D9E',
  soft: '#EDE8EB',
  /** خزامى: الأزرار والمختار */
  brand: '#65588A',
  brandSoft: '#ECE7F2',
  /** خزامى غامق: بطاقة التنبيه، لازم تنقرا وأنت تسوق */
  sign: '#463B68',
  /** رملي: لمسة على الغامق بس (ما ينقرا على الفاتح) */
  sand: '#F0C4A0',
  /** فوق اللون الغامق */
  on: '#FFFFFF',
  // ألوان لها معنى: ما تتغير مع الهوية
  warn: '#8A5E0E',
  warnSoft: '#F8EEDB',
  bad: '#AE3B36',
  badSoft: '#F8E6E3',
  /** «نبّهك» في الخريطة الحية، نفس لونه على الخريطة */
  good: '#1E8A5A',
};

/** صف من اليمين لليسار سواء كانت لغة الجوال عربي أو إنجليزي */
export const ROW: 'row' | 'row-reverse' = I18nManager.isRTL ? 'row' : 'row-reverse';

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;

export const S = StyleSheet.create({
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
});
