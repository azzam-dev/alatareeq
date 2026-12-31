import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Road } from './Road';
import { Text } from './Text';
import { C, sheet } from './theme';

/** الرسم يدخل هالقد تحت اللوحة، عشان ما يبان خط رفيع مكان ما ينصب الشارع فيها */
const UNDER = 2;
/** كمبيوتر أو جوال بالعرض: الشارع نص الشاشة والكلام جنبه، بدل ما يتمدد */
const isWide = (w: number, h: number) => w >= 640 && w > h;
export const SAY = 'يذكّرك بأغراضك وأنت تسوق';

/**
 * اللي يفتح عليها التطبيق: الدخول (`SignInScreen`) والصلاحيات (`Onboarding`) وسؤال الجولة. الشعار هو الشاشة: شارعه ينزل من فوق ويصير هو اللوحة
 * اللي فيها الكلام (اختيار صاحب المشروع ١ يناير ٢٠٢٧: «المدموج احلى»، بدل لوحة «خبز ٤٠٠ م»: «ماهي شاشة برنامج محترم ليه حاط خبز»).
 */
export function Board({ title, say, onBack, foot, legal, children }: { title: string; say?: string; onBack?: () => void; foot: ReactNode; legal?: ReactNode; children?: ReactNode }) {
  const win = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const wide = isWide(win.width, win.height);
  // أول رسمة تقدير، ثم المكان نفسه بالضبط
  const [art, setArt] = useState<{ width: number; height: number } | null>(null);
  const { width, height } = art ?? (wide ? { width: win.width * 0.57, height: win.height } : { width: win.width, height: Math.max(150, win.height - 316) });
  const words = (
    <View nativeID="board-panel" style={[board.panel, wide ? board.panelWide : { paddingBottom: 24 + inset.bottom }]}>
      <View style={board.form}>
        <Text style={[board.title, wide && { fontSize: 46, lineHeight: 68 }]} accessibilityRole="header">{title}</Text>
        {say && <Text style={board.say}>{say}</Text>}
        {children}
        <View style={{ marginTop: 22 }}>{foot}</View>
      </View>
      {legal}
    </View>
  );
  const picture = (
    <View style={wide ? { flex: 1.35 } : board.art} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; if (w && h) setArt({ width: w, height: wide ? h : h - UNDER }); }}>
      {wide
        ? <Road width={width} height={height} scale={Math.min(width / 380, height / 414)} color={C.road} />
        : <Road width={width} height={height} scale={Math.min(width / 424, height / 460)} mid={height * 0.475} color={C.road} join={UNDER} />}
      {onBack && (
        <Pressable accessibilityRole="button" onPress={onBack} hitSlop={14} style={[board.back, { top: inset.top + 18 }]}><Text style={board.backText}>رجوع</Text></Pressable>
      )}
    </View>
  );
  return (
    <View style={[board.page, wide && { flexDirection: 'row' }]}>
      <StatusBar style="light" />
      {wide ? <>{picture}<ScrollView style={board.side} contentContainerStyle={{ flexGrow: 1 }}>{words}</ScrollView></> : <ScrollView contentContainerStyle={{ flexGrow: 1 }} bounces={false}>{picture}{words}</ScrollView>}
    </View>
  );
}

export function Go({ title, onPress, busy }: { title: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={busy} onPress={onPress} style={({ pressed }) => [board.go, (pressed || busy) && { opacity: 0.8 }]}>
      <Text style={board.goText}>{title}</Text>
    </Pressable>
  );
}

export function Later({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [board.later, pressed && { opacity: 0.6 }]}>
      <Text style={board.laterText}>{title}</Text>
    </Pressable>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;

export const board = sheet(() => ({
  page: { flex: 1, backgroundColor: C.board },
  art: { flexGrow: 1, minHeight: 150, marginBottom: -UNDER },
  back: { position: 'absolute', right: 22 },
  backText: { color: C.on, fontSize: 17, fontWeight: '600', lineHeight: 26 },
  panel: { backgroundColor: C.road, paddingHorizontal: 24, paddingTop: 14 },
  side: { flex: 1, backgroundColor: C.road },
  panelWide: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
  form: { width: '100%', maxWidth: 400, alignSelf: 'center' },
  title: { ...rtl, color: C.onRoad, fontSize: 34, fontWeight: '700', lineHeight: 52 },
  strong: { ...rtl, color: C.onRoad, fontSize: 18, fontWeight: '700', lineHeight: 28, marginTop: 14 },
  say: { ...rtl, color: C.onRoadSub, fontSize: 17, lineHeight: 28 },
  go: { minHeight: 54, borderRadius: 14, backgroundColor: C.go, alignItems: 'center', justifyContent: 'center' },
  goText: { color: C.goText, fontSize: 17, fontWeight: '700' },
  later: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  laterText: { color: C.onRoadLink, fontSize: 16, fontWeight: '600' },
}));
