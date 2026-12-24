import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { brandPlaces, type BrandTarget } from '../services/brandPlaces';
import { engine } from '../services/engine';
import { Btn } from './parts';
import { S } from './theme';

/** «تقصد كذا؟» (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): أي براند ما ينحفظ لين يقول المستخدم «نعم»، حتى لو كتبه صح */
type Check =
  | { step: 'loading' | 'none' | 'offline'; text: string }
  | { step: 'found'; text: string; target: BrandTarget };

/** نسأل بضغطة زر، مو مع الكتابة: كل سؤال ممكن يصرف طلب Google */
export function useBrandCheck() {
  const [check, setCheck] = useState<Check | null>(null);
  const seq = useRef(0);
  const ask = async (raw: string) => {
    const text = raw.trim();
    if (text.replace(/\s/g, '').length < 2) return;
    const mine = ++seq.current;
    setCheck({ step: 'loading', text });
    const r = await brandPlaces.lookup(text, engine.position);
    // غيّر الاسم أو سكّر قبل ما يوصل الجواب
    if (mine !== seq.current) return;
    setCheck(typeof r === 'string' ? { step: r, text } : { step: 'found', text, target: r });
  };
  const reset = () => { seq.current++; setCheck(null); };
  return { check, ask, reset };
}

export function BrandAsk({ check, onYes, onNo, onRetry }: {
  check: Check;
  onYes: (t: BrandTarget) => void;
  onNo: () => void;
  onRetry: () => void;
}) {
  if (check.step === 'loading') return <Text style={S.sub}>نتأكد من «{check.text}»…</Text>;
  if (check.step === 'found') {
    return (
      <View style={S.card}>
        <Text style={S.h2}>تقصد: {check.target.label}؟</Text>
        <View style={S.row}>
          <Btn title="نعم" kind="primary" onPress={() => onYes(check.target)} flex />
          <Btn title="لا" onPress={onNo} flex />
        </View>
      </View>
    );
  }
  const asTyped: BrandTarget = { kind: 'brand', brandId: `name:${check.text}`, label: check.text };
  return (
    <View style={S.card}>
      <Text style={S.text}>
        {check.step === 'none' ? `ما لقينا محل اسمه «${check.text}».` : `ما قدرنا نتأكد من «${check.text}» الحين.`}
      </Text>
      <View style={S.row}>
        {check.step === 'none'
          ? <Btn title="غيّر المحل" kind="primary" onPress={onNo} flex />
          : <Btn title="جرّب مرة ثانية" kind="primary" onPress={onRetry} flex />}
        <Btn title="احفظه مثل ما كتبته" onPress={() => onYes(asTyped)} flex />
      </View>
    </View>
  );
}
