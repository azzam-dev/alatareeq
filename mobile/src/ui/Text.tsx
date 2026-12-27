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

function face(style: TextProps['style']) {
  if (!ready) return null;
  const w = String(StyleSheet.flatten(style)?.fontWeight ?? '400');
  const family = w === 'bold' || Number(w) >= 700 ? 'Plex-700' : Number(w) >= 600 ? 'Plex-600' : 'Plex-400';
  return { fontFamily: family, fontWeight: 'normal' as const };
}

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={[style, face(style)]} />;
}

export function TextInput({ style, ...rest }: TextInputProps) {
  return <RNTextInput {...rest} style={[style, face(style)]} />;
}
