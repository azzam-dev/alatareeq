import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAccount } from '../services/account';
import { useStore } from '../state/store';
import { BottomBar } from './BottomBar';
import { reminderMeta } from './format';
import { LinkBtn, ScreenHeader, Seg } from './parts';
import { JoinSheet } from './SignInScreen';
import { Text } from './Text';
import { C, isDark, ROW, S, sheet } from './theme';

const SAMPLES: [string, string][] = [['خبز وحليب', 'أي بقالة'], ['بنادول', 'أي صيدلية'], ['دفتر', 'أي فرع جرير']];

/**
 * بدون حساب يتفرج بس (صاحب المشروع ٣١ ديسمبر). شكل «مذكرة» بأغراض مكتوب عليها «مثال»، وأي ضغطة تفتح التسجيل. ما يلمس المخزن ولا يشغّل الموقع.
 * اللي عنده أغراض من قبل التسجيل يشوف أغراضه هو، وما تنمسح. وأغراض حساب انتهى دخوله ما تبان هنا: ممكن اللي ماسك الجوال غير صاحبها.
 */
export function VisitorScreen({ onTour }: { onTour: () => void }) {
  const [join, setJoin] = useState(false);
  const reminders = useStore((s) => s.reminders);
  const { owned } = useAccount();
  const mine = owned ? [] : reminders.filter((r) => r.status === 'active');
  const list = mine.length ? mine.map((r) => [r.id, r.title, reminderMeta(r).join(' · ')]) : SAMPLES.map(([t, s]) => [t, t, s]);
  const ask = () => setJoin(true);
  return (
    <SafeAreaView style={S.screen} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark() ? 'light' : 'dark'} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={S.scroll}>
        <ScreenHeader title="مذكرة" />
        <Seg options={[['alerts', 'نبّهني وأنا أسوق'], ['plan', 'رايح لوجهة']]} value="alerts" onChange={ask} spots={{ alerts: 'drive', plan: 'go' }} />
        <View>
          {list.map(([id, title, sub]) => (
            <Pressable key={id} accessibilityRole="button" onPress={ask} style={styles.row}>
              <View style={styles.check} />
              <View style={{ flex: 1 }}>
                <Text style={[S.text, { fontSize: 16, fontWeight: '600' }]}>{title}</Text>
                <Text style={S.sub}>{sub}</Text>
              </View>
              {!mine.length && <Text style={styles.tag}>مثال</Text>}
            </Pressable>
          ))}
        </View>
        <LinkBtn title="جولة سريعة" onPress={onTour} />
      </ScrollView>
      <Pressable accessibilityRole="button" onPress={ask} style={({ pressed }) => [styles.bar, pressed && { opacity: 0.8 }]}>
        <Text style={[S.text, { flex: 1, fontWeight: '600' }]}>{mine.length ? 'أغراضك باقية. سجّل ونكمل ننبهك.' : 'تتفرج الحين، وهذي أمثلة.'}</Text>
        <Text style={[S.text, { color: C.brand, fontWeight: '700' }]}>سجّل</Text>
      </Pressable>
      <BottomBar dark={isDark()} on="notes" onNotes={() => undefined} onAdd={ask} onDone={ask} />
      {join && <JoinSheet onClose={() => setJoin(false)} />}
    </SafeAreaView>
  );
}

const styles = sheet(() => ({
  row: { flexDirection: ROW, alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.mute },
  tag: { fontSize: 13, fontWeight: '700', color: C.warn, backgroundColor: C.warnSoft, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  bar: { flexDirection: ROW, alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 16, minHeight: 54, borderRadius: 14, backgroundColor: C.brandSoft },
}));
