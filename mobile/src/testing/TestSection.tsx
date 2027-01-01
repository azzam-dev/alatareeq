import { useState } from 'react';
import { View } from 'react-native';
import { formatDetour, formatDistance } from '../../../src/core/compose';
import { CAN_NOTIFY, notify, showNotice } from '../services/device';
import { engine, useEngine, useEngineLive, type CandView } from '../services/engine';
import { Btn, Chip, Chips, Fold, ToggleRow } from '../ui/parts';
import { Text } from '../ui/Text';
import { S } from '../ui/theme';
import { addSamples } from './samples';
import { setTripLogOn, useTripLogOn } from './tripLog';
import { TRIALS, type TrialId } from './trials';

/** أدوات المختبرين، مقفلة. تبقى مفتوحة والمشوار التجريبي شغال عشان يوقفه */
export function TestSection({ onTrip, notifOn }: { onTrip: () => void; notifOn: boolean }) {
  const running = useEngine((st) => st.source) === 'test';
  return (
    <Fold title="مشوار تجريبي وأدوات الاختبار" start={running}>
      <View style={{ gap: 18 }}>
        <TrialTrip />
        <TripLogCard onOpen={onTrip} />
        <View style={S.row}>
          {CAN_NOTIFY && <Btn title="جرّب إشعار" onPress={testNotification} disabled={!notifOn} flex />}
          <Btn title="أضف أمثلة" onPress={addSamples} flex />
        </View>
      </View>
    </Fold>
  );
}

/** مؤقت للاختبار: يسجّل المشاوير (`tripLog.ts`)، وتنعرض في «تفاصيل المشوار» وترتفع لحالها بعد كل مشوار */
function TripLogCard({ onOpen }: { onOpen: () => void }) {
  const on = useTripLogOn();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 4 }}>
        <ToggleRow label="سجّل مشاويري" value={on} onChange={setTripLogOn} />
        <Text style={S.sub}>مسارك والمحلات وردودك ترتفع لنا بعد كل مشوار عشان نراجعها.</Text>
      </View>
      <Btn title="تفاصيل المشوار" onPress={onOpen} />
    </View>
  );
}

/** إشعار بأزراره بعد ٥ ثواني، عشان يلحق يقفل الشاشة */
function testNotification() {
  void notify({ alertId: 'test', title: 'أسواق التميمي · 700 م', body: 'حليب · +2 د', category: 'pass', forceShow: true }, 5);
  showNotice('بعد 5 ثواني يطلع إشعار تجريبي', 'تقدر تقفل الشاشة وتشوفه. اسحبه لتحت أو اضغط عليه مطوّل عشان تشوف الأزرار.');
}

const countAlerts = (n: number) => (n === 0 ? 'بدون تنبيهات' : n === 1 ? 'تنبيه واحد' : n === 2 ? 'تنبيهين' : `${n} تنبيهات`);
const SPEEDS = [1, 5, 10];
const CAND_STATUS: Record<CandView['status'], string> = {
  pending: 'نقيّمه',
  alerted: 'نبّهناك',
  rejected: 'ما يستاهل',
  blocked: 'ما نبّهنا',
  passed: 'تجاوزته',
};

/** «جرّب بدون ما تسوق»: مشوار على شارع العليا بأماكن حقيقية، بسرعة تختارها */
function TrialTrip() {
  const status = useEngineLive();
  const [mult, setMult] = useState(5);
  const [trial, setTrial] = useState<TrialId>('olaya');
  const running = status.source === 'test' && status.test;

  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 2 }}>
        <Text style={S.text}>جرّب بدون ما تسوق</Text>
        <Text style={S.sub}>نمشّيك على طريق حقيقي ونوريك التنبيهات.</Text>
      </View>
      <View style={[S.row, { justifyContent: 'space-between' }]}>
        <Text style={S.text}>الطريق</Text>
        <Chips>
          {(Object.keys(TRIALS) as TrialId[]).map((id) => (
            <Chip key={id} label={TRIALS[id].label} on={(status.test?.trial ?? trial) === id}
              onPress={() => { if (!running) setTrial(id); }} />
          ))}
        </Chips>
      </View>
      <View style={[S.row, { justifyContent: 'space-between' }]}>
        <Text style={S.text}>السرعة</Text>
        <Chips>
          {SPEEDS.map((sp) => (
            <Chip key={sp} label={`×${sp}`} on={(status.test?.multiplier ?? mult) === sp}
              onPress={() => { setMult(sp); engine.setTestSpeed(sp); }} />
          ))}
        </Chips>
      </View>
      {running && status.test ? (
        <>
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={S.text}>{Math.round(status.test.progress * 100)}% من المسار</Text>
            <Text style={S.text}>{Math.round(status.speed * 3.6)} كم/س</Text>
            <Text style={S.text}>{status.trip ? countAlerts(status.trip.alerts) : '—'}</Text>
          </View>
          <Btn title="أوقف المشوار" kind="danger" onPress={() => engine.stopTest()} />
          {status.candidates.length > 0 && (
            <View style={{ gap: 6 }}>
              <Text style={[S.sub, { fontWeight: '700' }]}>قدامك</Text>
              {status.candidates.map((c) => (
                <View key={c.id} style={[S.row, { justifyContent: 'space-between' }]}>
                  <Text style={[S.text, { flex: 1 }]} numberOfLines={1}>{c.name}</Text>
                  <Text style={S.sub}>
                    {formatDistance(c.distance)}{c.detourSeconds != null ? ` · ${formatDetour(c.detourSeconds)}` : ''} · {CAND_STATUS[c.status]}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </>
      ) : (
        <Btn title="ابدأ المشوار التجريبي" kind="primary" onPress={() => engine.startTest(mult, trial)} />
      )}
    </View>
  );
}
