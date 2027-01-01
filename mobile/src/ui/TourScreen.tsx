import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useBack } from '../services/back';
import { LOCKED_ALERTS } from '../services/driveLocation';
import { Board, Go, Later } from './Board';
import { Icon } from './Icon';
import { Text } from './Text';
import { bringIn, whereIs, type Rect, type Spot } from './tourSpots';
import { C, ROW, S, sheet } from './theme';

/** أول مرة يدخل (صاحب المشروع ٣١ ديسمبر: «تور بسيط يشرح له الاساسيات، كخيار اول مره ان كانه يبيه او لا»). بعدها من الإعدادات */
export function TourAsk({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <Board title="تبي جولة سريعة؟" say="نأشر لك على أربع أزرار وتبدأ." foot={<><Go title="إيه، ورّني" onPress={onYes} /><Later title="لا، ابدأ على طول" onPress={onNo} /></>} />
  );
}

/** **كل خطوة لازم تطابق التطبيق**: تغيّر زر أو وش يسوي؟ عدّلها معه. `show`: مثال صغير يتحرك تحت الكلام */
const STEPS: { at: Spot; say: string; show: () => ReactNode }[] = [
  { at: 'add', say: 'هنا تضيف أغراضك.', show: () => <Typing text="أبي أجيب بنادول" then="صيدلية" /> },
  {
    at: 'drive', show: () => <Alerting />,
    say: LOCKED_ALERTS ? 'وأنت تسوق، ننبهك إذا قرّبت من المحل.' : 'افتحه وأنت تسوق، وننبهك إذا قرّبت من المحل.',
  },
  { at: 'go', say: 'رايح لمكان؟ هنا تحدد وجهتك، وتطلع لك المحلات اللي على طريقك.', show: () => <Typing label="إلى" text="حي الياسمين" /> },
  { at: 'done', say: 'واللي جبته تلقاه هنا.', show: () => <Ticking /> },
];

const MOVE_MS = 480, GAP = 18, EDGE = 14, PAD = 6;
/** المثال يبدأ بعد ما توصل الإشارة */
const SETTLE_MS = MOVE_MS + 120;
/** البطاقة تتحرك بـtransform وشفافية بس: الجوال يحركها بدون ما يعيد رسمها */
const NATIVE = Platform.OS !== 'web';

/**
 * الجولة: تعتّم الشاشة الحقيقية وتأشر على زر زر، والكلام يتنقل معها (صاحب المشروع ١ يناير ٢٠٢٧: «ما أبيها شرايح، أبيها زي اللي تأشر على الزر»، «خفيفة
 * وممتعة»، و«تخطي» قدامه دايم). ما تضغط شي من التطبيق ولا تكتب في قائمته: كل مثال رسم داخل بطاقتها. الضغط في أي مكان مثل «التالي».
 */
