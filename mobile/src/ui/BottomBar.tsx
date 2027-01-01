import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { spot, type Spot } from './tourSpots';
import { C, ROW, sheet } from './theme';

/** الشريط اللي تحت: «مذكرة» و+ و«تمت». الزائر يشوف نفسه (`VisitorScreen`) */
export const BottomBar = memo(function BottomBar({ on, onNotes, onAdd, onDone }: { dark: boolean; on: 'notes' | 'done' | null; onNotes: () => void; onAdd: () => void; onDone: () => void }) {
  return (
    <SafeAreaView edges={['bottom']} style={styles.bar}>
      <View style={{ flexDirection: ROW, alignItems: 'center' }}>
        <TabButton label="مذكرة" icon="list" on={on === 'notes'} onPress={onNotes} />
        <View style={styles.plusSlot}>
          <Pressable
            accessibilityRole="button" accessibilityLabel="أضف تذكير" onPress={onAdd} ref={spot('add')}
            style={({ pressed }) => [styles.plus, pressed && { transform: [{ scale: 0.94 }] }]}
          >
            <Icon name="plus" size={26} color={C.on} />
          </Pressable>
        </View>
        <TabButton at="done" label="تمت" icon="check" on={on === 'done'} onPress={onDone} />
      </View>
    </SafeAreaView>
  );
});

function TabButton({ label, icon, on, onPress, at }: { at?: Spot; label: string; icon: IconName; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress} style={styles.tab}>
      <View ref={at && spot(at)} collapsable={false} style={styles.tabIn}>
        <Icon name={icon} color={on ? C.brand : C.sub} />
        <Text style={[styles.tabText, on && { color: C.brand, fontWeight: '700' }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = sheet(() => ({
  bar: { borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabIn: { alignItems: 'center', gap: 2 },
  tabText: { fontSize: 13, color: C.sub },
  plusSlot: { width: 84, alignItems: 'center' },
  plus: { width: 64, height: 44, borderRadius: 10, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center' },
}));
