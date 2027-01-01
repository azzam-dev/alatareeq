import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { C } from './theme';

export type IconName = 'list' | 'check' | 'sliders' | 'pin' | 'trash' | 'back' | 'plus' | 'close' | 'down' | 'lock';

/**
 * أيقونات التطبيق، مرسومة بمربعات عادية بخط واحد: بدون مكتبة، ونفس الشكل على iPhone والمتصفح (الرموز مثل ⚙ و🗺 يختلف شكلها من جوال لجوال
 * وما تاخذ لوننا). الرسم على شبكة ٢٤.
 */
export function Icon({ name, size = 22, color = C.ink }: { name: IconName; size?: number; color?: string }) {
  const k = size / 24;
  const line = 2 * k;
  /** شكل بمكانه على الشبكة */
  const at = (left: number, top: number, width: number, height: number, style?: ViewStyle, key?: string): ReactNode => (
    <View key={key ?? `${left},${top}`} style={[{ position: 'absolute', left: left * k, top: top * k, width: width * k, height: height * k }, style]} />
  );
  const bar = (left: number, top: number, width: number, height = 2) => at(left, top, width, height, { backgroundColor: color, borderRadius: k });
  const dot = (left: number, top: number, d: number) => at(left, top, d, d, { backgroundColor: color, borderRadius: d * k });
  const ring: ViewStyle = { borderWidth: line, borderColor: color };

  const shapes: Record<IconName, ReactNode[]> = {
    list: [5, 11, 17].flatMap((y) => [bar(3, y, 12), dot(18, y - 0.5, 3)]),
    check: [at(8.2, 3, 7.5, 14, { borderRightWidth: line * 1.2, borderBottomWidth: line * 1.2, borderColor: color, transform: [{ rotate: '45deg' }] })],
    sliders: [bar(3, 7, 18), dot(13, 4.5, 7), bar(3, 15.5, 18), dot(4, 13, 7)],
    pin: [
      at(4.5, 2.5, 15, 15, { ...ring, borderTopLeftRadius: 7.5 * k, borderTopRightRadius: 7.5 * k, borderBottomLeftRadius: 7.5 * k, transform: [{ rotate: '45deg' }] }),
      dot(9.5, 7.5, 5),
    ],
    trash: [
      bar(9, 2.5, 6), bar(4, 5.5, 16),
      at(6, 9, 12, 12, { ...ring, borderTopWidth: 0, borderBottomLeftRadius: 3.5 * k, borderBottomRightRadius: 3.5 * k }),
    ],
    back: [bar(4, 11, 15), at(10.5, 7.5, 9, 9, { borderTopWidth: line, borderRightWidth: line, borderColor: color, transform: [{ rotate: '45deg' }] })],
    close: [
      at(11, 3, 2.4, 18, { backgroundColor: color, borderRadius: k, transform: [{ rotate: '45deg' }] }, 'a'),
      at(11, 3, 2.4, 18, { backgroundColor: color, borderRadius: k, transform: [{ rotate: '-45deg' }] }, 'b'),
    ],
    down: [at(8, 5.5, 9, 9, { borderRightWidth: line, borderBottomWidth: line, borderColor: color, transform: [{ rotate: '45deg' }] })],
    lock: [at(7.5, 3, 9, 11, { ...ring, borderTopLeftRadius: 4.5 * k, borderTopRightRadius: 4.5 * k, borderBottomWidth: 0 }), at(4.5, 10.5, 15, 10.5, { ...ring, borderRadius: 3 * k })],
    plus: [at(11, 4, 2, 16, { backgroundColor: color, borderRadius: k }), bar(4, 11, 16)],
  };
  return <View style={{ width: size, height: size }}>{shapes[name]}</View>;
}
