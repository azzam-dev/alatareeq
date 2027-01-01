import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';

/**
 * خط التطبيق: IBM Plex Sans Arabic (رخصة OFL، الملفات في `assets/fonts`). كل كلام في الواجهة يستورد `Text` و`TextInput` من هنا، مو من
 * `react-native`: الخط المضاف له ملف لكل وزن، فالوزن يختار الملف.
 */
export const FONTS = {
  'Plex-400': require('../../assets/fonts/IBMPlexSansArabic_400Regular.ttf'),
  'Plex-600': require('../../assets/fonts/IBMPlexSansArabic_600SemiBold.ttf'),
  'Plex-700': require('../../assets/fonts/IBMPlexSansArabic_700Bold.ttf'),
};

let ready = false;
/** الخط ما وصل (نسخة المتصفح بدون نت): يبقى خط الجوال، والتطبيق يفتح عادي */
export const fontsReady = (ok: boolean) => { ready = ok; };

/** جاهزة من أول: كل كلمة في التطبيق تمر من هنا، والتنسيق الجديد مع كل رسمة ينقرا من أوله */
const FACE = StyleSheet.create({
  regular: { fontFamily: 'Plex-400', fontWeight: 'normal' },
  semi: { fontFamily: 'Plex-600', fontWeight: 'normal' },
  bold: { fontFamily: 'Plex-700', fontWeight: 'normal' },
});

/** آخر وزن انكتب في التنسيق، مثل `flatten` بدون ما نركّب كائن جديد */
function weightOf(style: unknown): string | number | undefined {
  if (!style || typeof style !== 'object') return undefined;
  if (!Array.isArray(style)) return (style as { fontWeight?: string | number }).fontWeight;
  for (let i = style.length - 1; i >= 0; i--) {
    const w = weightOf(style[i]);
    if (w !== undefined) return w;
  }
  return undefined;
}

function face(style: TextProps['style']) {
  if (!ready) return null;
  const w = weightOf(style) ?? 400;
  return w === 'bold' || Number(w) >= 700 ? FACE.bold : Number(w) >= 600 ? FACE.semi : FACE.regular;
}

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={[style, face(style)]} />;
}

export function TextInput({ style, ...rest }: TextInputProps) {
  return <RNTextInput {...rest} style={[style, face(style)]} />;
}
