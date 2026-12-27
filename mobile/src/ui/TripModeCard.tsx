import { View } from 'react-native';
import { store, useStore, type TripMode } from '../state/store';
import { Btn, Seg } from './parts';
import { Text } from './Text';
import { S } from './theme';

/** النوعين فوق «مذكرة»: ننبهك وأنت تسوق (النظام الأول)، أو تحدد وجهتك وتختار محلاتك قبل ما تمشي */
export function TripModeCard({ onPlan }: { onPlan: () => void }) {
  const mode = useStore((s) => s.tripMode);
  return (
    <>
      <Seg<TripMode> options={[['alerts', 'نبّهني وأنا أسوق'], ['plan', 'رايح لوجهة']]} value={mode} onChange={store.setTripMode} />
      {mode === 'plan' && (
        <View style={S.card}>
          <Text style={S.h2}>وين رايح؟</Text>
          <Text style={S.sub}>حدد وجهتك، ونطلّع لك المحلات اللي على طريقك لكل غرض، وتفتح المشوار كامل في Google Maps.</Text>
          <Btn title="حدد وجهتك" kind="primary" onPress={onPlan} />
          <Text style={S.sub}>تنبيهات الطريق موقفة لين ترجع لـ«نبّهني وأنا أسوق».</Text>
        </View>
      )}
    </>
  );
}
