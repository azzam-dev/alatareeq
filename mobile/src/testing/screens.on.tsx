import { Pressable, View } from 'react-native';
import type { EngineMode } from '../../../src/core/types';
import { MODE_TEXT } from '../ui/format';
import { Text } from '../ui/Text';
import { C, S } from '../ui/theme';
import { addSamples } from './samples';
import { setTripLogOn } from './tripLog';

/** شاشات نسخة التجربة، مكان `screens.tsx` */
export { TestSection } from './TestSection';
export { TripDetailsScreen } from './TripDetailsScreen';

/** 🗺 فوق: الخريطة الحية تحتاج التسجيل (المسار والمربعات منه) */
export const startRecording = () => setTripLogOn(true);

/** سطر الحالة في «مذكرة» والمشوار التجريبي شغال */
export const trialStatus = (mode: EngineMode) => `مشوار تجريبي · ${MODE_TEXT[mode]}`;

export const VERSION_TEXT: string | null = 'نسخة التجربة';

/** آخر خطوة في الترحيب */
export const DEMO: { head: string; say: string; go: string; later: string; start: () => void } | null = {
  head: 'جرّبه وأنت جالس',
  say: 'فيه مشوار تجريبي في الإعدادات، يمشّيك على شارع العليا. لو قرّبت من محل يطلع لك كذا:',
  go: 'أضف أمثلة وابدأ', later: 'أبدأ بتذاكيري', start: addSamples,
};

/** تحت «اكتب أول غرض» في «مذكرة» الفاضية */
export function BlankSamples() {
  return (
    <View style={[S.row, { gap: 6 }]}>
      <Text style={S.sub}>ما في بالك شي؟</Text>
      <Pressable accessibilityRole="button" onPress={addSamples} hitSlop={10}>
        <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>جرّب بأمثلة</Text>
      </Pressable>
    </View>
  );
}

/** السياسة نفسها للرسمي وما تذكر التسجيل، فنسخة التجربة تقوله هنا */
export const TEST_SENT: string[] = [
  'نسخة التجربة بس: لو شغّلت «سجّل مشاويري» أو فتحت الخريطة من فوق، مسارك الدقيق والمحلات وردودك والرقم العشوائي لجوالك ترتفع لنا وتبقى عندنا بدون مدة. تقفله من أدوات الاختبار في الإعدادات.',
];
