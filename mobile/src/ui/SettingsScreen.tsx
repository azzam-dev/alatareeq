import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { learningText, NO_LEARNING, settleIfOver } from '../../../src/core/alertLearning';
import { formatDetour, formatDistance, targetLabel } from '../../../src/core/compose';
import type { Settings } from '../../../src/core/types';
import { savedName } from '../../../src/core/readableName';
import { CAN_NOTIFY, confirmDelete, notificationPermission, notify, requestNotifications, showNotice, testVoice } from '../services/device';
import { TRIALS, type TrialId } from '../mock/trials';
import { engine, useEngine, type CandView } from '../services/engine';
import { planner } from '../services/planner';
import { brandPlaces } from '../services/brandPlaces';
import { tilePlaces } from '../services/places';
import { forgetMine, undoClosed, useMyClosed } from '../services/closedPlaces';
import { setTripLogOn, useTripLogOn } from '../services/tripLog';
import { store, useStore } from '../state/store';
import { formatClock } from './format';
import { Btn, Chip, Chips, LinkBtn, Rows, ScreenHeader, Stepper, ToggleRow } from './parts';
import { addSamples } from './samples';
import { Text } from './Text';
import { C, S } from './theme';

type Perm = 'granted' | 'denied' | 'undetermined';
const PERM_TEXT: Record<Perm, string> = { granted: 'مسموح', denied: 'مرفوض', undetermined: 'ما انطلب بعد' };
const permColor = (p: Perm) => ({ granted: C.brand, denied: C.bad, undetermined: C.sub })[p];

/** عنوان مجموعة: أبعد عن اللي فوقه من كرته، عشان تبان كل مجموعة لحالها */
const GROUP = { marginTop: 18 };

/** «23:00» ← الساعة */
const hourOf = (hhmm: string) => Number(hhmm.split(':')[0]) || 0;
const hhmm = (h: number) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
const clock = (hhmmText: string) => formatClock(new Date(2026, 0, 1, hourOf(hhmmText)).getTime());

export function SettingsScreen({ onBack, onTrip }: { onBack: () => void; onTrip: () => void }) {
  const s = useStore((st) => st.settings);
  const dark = useStore((st) => st.dark);
  const learned = useLearned();
  const set = (patch: Partial<Settings>) => store.setSettings(patch);
  const [notif, setNotif] = useState<Perm>('undetermined');
  const [geo, setGeo] = useState<Perm>('undetermined');

  const refresh = useCallback(async () => {
    setNotif(await notificationPermission());
    try { setGeo((await Location.getForegroundPermissionsAsync()).status as Perm); } catch { /* تجاهل */ }
  }, []);

  useEffect(() => {
    void refresh();
    // لو رجع من إعدادات الجوال نحدّث حالة الصلاحيات
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);

  // المتصفح يسأل عن الموقع بنافذته، والجواب يوصل بعد ما نطلبه: نحدّث الحالة لما يوصل
  const { source, waitingFix, gpsError } = useEngine();
  useEffect(() => { void refresh(); }, [refresh, source, waitingFix, gpsError]);

  const askGeo = async () => {
    if (geo === 'denied') {
      // المتصفح ما يفتح إعداداته من الصفحة، فنقول له وين
      if (Platform.OS === 'web') showNotice('الموقع مقفل على هالصفحة', 'اسمح بالموقع من إعدادات المتصفح لهالصفحة، ثم حدّثها.');
      else Linking.openSettings().catch(() => undefined);
      return;
    }
    await engine.startGps();
    await refresh();
  };

  const askNotif = async () => {
    if (notif === 'denied') { Linking.openSettings().catch(() => undefined); return; }
    setNotif(await requestNotifications());
  };

  const testNotification = () => {
    void notify({ alertId: 'test', title: 'أسواق التميمي · 700 م', body: 'حليب · +2 د', category: 'pass', forceShow: true }, 5);
    showNotice('بعد 5 ثواني يطلع إشعار تجريبي', 'تقدر تقفل الشاشة وتشوفه. اسحبه لتحت أو اضغط عليه مطوّل عشان تشوف الأزرار.');
  };

  const reset = () => confirmDelete('نحذف كل تذاكيرك وإعداداتك ومشاويرك من هالجوال؟', 'ما تقدر ترجعها بعدين.', () => {
    engine.forget();
    planner.clear();
    forgetMine();
    brandPlaces.forget();
    tilePlaces.forget();
    store.resetAll();
  });

  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="الإعدادات" onBack={onBack} />

      <Text style={[S.h2, GROUP]}>الصلاحيات</Text>
      <Rows>
        <PermRow label="الموقع" note="ننبهك والتطبيق مفتوح بس." perm={geo} onAsk={() => void askGeo()} />
        {CAN_NOTIFY
          ? <PermRow label="الإشعارات" perm={notif} onAsk={() => void askNotif()} />
          : <Text style={S.sub}>الإشعارات ما توصل من المتصفح. التنبيه يطلع لك في الصفحة نفسها وهي مفتوحة.</Text>}
      </Rows>

      <Text style={[S.h2, GROUP]}>التنبيهات</Text>
      <Rows>
        <View style={{ gap: 4 }}>
          <ToggleRow label="اقرأ التنبيه بصوت" value={s.speak} onChange={(v) => set({ speak: v })} />
          <LinkBtn title="جرّب الصوت" onPress={testVoice} />
        </View>
        <QuietHours />
        {learned && (
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={[S.sub, { flex: 1 }]}>{learned}</Text>
            <LinkBtn title="رجّع مثل أول" onPress={() => store.setAlertLearning(() => NO_LEARNING)} />
          </View>
        )}
      </Rows>

      <Text style={[S.h2, GROUP]}>الشكل</Text>
      <Rows>
        <ToggleRow label="الوضع الداكن" value={dark} onChange={store.setDark} />
      </Rows>

      <Preferences />
      <ClosedPlaces />

      <Text style={[S.h2, GROUP]}>بياناتك</Text>
      <Rows>
        <Text style={S.text}>أغراضك محفوظة على جوالك بس.</Text>
        <Fold title="وش نرسل من جوالك؟">
          {SENT.map((line) => <Text key={line} style={S.sub}>{line}</Text>)}
        </Fold>
        <DangerLink title="احذف كل بياناتي" onPress={reset} />
      </Rows>

      <View style={GROUP}><Rows><TestTools onTrip={onTrip} notifOn={notif === 'granted'} onNotif={testNotification} /></Rows></View>

      <Text style={[S.sub, { textAlign: 'center' }]}>عالطريق · نسخة تجريبية</Text>
    </ScrollView>
  );
}

