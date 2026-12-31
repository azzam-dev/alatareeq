import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from './Text';
import { C, ROW, sheet } from './theme';

/** لوحة الطريق اللي يفتح عليها التطبيق: شاشة الدخول (`SignInScreen`) والترحيب (`Onboarding`) */
export function Board({ onBack, foot, children }: { onBack?: () => void; foot: ReactNode; children: ReactNode }) {
  return (
    <SafeAreaView style={board.page}>
      <StatusBar style="light" />
      <View style={board.frame}>
        <View style={board.top}>
          <Text style={board.name}>عالطريق</Text>
          {onBack && (
            <Pressable accessibilityRole="button" onPress={onBack} hitSlop={14}><Text style={board.name}>رجوع</Text></Pressable>
          )}
        </View>
        <ScrollView contentContainerStyle={board.body}>{children}</ScrollView>
        {foot}
      </View>
    </SafeAreaView>
  );
}

/** أغراضك على لوحة طريق: الاسم يمين والمسافة يسار، مثل لوحات المدن */
const SIGN: [string, string][] = [['خبز', '400 م'], ['بنادول', '1.2 كم'], ['بنزين', '3 كم']];

/** الفكرة كلها: ثلاث أغراض بمسافاتها، وجملة */
export function Pitch() {
  return (
    <>
      <View style={{ gap: 6 }}>
        {SIGN.map(([item, far]) => (
          <View key={item} style={board.line}>
            <Text style={board.item}>{item}</Text>
            <Text style={[board.item, { color: C.sand }]}>{far}</Text>
          </View>
        ))}
      </View>
      <View style={board.rule} />
      <Text style={board.say}>اكتب أغراضك وانساها. وأنت تسوق، إذا قرّبت من محلها قلنا لك.</Text>
    </>
  );
}

/** `plain`: إطار بس، للخيار الثاني تحت الأول */
export function Go({ title, onPress, busy, plain }: { title: string; onPress: () => void; busy?: boolean; plain?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={busy} onPress={onPress} style={({ pressed }) => [board.go, plain && board.goPlain, (pressed || busy) && { opacity: 0.8 }]}>
      <Text style={[board.goText, plain && { color: C.on }]}>{title}</Text>
    </Pressable>
  );
}

export function Later({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [board.later, pressed && { opacity: 0.6 }]}>
      <Text style={board.laterText}>{title}</Text>
    </Pressable>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl', color: C.on } as const;

export const board = sheet(() => ({
  page: { flex: 1, backgroundColor: C.board },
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
  goPlain: { backgroundColor: 'transparent', borderWidth: 2, borderColor: C.on, marginTop: 10 },
  goText: { color: C.board, fontSize: 18, fontWeight: '700' },
  later: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginBottom: -8 },
  laterText: { color: C.on, fontSize: 16, fontWeight: '600' },
}));
