import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { engine, isMoving, useEngine, type ActiveAlert } from '../services/engine';
import { C, ROW } from './theme';

interface Action { action: string; label: string }

const ACTIONS: Action[] = [{ action: 'go', label: 'اذهب' }, { action: 'no', label: 'لا' }];
/** «لا» وأنت واقف تفرّق بين إنك ما تبي هالمحل، أو ما تبي تخلّص الغرض بهالمشوار أصلًا، أو المحل سكّر نهائيًا */
const NO_ACTIONS: Action[] = [
  { action: 'notHere', label: 'مو هذا المحل' }, { action: 'later', label: 'مو بهالمشوار' },
  { action: 'done', label: 'جبته خلاص' }, { action: 'closed', label: 'المحل مقفل' }, { action: 'back', label: 'رجوع' },
];

/** وأنت تسوق ضغطة وحدة تكفي: «لا» = مو هذا المحل، والغرض ينبه عند غيره */
export function AlertCard({ alert }: { alert: ActiveAlert }) {
  const moving = isMoving(useEngine());
  const [no, setNo] = useState(false);
  const bg = C.sign;
  const press = (action: string) => {
    if (action === 'no' && moving) engine.respond(alert.id, 'notHere');
    else if (action === 'no' || action === 'back') setNo(action === 'no');
    else engine.respond(alert.id, action);
  };
  return (
    <View style={[styles.sign, { backgroundColor: bg }]} accessibilityRole="alert" accessibilityLabel={[alert.label, alert.title].filter(Boolean).join(': ')}>
      {alert.label && <Text style={styles.label}>{alert.label}</Text>}
      <View style={[styles.line, { justifyContent: 'space-between', alignItems: 'baseline' }]}>
        <Text style={styles.name}>{alert.title}</Text>
        {alert.distanceText && <Text style={styles.dist}>{alert.distanceText}</Text>}
      </View>
      <Text style={styles.sub}>{alert.sub}</Text>
      <View style={[styles.line, styles.actions, no && { flexWrap: 'wrap' }]}>
        {(no ? NO_ACTIONS : ACTIONS).map((a, i) => (
          <Pressable key={a.action} accessibilityRole="button" onPress={() => press(a.action)}
            style={({ pressed }) => [styles.action, no && styles.actionHalf, i === 0 && styles.actionMain, pressed && { opacity: 0.8 }]}>
            <Text style={[styles.actionText, i === 0 && { color: bg }]}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;

const styles = StyleSheet.create({
  sign: { borderRadius: 16, padding: 14, gap: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  line: { flexDirection: ROW, gap: 10 },
  label: { ...rtl, color: '#FFFFFF', opacity: 0.9, fontSize: 13 },
  name: { ...rtl, color: '#FFFFFF', fontSize: 25, fontWeight: '700', flexShrink: 1 },
  dist: { color: '#FFFFFF', fontSize: 25, fontWeight: '700' },
  sub: { ...rtl, color: '#FFFFFF', fontSize: 18, marginBottom: 6 },
  actions: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.25)', paddingTop: 10 },
  action: { flex: 1, minHeight: 52, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  actionMain: { backgroundColor: '#FFFFFF' },
  // خيارات «لا»: اثنين في الصف
  actionHalf: { flexBasis: '45%', flexGrow: 1 },
  actionText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', textAlign: 'center' },
});
