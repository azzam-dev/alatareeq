import { Appearance, Platform, Settings } from 'react-native';

const KEY = 'alatareeqDark';
/** فاضي أول ما يفتح: الجوال نفسه ممكن يكون داكن والتطبيق فاتح، فنقول له من أول مرة */
let native: 'dark' | 'light' | null = null;

/**
 * الوضع الداكن محفوظ مع بيانات التطبيق (`store.dark`)، بس قراءتها تاخذ لحظة وتطلع فيها الشاشة فاتحة. فنحفظ نسخة تنقرا على طول من أول رسمة:
 * في iPhone من إعدادات النظام، وفي المتصفح من نفس البيانات (`look.web.ts`).
 */
export function savedDark(): boolean {
  if (Platform.OS !== 'ios') return false;
  try { return Settings.get(KEY) === 1; } catch { return false; }
}

/** اللي برا شاشاتنا: لوحة المفاتيح ونوافذ التأكيد حقت الجوال */
export function applyLook(dark: boolean, _bg: string): void {
  try {
    const next = dark ? 'dark' : 'light';
    if (next !== native) {
      native = next;
      Appearance.setColorScheme(next);
    }
    if (Platform.OS === 'ios' && savedDark() !== dark) Settings.set({ [KEY]: dark ? 1 : 0 });
  } catch { /* تجاهل: ألوان التطبيق نفسها ما تتأثر */ }
}
