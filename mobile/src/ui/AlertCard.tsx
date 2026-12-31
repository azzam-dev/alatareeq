import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { engine, isMoving, useEngine, type ActiveAlert } from '../services/engine';
import { useCalm } from './parts';
import { Text } from './Text';
import { C, ROW, sheet } from './theme';

interface Action { action: string; label: string }

const ACTIONS: Action[] = [{ action: 'go', label: 'اذهب' }, { action: 'no', label: 'لا' }];
/** «لا» وأنت واقف: زرين بس و«رجوع» صغيرة تحتهم (صاحب المشروع: خمسة أزرار زحمة). المحل المقفل يتبلّغ عنه من `GoCheckCard`، واللي جبته تعلّمه من «مذكرة» */
const NO_ACTIONS: Action[] = [{ action: 'notHere', label: 'مو هذا المحل' }, { action: 'later', label: 'مو بهالمشوار' }];

/** وأنت تسوق ضغطة وحدة تكفي: «لا» = مو هذا المحل، والغرض ينبه عند غيره */
export function AlertCard({ alert }: { alert: ActiveAlert }) {
  const moving = isMoving(useEngine());
  const [no, setNo] = useState(false);
  const calm = useCalm(no ? 'no' : '');
  const bg = C.sign;
  const press = (action: string) => {
    if (action === 'no' && (moving || alert.urgent)) engine.respond(alert.id, 'notHere');
    else if (action === 'no') setNo(true);
    else engine.respond(alert.id, action);
  };
  return (
    <View style={[styles.sign, { backgroundColor: bg }]} accessibilityRole="alert" accessibilityLabel={[alert.label, alert.title].filter(Boolean).join(': ')}>
      <View style={styles.frame}>
        {alert.label && <Text style={styles.label}>{alert.label}</Text>}
        {alert.urgent ? (
          // «مستعجل من نورة: خبز»: الغرض أول، والمحل ومسافته تحته
          <>
            <Text style={styles.name}>{alert.title}</Text>
            <View style={[styles.line, { justifyContent: 'space-between', alignItems: 'baseline' }]}>
              <Text style={[styles.sub, { flexShrink: 1 }]}>{alert.sub}</Text>
              {alert.distanceText && <Text style={[styles.dist, { fontSize: 20 }]}>{alert.distanceText}</Text>}
            </View>
          </>
        ) : (
          <>
            <View style={[styles.line, { justifyContent: 'space-between', alignItems: 'baseline' }]}>
              <Text style={styles.name}>{alert.title}</Text>
              {alert.distanceText && <Text style={styles.dist}>{alert.distanceText}</Text>}
            </View>
            <Text style={styles.sub}>{alert.sub}</Text>
          </>
        )}
        <View style={[styles.line, styles.actions]}>
          {(no ? NO_ACTIONS : ACTIONS).map((a, i) => (
            <Pressable key={a.action} accessibilityRole="button" onPress={calm(() => press(a.action))}
              style={({ pressed }) => [styles.action, i === 0 && styles.actionMain, pressed && { opacity: 0.8 }]}>
              <Text style={[styles.actionText, i === 0 && { color: C.onSand }]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
        {no && (
          <Pressable accessibilityRole="button" onPress={calm(() => setNo(false))} style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}>
            <Text style={styles.backText}>رجوع</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;

const styles = sheet(() => ({
  // لوحة طريق: إطار أبيض داخل اللون، وأسماء يمين ومسافات يسار
  sign: { borderRadius: 14, padding: 5, shadowColor: C.shadow, shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  frame: { borderWidth: 2, borderColor: C.on, borderRadius: 10, padding: 12, gap: 4 },
  line: { flexDirection: ROW, gap: 10 },
  label: { ...rtl, color: C.on, opacity: 0.9, fontSize: 13 },
  name: { ...rtl, color: C.on, fontSize: 25, fontWeight: '700', flexShrink: 1 },
  // ما تنضغط: مع اسم طويل كانت «250 م» تنكسر على سطرين
  dist: { color: C.sand, fontSize: 25, fontWeight: '700', flexShrink: 0 },
  sub: { ...rtl, color: C.on, fontSize: 18, marginBottom: 6 },
  actions: { paddingTop: 6 },
  action: { flex: 1, minHeight: 52, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  actionMain: { backgroundColor: C.sand },
  actionText: { color: C.on, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  back: { alignSelf: 'center', minHeight: 40, paddingHorizontal: 24, justifyContent: 'center', marginBottom: -6 },
  backText: { color: C.on, fontSize: 15, fontWeight: '600' },
}));
