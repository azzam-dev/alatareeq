import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { City } from '../../../src/core/cities';
import type { CategoryId } from '../../../src/core/types';
import { brandPlaces, type BrandOption, type BrandTarget } from '../services/brandPlaces';
import { whereAmI } from '../services/planner';
import { Btn } from './parts';
import { Text } from './Text';
import { S } from './theme';

/** «تقصد كذا؟» (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): أي براند ما ينحفظ لين يقول المستخدم «نعم»، حتى لو كتبه صح */
type Check =
  | { step: 'loading' | 'none' | 'offline'; text: string }
  | { step: 'found'; text: string; options: BrandOption[] };

/** نسأل بضغطة زر، مو مع الكتابة: كل سؤال ممكن يصرف طلب Google */
export function useBrandCheck() {
  const [check, setCheck] = useState<Check | null>(null);
  const seq = useRef(0);
  const last = useRef<{ city?: City; item?: CategoryId[] }>({});
  /** `city`: المدينة المكتوبة في الجملة. `item`: فئات الغرض. «جرّب مرة ثانية» بدونها تاخذ آخر سؤال */
  const ask = async (raw: string, hint = last.current) => {
    last.current = hint;
    const text = raw.trim();
    if (text.replace(/\s/g, '').length < 2) return;
    const mine = ++seq.current;
    setCheck({ step: 'loading', text });
    const r = await brandPlaces.lookup(text, { ...hint, me: hint.city ? null : await whereAmI() });
    // غيّر الاسم أو سكّر قبل ما يوصل الجواب
    if (mine !== seq.current) return;
    setCheck(typeof r === 'string' ? { step: r, text } : { step: 'found', text, options: r });
  };
  const reset = () => { seq.current++; setCheck(null); };
  return { check, ask, reset };
}

const branches = (n: number) => (n === 2 ? 'فرعين' : n <= 10 ? `${n} فروع` : `${n} فرع`);

export function BrandAsk({ check, onYes, onNo, onRetry }: {
  check: Check;
  onYes: (t: BrandTarget) => void;
  onNo: () => void;
  onRetry: () => void;
}) {
  if (check.step === 'loading') return <Text style={S.sub}>نتأكد من «{check.text}»…</Text>;
  if (check.step === 'found' && check.options.length === 1 && !check.options[0].similar) {
    const [o] = check.options;
    return (
      <View style={S.card}>
        <Text style={S.h2}>تقصد: {o.target.label}؟</Text>
        {o.where && <Text style={S.sub}>{o.count > 1 ? `لقينا ${branches(o.count)}، أقربها: ${o.where}` : o.where}</Text>}
        <View style={S.row}>
          <Btn title="نعم" kind="primary" onPress={() => onYes(o.target)} flex />
          <Btn title="لا" onPress={onNo} flex />
        </View>
      </View>
    );
  }
  if (check.step === 'found') {
    const similar = !!check.options[0]?.similar;
    return (
      <View style={S.card}>
        <Text style={S.h2}>{similar ? `ما لقينا «${check.text}» بالضبط` : 'أي واحد تقصد؟'}</Text>
        {similar && <Text style={S.sub}>لو تقصد واحد من هذي اختره، ولو هو في مدينة ثانية اكتب اسمها معه.</Text>}
        {check.options.map((o, i) => (
          <Btn key={`${i}-${o.target.label}`} title={o.where ? `${o.target.label} · ${o.where}` : o.target.label} onPress={() => onYes(o.target)} />
        ))}
        <Btn title="ولا واحد" kind="ghost" onPress={onNo} />
      </View>
    );
  }
  const asTyped: BrandTarget = { kind: 'brand', brandId: `name:${check.text}`, label: check.text };
  return (
    <View style={S.card}>
      <Text style={S.text}>
        {check.step === 'none' ? `ما لقينا محل اسمه «${check.text}». لو هو في مدينة ثانية اكتب اسمها معه.` : `ما قدرنا نتأكد من «${check.text}» الحين.`}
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