/** نفس كل اللي يطلع من الجوال، كل حالة بسطر */
const SENT = [
  'وأنت تسوق: منطقتك التقريبية (مربع 1.5 كم) وأنواع المحلات اللي تحتاجها، مو أغراضك.',
  'لو كتبت اسم محل: اسمه ومنطقتك (مربع 12 كم)، أو موقعك لو ما لقيناه فيها.',
  'في «رايح لوجهة»: بداية مشوارك ووجهتك ومحلاتك، لـ OpenStreetMap وGoogle عشان الطريق ووقته.',
  'لو بلّغت إن محل مقفل: المحل ومكانه، ورقم عشوائي لجوالك.',
  'لو شغّلت «سجّل مشاويري»: مسارك والمحلات وردودك.',
  'لو قلت غرضك بصوتك: متصفح جوالك يحوّله لكلام (ممكن عن طريق Apple أو Google)، وحنا ما نسجّله.',
];

/** وش تغيّر في التنبيهات من استخدامه (`src/core/alertLearning.ts`). `null` = ما تغيّر شي، فما يبان */
function useLearned(): string | null {
  const learning = useStore((s) => s.alertLearning);
  const reminders = useStore((s) => s.reminders);
  return useMemo(() => learningText(settleIfOver(learning, reminders, Date.now())), [learning, reminders]);
}

/** وقت الراحة بسطر واحد، والساعات تنفتح لو يبي يغيّرها */
function QuietHours() {
  const s = useStore((st) => st.settings);
  const [edit, setEdit] = useState(false);
  const move = (key: 'quietStart' | 'quietEnd', by: number) => store.setSettings({ [key]: hhmm(hourOf(s[key]) + by) });
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 4 }}>
        <ToggleRow label="لا تنبهني وقت الراحة" value={s.quietEnabled} onChange={(v) => store.setSettings({ quietEnabled: v })} />
        {s.quietEnabled && (
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={S.sub}>من {clock(s.quietStart)} إلى {clock(s.quietEnd)}</Text>
            <LinkBtn title={edit ? 'تم' : 'غيّر الوقت'} onPress={() => setEdit(!edit)} />
          </View>
        )}
      </View>
      {s.quietEnabled && edit && (
        <>
          <Stepper label="يبدأ الساعة" show={clock(s.quietStart)} onMinus={() => move('quietStart', -1)} onPlus={() => move('quietStart', 1)} />
          <Stepper label="ينتهي الساعة" show={clock(s.quietEnd)} onMinus={() => move('quietEnd', -1)} onPlus={() => move('quietEnd', 1)} />
        </>
      )}
    </View>
  );
}