export function TourGuide({ onDone }: { onDone: () => void }) {
  const [at, setAt] = useState(0);
  const step = STEPS[at];
  const end = at === STEPS.length - 1;
  const next = () => (end ? onDone() : setAt(at + 1));
  useBack(onDone);
  useBack(() => setAt((n) => Math.max(0, n - 1)), at > 0);

  const win = useWindowDimensions();
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const { width: W, height: H } = box ?? win;
  const [tall, setTall] = useState(196);
  const still = useStill();

  // نقيس مكان الزر طول الوقت: يلف الجوال أو يكبر الخط أو يطلع شي فوقه، والإشارة تلحقه
  const [found, setFound] = useState<{ at: Spot; rect: Rect | null } | null>(null);
  useEffect(() => {
    bringIn(step.at);
    let on = true, tries = 0;
    const look = () => whereIs(step.at, (rect) => {
      if (!on) return;
      // توّه ينرسم: نعطيه نص ثانية قبل ما نقول «مو موجود»
      if (!rect && ++tries < 4) return;
      setFound((f) => (f?.at === step.at && same(f.rect, rect) ? f : { at: step.at, rect }));
    });
    look();
    const t = setInterval(look, 160);
    return () => { on = false; clearInterval(t); };
  }, [step.at]);

  const wide = Math.min(340, W - 2 * EDGE);
  const rect = found?.at === step.at ? found.rect : undefined;
  const cx = rect ? rect.x + rect.w / 2 : W / 2;
  const below = !!rect && rect.y + rect.h / 2 < H / 2;
  const left = Math.max(EDGE, Math.min(W - EDGE - wide, cx - wide / 2));
  const top = !rect ? (H - tall) / 2 : below ? rect.y + rect.h + PAD + GAP : rect.y - PAD - GAP - tall;

  // أول ما تفتح: الضوء بحجم الشاشة ويضيق على الزر
  const go = useRef({
    x: new Animated.Value(-40), y: new Animated.Value(-40), w: new Animated.Value(win.width + 80), h: new Animated.Value(win.height + 80),
    left: new Animated.Value(left), top: new Animated.Value(top), card: new Animated.Value(0), tail: new Animated.Value(0), ring: new Animated.Value(0),
  }).current;
  /** `by`: متى المفروض توصل، عشان لو تغير طول البطاقة وهي تمشي ما تنط */
  const trip = useRef<{ at: number; by: number; rang: boolean } | null>(null);
  useEffect(() => {
    if (rect === undefined) return;
    const first = !trip.current;
    if (trip.current?.at !== at) {
      trip.current = { at, by: Date.now() + MOVE_MS, rang: false };
      go.tail.setValue(0); go.ring.setValue(0);
    }
    const now = trip.current;
    const ms = still ? 0 : Math.max(140, now.by - Date.now());
    const to = (v: Animated.Value, toValue: number, useNativeDriver = false, duration = ms, delay = 0) => Animated.timing(v, { toValue, duration, delay, easing: first ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic), useNativeDriver });
    if (first) { go.left.setValue(left); go.top.setValue(top); }
    const hole = rect ? around(rect, W, H) : { x: W / 2, y: H / 2, w: 0, h: 0 };
    const move = Animated.parallel([
      to(go.x, hole.x), to(go.y, hole.y), to(go.w, hole.w), to(go.h, hole.h), to(go.left, left, NATIVE), to(go.top, top, NATIVE),
      to(go.card, 1, NATIVE, still ? 0 : 240, first && !still ? MOVE_MS - 160 : 0),
    ]);
    move.start(({ finished }) => {
      if (!finished) return;
      to(go.tail, 1, NATIVE, still ? 0 : 140).start();
      if (now.rang || !rect || still) return;
      now.rang = true;
      Animated.loop(Animated.timing(go.ring, { toValue: 1, duration: 1000, easing: Easing.out(Easing.cubic), useNativeDriver: false }), { iterations: 2 }).start();
    });
    return () => move.stop();
  }, [at, rect, left, top, W, H, still]);

  const grow = go.ring.interpolate({ inputRange: [0, 1], outputRange: [-3, -20] });
  return (
    <Modal visible transparent animationType="none" onRequestClose={onDone}>
      <View style={{ flex: 1, overflow: 'hidden' }} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width && height) setBox({ width, height }); }}>
        {/* طبقة لحالها: الحركة تعيد رسم التعتيم بس، لا الشاشة اللي تحته ولا البطاقة */}
        <View style={styles.shade}>
          <Animated.View style={[styles.hole, { left: go.x, top: go.y, width: go.w, height: go.h }]}>
            <Animated.View style={[styles.ring, { left: grow, right: grow, top: grow, bottom: grow, opacity: go.ring.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.9, 0] }) }]} />
          </Animated.View>
        </View>
        <Pressable onPress={next} focusable={false} aria-hidden style={styles.all} />
        <Animated.View
          style={[styles.card, { width: wide, opacity: go.card, transform: [{ translateX: go.left }, { translateY: go.top }] }]} accessibilityViewIsModal
          onLayout={(e) => { const h = e.nativeEvent.layout.height; if (h) setTall(h); }}
        >
          <Animated.View style={[styles.tail, below ? { top: -7 } : { bottom: -7 }, { left: Math.max(18, Math.min(wide - 32, cx - left - 7)), opacity: rect ? go.tail : 0 }]} />
          <Text style={styles.say} accessibilityLiveRegion="polite">{step.say}</Text>
          {/* رسم بس: قارئ الشاشة يقرا الكلام اللي فوقه */}
          <View key={at} style={styles.show} aria-hidden>{step.show()}</View>
          <View style={styles.foot}>
            <Pressable accessibilityRole="button" onPress={next} style={({ pressed }) => [styles.next, pressed && { opacity: 0.8 }]}>
              <Text style={styles.nextText}>{end ? 'ابدأ' : 'التالي'}</Text>
            </Pressable>
            <View style={styles.dots} accessibilityLabel={`${at + 1} من ${STEPS.length}`}>
              {STEPS.map((s, i) => <View key={s.at} style={[styles.dot, i === at && styles.dotOn]} />)}
            </View>
            {/* آخر خطوة: «ابدأ» هي نفسها، ومكانه يبقى عشان ما يتحرك شي */}
            <Pressable accessibilityRole="button" onPress={onDone} disabled={end} aria-hidden={end} hitSlop={8} style={[styles.skip, end && { opacity: 0 }]}>
              <Text style={styles.skipText}>تخطي</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** حول الزر، وما يطلع من الشاشة ولا يصغر عن إصبع */
function around(r: Rect, W: number, H: number): Rect {
  const w = Math.max(56, r.w + 2 * PAD), h = Math.max(48, r.h + 2 * PAD);
  const x = Math.max(3, r.x + r.w / 2 - w / 2), y = Math.max(3, r.y + r.h / 2 - h / 2);
  return { x, y, w: Math.min(w, W - 3 - x), h: Math.min(h, H - 3 - y) };
}

