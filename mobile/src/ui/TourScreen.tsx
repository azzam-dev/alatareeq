import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBack } from '../services/back';
import { LOCKED_ALERTS } from '../services/driveLocation';
import { AlertCard } from './AlertCard';
import { board, Board, Go, Later } from './Board';
import { Icon } from './Icon';
import { Btn } from './parts';
import { Text } from './Text';
import { C, isDark, ROW, S, sheet } from './theme';

/** أول مرة يدخل (صاحب المشروع ٣١ ديسمبر: «تور بسيط يشرح له الاساسيات، كخيار اول مره ان كانه يبيه او لا»). بعدها من الإعدادات */
export function TourAsk({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <Board foot={<><Go title="ورّني" onPress={onYes} /><Later title="لا، ابدأ على طول" onPress={onNo} /></>}>
      <Text style={board.head}>تبي جولة سريعة؟</Text>
      <Text style={board.say}>أربع خطوات قصيرة توريك كيف تستخدمه.</Text>
    </Board>
  );
}

/** **كل خطوة لازم تطابق التطبيق**: تغيّر زر أو اسم مكتوب هنا؟ عدّله معه */
const STEPS: { title: string; say: string; picture: () => ReactNode }[] = [
  { title: 'اكتب أغراضك', say: 'اضغط + واكتبها كلها مرة وحدة. ونعرف محل كل غرض.', picture: () => <Writing /> },
  {
    title: 'افتحه وأنت تسوق',
    say: LOCKED_ALERTS ? 'إذا قرّبت من محل غرضك قلنا لك بصوت، حتى والشاشة مقفلة.' : 'خلّه مفتوح قدامك. إذا قرّبت من محل غرضك قلنا لك بصوت، وترد بضغطة.',
    picture: () => <AlertCard alert={{ id: 'tour', kind: 'pass', title: 'صيدلية', distanceText: '700 م', sub: 'بنادول · +2 د', reminderIds: [], createdAt: 0 }} />,
  },
  { title: 'رايح لمكان؟', say: 'اختر «رايح لوجهة» وقل وين. نطلّع لك محلات أغراضك اللي على طريقك.', picture: () => <Going /> },
  { title: 'خلّصت غرض؟', say: 'المس المربع جنبه ويروح لـ«تمت». ولو احتجت شي، الدعم في الإعدادات.', picture: () => <Finished /> },
];

export function TourScreen({ onDone, last = 'ابدأ' }: { onDone: () => void; last?: string }) {
  const [at, setAt] = useState(0);
  useBack(() => setAt((n) => n - 1), at > 0);
  const step = STEPS[at];
  const end = at === STEPS.length - 1;
  return (
    <SafeAreaView style={S.screen}>
      <StatusBar style={isDark() ? 'light' : 'dark'} />
      <View style={styles.top}>
        {!end && (
          <Pressable accessibilityRole="button" onPress={onDone} hitSlop={14}><Text style={styles.skip}>تخطَّ</Text></Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {/* رسم بس: ما ينضغط، وقارئ الشاشة يقرا الكلام اللي تحته */}
        <View style={styles.picture} aria-hidden>{step.picture()}</View>
        <Text style={styles.title} accessibilityRole="header">{step.title}</Text>
        <Text style={styles.say}>{step.say}</Text>
      </ScrollView>
      <View style={styles.dots} accessibilityLabel={`${at + 1} من ${STEPS.length}`}>
        {STEPS.map((s, i) => <View key={s.title} style={[styles.dot, i === at && styles.dotOn]} />)}
      </View>
      <View style={styles.foot}><Btn title={end ? last : 'التالي'} kind="primary" onPress={end ? onDone : () => setAt(at + 1)} /></View>
    </SafeAreaView>
  );
}

function Writing() {
  return (
    <View style={{ gap: 16 }}>
      <View style={[S.card, { gap: 10 }]}>
        <Text style={S.h2}>وش تبي تتذكر؟</Text>
        <View style={styles.input}><Text style={[S.text, { fontSize: 16 }]}>خبز وحليب، وبنادول</Text></View>
        <View style={styles.add}><Text style={styles.addText}>أضف</Text></View>
      </View>
      <View style={styles.plus}><Icon name="plus" size={26} color={C.on} /></View>
    </View>
  );
}

function Going() {
  const point = (label: string, value: string, next?: boolean) => (
    <View style={[S.row, { minHeight: 48 }, next && styles.next]}><Text style={[S.sub, { width: 30 }]}>{label}</Text><Text style={[S.text, { fontWeight: '600' }]}>{value}</Text></View>
  );
  const stop = (n: number, place: string, item: string) => (
    <View style={S.row}>
      <View style={styles.number}><Text style={styles.numberText}>{n}</Text></View>
      <Text style={[S.text, { fontWeight: '600' }]}>{place}</Text><Text style={S.sub}>{item}</Text>
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      <View style={[S.card, { paddingVertical: 0, gap: 0 }]}>{point('من', 'موقعي الحالي')}{point('إلى', 'حي الياسمين', true)}</View>
      {stop(1, 'بقالة', 'خبز وحليب')}
      {stop(2, 'صيدلية', 'بنادول')}
    </View>
  );
}

function Finished() {
  const item = (title: string, place: string, done: boolean, next?: boolean) => (
    <View style={[S.row, { minHeight: 60 }, next && styles.next]}>
      <View style={[styles.check, done && { backgroundColor: C.brandFill, borderColor: C.brandFill }]}>{done && <Icon name="check" size={18} color={C.on} />}</View>
      <View>
        <Text style={[S.text, { fontWeight: '600' }, done && { color: C.sub, textDecorationLine: 'line-through' }]}>{title}</Text>
        <Text style={S.sub}>{place}</Text>
      </View>
    </View>
  );
  return (
    <View style={[S.card, { paddingVertical: 0, gap: 0 }]}>
      {item('خبز وحليب', 'أي بقالة', true)}{item('بنادول', 'أي صيدلية', false, true)}{item('دفتر', 'أي فرع جرير', false, true)}
    </View>
  );
}

const styles = sheet(() => ({
  top: { minHeight: 52, paddingHorizontal: 18, flexDirection: ROW, justifyContent: 'flex-end', alignItems: 'center' },
  skip: { fontSize: 16, fontWeight: '600', color: C.brand, lineHeight: 26 },
  body: { flexGrow: 1, paddingHorizontal: 18, paddingBottom: 12 },
  picture: { minHeight: 270, justifyContent: 'center', borderRadius: 18, backgroundColor: C.brandSoft, padding: 20, pointerEvents: 'none' },
  title: { fontSize: 25, fontWeight: '700', color: C.ink, textAlign: 'center', writingDirection: 'rtl', lineHeight: 38, marginTop: 24 },
  say: { fontSize: 17, color: C.sub, textAlign: 'center', writingDirection: 'rtl', lineHeight: 28, marginTop: 6 },
  dots: { flexDirection: ROW, justifyContent: 'center', gap: 6, paddingVertical: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.line },
  dotOn: { width: 22, backgroundColor: C.brand },
  foot: { paddingHorizontal: 18, paddingBottom: 18 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12 },
  add: { minHeight: 44, borderRadius: 10, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center' },
  addText: { color: C.on, fontSize: 16, fontWeight: '700' },
  plus: { alignSelf: 'center', width: 64, height: 44, borderRadius: 10, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center' },
  next: { borderTopWidth: 1, borderTopColor: C.line },
  number: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center' },
  numberText: { color: C.on, fontSize: 14, fontWeight: '700' },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.mute, alignItems: 'center', justifyContent: 'center' },
}));
