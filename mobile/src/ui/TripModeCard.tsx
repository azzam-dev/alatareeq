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
      <Seg<TripMode> options={[['alerts', 'نبّهني وأنا أسوق'], ['plan', 'رايح لوجهة']]} value={mode} onChange={store.setTripMode} spots={{ alerts: 'drive', plan: 'go' }} />
      {mode === 'plan' && (
        <View style={S.card}>
          <Text style={S.h2}>وين رايح؟</Text>
          <Text style={S.sub}>نطلّع لك محلات أغراضك اللي على طريقك.</Text>
          <Btn title="حدد وجهتك" kind="primary" onPress={onPlan} />
        </View>
      )}
    </>
  );
}
