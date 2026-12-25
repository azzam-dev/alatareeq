import { Text, View } from 'react-native';
import { usePlan } from '../services/planner';
import { store, useStore, type TripMode } from '../state/store';
import { Btn, Seg } from './parts';
import { S } from './theme';

/** النوعين فوق «مذكرة»: ننبهك وأنت تسوق (النظام الأول)، أو تحدد وجهتك وتختار محلاتك قبل ما تمشي */
export function TripModeCard({ onPlan }: { onPlan: () => void }) {
  const mode = useStore((s) => s.tripMode);
  const plan = usePlan();
  // خطة محفوظة ما انفتحت للحين: النقاط ما انحسبت، فنعد المختار
  const n = plan.stops.length || new Set(Object.values(plan.picks).map((p) => p.id)).size;
  return (
    <>
      <Seg<TripMode> options={[['alerts', 'نبّهني وأنا أسوق'], ['plan', 'رايح لوجهة']]} value={mode} onChange={store.setTripMode} />
      {mode === 'plan' && (
        <View style={S.card}>
          <Text style={S.h2}>{plan.dest ? `رايح: ${plan.dest.name}` : 'وين رايح؟'}</Text>
          <Text style={S.sub}>
            {plan.dest
              ? n ? `محلاتك: ${n}. افتح المشوار وكمّل.` : 'اختر المحلات اللي تمرها على طريقك.'
              : 'حدد وجهتك، ونطلّع لك المحلات اللي على طريقك لكل غرض، وتفتح المشوار كامل في Google Maps.'}
          </Text>
          <Btn title={plan.dest ? 'افتح المشوار' : 'حدد وجهتك'} kind="primary" onPress={onPlan} />
          <Text style={S.sub}>تنبيهات الطريق موقفة لين ترجع لـ«نبّهني وأنا أسوق».</Text>
        </View>
      )}
    </>
  );
}