const same = (a: Rect | null, b: Rect | null) => a === b || (!!a && !!b && [a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h].every((d) => Math.abs(d) < 0.6));

/** جواله طالب تقليل الحركة: بدون تنقل ولا كتابة */
function useStill(): boolean {
  const [still, setStill] = useState(false);
  useEffect(() => {
    let on = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (on) setStill(v); }).catch(() => undefined);
    return () => { on = false; };
  }, []);
  return still;
}

/** عداد يمشي من ٠ إلى `to`، يبدأ بعد ما توصل الإشارة */
function useCount(to: number, ms: number): number {
  const still = useStill();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (still) { setN(to); return; }
    if (n >= to) return;
    const t = setTimeout(() => setN(n + 1), n ? ms : SETTLE_MS);
    return () => clearTimeout(t);
  }, [n, still]);
  return n;
}

/** ينكتب حرف حرف، ثم يطلع المحل اللي عرفناه */
function Typing({ text, label, then }: { text: string; label?: string; then?: string }) {
  const n = useCount(text.length + 6, 65);
  return (
    <View style={styles.line}>
      {label && <Text style={S.sub}>{label}</Text>}
      <View style={styles.typed}>
        <Text style={styles.typedText} numberOfLines={1}>{text.slice(0, n)}</Text>
        {n < text.length && <View style={styles.caret} />}
      </View>
      {then && <Text style={[styles.chip, n < text.length + 6 && { opacity: 0 }]}>{then}</Text>}
    </View>
  );
}

/** مثل بطاقة التنبيه */
function Alerting() {
  const on = useCount(1, 0) > 0;
  const up = useRef(new Animated.Value(0)).current;
  useEffect(() => { if (on) Animated.timing(up, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(); }, [on]);
  return (
    <Animated.View style={[styles.line, styles.alert, { opacity: up, transform: [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }] }]}>
      <Text style={styles.alertText}>صيدلية</Text>
      <Text style={[styles.alertText, { color: C.sand }]}>700 م</Text>
      <View style={{ flex: 1 }} />
      <Text style={styles.alertText}>بنادول</Text>
    </Animated.View>
  );
}

function Ticking() {
  const on = useCount(1, 0) > 0;
  return (
    <View style={styles.line}>
      <View style={[styles.check, on && { backgroundColor: C.brandFill, borderColor: C.brandFill }]}>{on && <Icon name="check" size={16} color={C.on} />}</View>
      <Text style={[styles.typedText, on && { color: C.sub, textDecorationLine: 'line-through' }]}>بنادول</Text>
    </View>
  );
}

/** المتصفح يعطيها طبقة لحالها */
const LAYER = (Platform.OS === 'web' ? { willChange: 'transform' } : {}) as ViewStyle;

const styles = sheet(() => ({
  hole: { position: 'absolute', borderRadius: 14, borderWidth: 3, borderColor: C.sand, boxShadow: `0px 0px 0px 4000px ${C.dim}`, pointerEvents: 'none' },
  ring: { position: 'absolute', borderRadius: 26, borderWidth: 2, borderColor: C.sand },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none', ...LAYER },
  all: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  card: { position: 'absolute', left: 0, top: 0, ...LAYER, backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 12 },
  tail: { position: 'absolute', width: 14, height: 14, borderRadius: 3, backgroundColor: C.card, transform: [{ rotate: '45deg' }] },
  say: { fontSize: 17, fontWeight: '700', lineHeight: 27, color: C.ink, textAlign: 'right', writingDirection: 'rtl' },
  show: { minHeight: 46, justifyContent: 'center' },
  line: { minHeight: 46, flexDirection: ROW, alignItems: 'center', gap: 10, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, paddingHorizontal: 12 },
  typed: { flex: 1, flexDirection: ROW, alignItems: 'center', gap: 2 },
  typedText: { fontSize: 16, color: C.ink, lineHeight: 26, textAlign: 'right', writingDirection: 'rtl' },
  caret: { width: 2, height: 20, borderRadius: 1, backgroundColor: C.brand },
  chip: { fontSize: 13, fontWeight: '700', color: C.brand, backgroundColor: C.brandSoft, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  alert: { backgroundColor: C.sign, borderColor: C.sign },
  alertText: { fontSize: 16, fontWeight: '700', color: C.on, lineHeight: 26 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.mute, alignItems: 'center', justifyContent: 'center' },
  foot: { flexDirection: ROW, alignItems: 'center', justifyContent: 'space-between' },
  next: { minWidth: 104, minHeight: 44, borderRadius: 10, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  nextText: { color: C.on, fontSize: 16, fontWeight: '700' },
  dots: { flexDirection: ROW, gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.line },
  dotOn: { width: 18, backgroundColor: C.brand },
  skip: { minWidth: 76, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  skipText: { fontSize: 16, fontWeight: '600', color: C.brand },
}));
