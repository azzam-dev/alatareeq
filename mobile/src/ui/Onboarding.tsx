import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CAN_NOTIFY, requestNotifications } from '../services/device';
import { engine } from '../services/engine';
import { store } from '../state/store';
import { AlertCard } from './AlertCard';
import { addSamples } from './samples';
import { Text } from './Text';
import { C, ROW } from './theme';

const DEMO = {
  id: 'demo', kind: 'pass' as const, title: 'صيدلية', distanceText: '700 م',
  sub: 'دواء، شامبو · +2 د', reminderIds: [], createdAt: 0,
};

/** أغراضك على لوحة طريق: الاسم يمين والمسافة يسار، مثل لوحات المدن */
const SIGN: [string, string][] = [['خبز', '400 م'], ['بنادول', '1.2 كم'], ['بنزين', '3 كم']];

/** الترحيب لوحة طريق وحدة، ثلاث خطوات: وش الفكرة، والصلاحيتين، والبداية */
export function Onboarding() {
  const [step, setStep] = useState(0);

  const finish = (samples: boolean) => {
    if (samples && store.get().reminders.length === 0) addSamples();
    store.set((s) => ({ ...s, onboarded: true }));
  };

  const askPermissions = async () => {
    if (CAN_NOTIFY) await requestNotifications();
    await engine.startGps();
    setStep(2);
  };

  return (
    <SafeAreaView style={styles.page}>
      <StatusBar style="light" />
      <View style={styles.frame}>
        <View style={styles.top}>
          <Text style={styles.name}>عالطريق</Text>
          {step > 0 && (
            <Pressable accessibilityRole="button" onPress={() => setStep(step - 1)} hitSlop={14}><Text style={styles.name}>رجوع</Text></Pressable>
          )}
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {step === 0 && (
            <>
              <View style={{ gap: 6 }}>
                {SIGN.map(([item, far]) => (
                  <View key={item} style={styles.line}>
                    <Text style={styles.item}>{item}</Text>
                    <Text style={[styles.item, { color: C.sand }]}>{far}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.rule} />
              <Text style={styles.say}>اكتب أغراضك وانساها. وأنت تسوق، إذا قرّبت من محلها قلنا لك.</Text>
            </>
          )}

          {step === 1 && (
            <>
              <Text style={styles.head}>{CAN_NOTIFY ? 'نحتاج منك شيئين' : 'نحتاج منك شي واحد'}</Text>
              <View style={styles.rule} />
              <Text style={styles.strong}>موقعك</Text>
              <Text style={styles.say}>عشان نعرف وش قدامك، والتطبيق مفتوح بس.</Text>
              {CAN_NOTIFY && (
                <>
                  <View style={styles.rule} />
                  <Text style={styles.strong}>الإشعارات</Text>
                  <Text style={styles.say}>عشان يوصلك التنبيه وترد عليه بضغطة.</Text>
                </>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <Text style={styles.head}>جرّبه وأنت جالس</Text>
              <Text style={styles.say}>فيه مشوار تجريبي في الإعدادات، يمشّيك على شارع العليا. لو قرّبت من محل يطلع لك كذا:</Text>
              <View style={{ marginTop: 10, pointerEvents: 'none' }}><AlertCard alert={DEMO} /></View>
            </>
          )}
        </ScrollView>

        {step === 0 && <Go title="التالي" onPress={() => setStep(1)} />}
        {step === 1 && (
          <>
            <Go title={CAN_NOTIFY ? 'اسمح بالصلاحيات' : 'اسمح بالموقع'} onPress={() => void askPermissions()} />
            <Later title="بعدين" onPress={() => setStep(2)} />
          </>
        )}
        {step === 2 && (
          <>
            <Go title="أضف أمثلة وابدأ" onPress={() => finish(true)} />
            <Later title="أبدأ بتذاكيري" onPress={() => finish(false)} />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

function Go({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.go, pressed && { opacity: 0.8 }]}>
      <Text style={styles.goText}>{title}</Text>
    </Pressable>
  );
}

function Later({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.later, pressed && { opacity: 0.6 }]}>
      <Text style={styles.laterText}>{title}</Text>
    </Pressable>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl', color: C.on } as const;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.brand },
  // الإطار الأبيض اللي داخل اللوحة
  frame: { flex: 1, margin: 10, padding: 20, borderWidth: 3, borderColor: C.on, borderRadius: 22 },
  top: { flexDirection: ROW, justifyContent: 'space-between', alignItems: 'center' },
  name: { ...rtl, fontSize: 17, fontWeight: '600', lineHeight: 26 },
  body: { flexGrow: 1, justifyContent: 'center', gap: 8, paddingVertical: 20 },
  line: { flexDirection: ROW, justifyContent: 'space-between', alignItems: 'baseline' },
  item: { ...rtl, fontSize: 44, fontWeight: '700', lineHeight: 66 },
  rule: { height: 2, backgroundColor: C.on, opacity: 0.35, marginVertical: 14 },
  head: { ...rtl, fontSize: 32, fontWeight: '700', lineHeight: 48 },
  strong: { ...rtl, fontSize: 22, fontWeight: '700', lineHeight: 34 },
  say: { ...rtl, fontSize: 18, lineHeight: 30 },
  go: { minHeight: 54, borderRadius: 10, backgroundColor: C.on, alignItems: 'center', justifyContent: 'center' },
  goText: { color: C.brand, fontSize: 18, fontWeight: '700' },
  later: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginBottom: -8 },
  laterText: { color: C.on, fontSize: 16, fontWeight: '600' },
});