/** أدوات المختبرين، مقفلة. تبقى مفتوحة والمشوار التجريبي شغال عشان يوقفه */
function TestTools({ onTrip, notifOn, onNotif }: { onTrip: () => void; notifOn: boolean; onNotif: () => void }) {
  const running = useEngine().source === 'test';
  return (
    <Fold title="مشوار تجريبي وأدوات الاختبار" start={running}>
      <View style={{ gap: 18 }}>
        <TrialTrip />
        <TripLogCard onOpen={onTrip} />
        <View style={S.row}>
          {CAN_NOTIFY && <Btn title="جرّب إشعار" onPress={onNotif} disabled={!notifOn} flex />}
          <Btn title="أضف أمثلة" onPress={addSamples} flex />
        </View>
      </View>
    </Fold>
  );
}

/** شي ما يحتاجه كل مرة: سطر واحد ينفتح بضغطة */
function Fold({ title, start = false, children }: { title: string; start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} hitSlop={8}
        style={[S.row, { justifyContent: 'space-between' }]}
      >
        <Text style={S.text}>{title}</Text>
        <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>{open ? 'إخفاء' : 'عرض'}</Text>
      </Pressable>
      {open && children}
    </View>
  );
}

/** الحذف كلام أحمر هادي مو زر أحمر كبير: ما يستخدمه إلا نادر، وله تأكيد */
function DangerLink({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [{ alignSelf: 'center', padding: 8 }, pressed && { opacity: 0.6 }]}>
      <Text style={{ color: C.bad, fontSize: 15, fontWeight: '700', writingDirection: 'rtl' }}>{title}</Text>
    </Pressable>
  );
}

/** مؤقت للاختبار: يسجّل المشاوير (`services/tripLog.ts`)، وتنعرض في «تفاصيل المشوار» وترتفع لحالها بعد كل مشوار */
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

/** محلات بلّغت إنها مقفلة نهائيًا (`services/closedPlaces.ts`)، وترجّعها لو غلطت */
function ClosedPlaces() {
  const mine = useMyClosed();
  const list = useMemo(() => Object.entries(mine).sort((a, b) => b[1].at - a[1].at), [mine]);
  if (!list.length) return null;
  return (
    <>
      <View style={[GROUP, { gap: 2 }]}>
        <Text style={S.h2}>محلات بلّغت إنها مقفلة</Text>
        <Text style={S.sub}>ما ننبهك عنها. لو غلطت اضغط ✕.</Text>
      </View>
      <View style={[S.list, { paddingVertical: 14, gap: 12 }]}>
        {list.map(([id, r]) => (
          <View key={id} style={[S.row, { justifyContent: 'space-between', gap: 12 }]}>
            <Text style={[S.text, { flex: 1 }]}>{savedName(r.title ?? r.name)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`رجّع ${savedName(r.title ?? r.name)}`} hitSlop={10} onPress={() => undoClosed(id)}>
              <Text style={{ color: C.sub, fontSize: 18, fontWeight: '700' }}>✕</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </>
  );
}

/** «الغرض ← المحل» اللي اختاره المستخدم بنفسه في المحرر (`src/core/learned.ts`). ما يبان إلا لو فيه شي */
function Preferences() {
  const learned = useStore((st) => st.learned);
  const prefs = useMemo(() => Object.entries(learned).sort((a, b) => b[1].at - a[1].at), [learned]);
  if (!prefs.length) return null;
  return (
    <>
      <View style={[GROUP, { gap: 2 }]}>
        <Text style={S.h2}>محلات اخترتها لأغراضك</Text>
        <Text style={S.sub}>نستخدمها كل مرة. لو غيّرت رايك اضغط ✕.</Text>
      </View>
      <View style={[S.list, { paddingVertical: 14, gap: 12 }]}>
        {prefs.map(([key, p]) => (
          <View key={key} style={[S.row, { justifyContent: 'space-between', gap: 12 }]}>
            <Text style={[S.text, { flex: 1 }]}>{p.item} ← {targetLabel(p.target)}</Text>
            <Pressable
              accessibilityRole="button" accessibilityLabel={`رجّع ${p.item} للافتراضي`} hitSlop={10}
              onPress={() => store.setLearned(key, null)}
            >
              <Text style={{ color: C.sub, fontSize: 18, fontWeight: '700' }}>✕</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </>
  );
}

function PermRow({ label, note, perm, onAsk }: { label: string; note?: string; perm: Perm; onAsk: () => void }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={[S.row, { justifyContent: 'space-between' }]}>
        <Text style={[S.text, { flex: 1 }]}>{label}</Text>
        <Text style={[S.sub, { color: permColor(perm), fontWeight: '600' }]}>{PERM_TEXT[perm]}</Text>
        {perm !== 'granted' && <Btn title={perm !== 'denied' ? 'فعّل' : Platform.OS === 'web' ? 'كيف أفعّله؟' : 'افتح الإعدادات'} onPress={onAsk} />}
      </View>
      {note && <Text style={S.sub}>{note}</Text>}
    </View>
  );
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
  const status = useEngine();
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
