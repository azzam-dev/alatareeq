import { Text, TextInput, View } from 'react-native';
import type { BrandTarget } from '../services/brandPlaces';
import { BrandAsk, useBrandCheck } from './BrandAsk';
import { Btn } from './parts';
import { C, S } from './theme';

/** «براند أو اسم»: يكتب الاسم، «تأكد من الاسم»، ثم «تقصد: دانكن دونتس؟». ما يصير محل التذكير إلا بعد «نعم» */
export function BrandField({ value, confirmed, onChange, onConfirm }: {
  value: string;
  /** أكده المستخدم (أو كان محل التذكير من قبل) */
  confirmed: boolean;
  onChange: (text: string) => void;
  onConfirm: (t: BrandTarget) => void;
}) {
  const { check, ask, reset } = useBrandCheck();
  const start = () => { if (!confirmed) void ask(value); };
  return (
    <View style={{ gap: 8 }}>
      <TextInput
        style={S.input} value={value} onChangeText={(v) => { reset(); onChange(v); }} onSubmitEditing={start}
        returnKeyType="search" placeholder="اكتب اسم المحل" placeholderTextColor={C.sub}
      />
      {confirmed && <Text style={[S.sub, { color: C.brand, fontWeight: '600' }]}>✓ {value}</Text>}
      {!confirmed && !check && <Btn title="تأكد من الاسم" onPress={start} disabled={value.replace(/\s/g, '').length < 2} />}
      {!confirmed && check && (
        <BrandAsk check={check} onYes={(t) => { reset(); onConfirm(t); }} onNo={reset} onRetry={() => void ask(check.text)} />
      )}
    </View>
  );
}
