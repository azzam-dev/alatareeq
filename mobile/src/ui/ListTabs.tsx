import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { C, ROW, sheet } from './theme';

export type ListName = 'mine' | 'family';

/** «مذكرتي | العائلة» مكان عنوان «مذكرة» و«تمت» (صاحب المشروع ٣١ ديسمبر: جنب «مذكرتي»، مو في الإعدادات). `dot`: أحد ينتظر يدخل */
export function ListTabs({ value, onChange, dot }: { value: ListName; onChange: (v: ListName) => void; dot?: boolean }) {
  const tab = (id: ListName, label: string) => (
    <Pressable
      accessibilityRole="tab" accessibilityState={{ selected: value === id }} aria-selected={value === id} accessibilityLabel={label}
      onPress={() => onChange(id)} hitSlop={8} style={[styles.tab, value === id && styles.on]}
    >
      <Text style={[styles.text, value === id && { color: C.ink }]}>{label}</Text>
      {id === 'family' && dot && <View style={styles.dot} accessibilityLabel="فيه طلب دخول" />}
    </Pressable>
  );
  return <View accessibilityRole="tablist" style={styles.row}>{tab('mine', 'مذكرتي')}{tab('family', 'العائلة')}</View>;
}

const styles = sheet(() => ({
  row: { flexDirection: ROW, gap: 22 },
  tab: { flexDirection: ROW, gap: 6, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  on: { borderBottomColor: C.brand },
  text: { fontSize: 25, lineHeight: 38, fontWeight: '700', color: C.mute, writingDirection: 'rtl' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8, backgroundColor: C.badFill },
}));
