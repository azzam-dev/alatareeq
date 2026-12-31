import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { learningText, NO_LEARNING, settleIfOver } from '../../../src/core/alertLearning';
import { targetLabel } from '../../../src/core/compose';
import type { Settings } from '../../../src/core/types';
import { savedName } from '../../../src/core/readableName';
import { CAN_NOTIFY, confirmDelete, notificationPermission, notify, requestNotifications, showNotice, testVoice } from '../services/device';
import { engine, useEngine } from '../services/engine';
import { planner } from '../services/planner';
import { brandPlaces } from '../services/brandPlaces';
import { tilePlaces } from '../services/places';
import { alwaysAllowed, askAlways, LOCKED_ALERTS, type AlwaysState } from '../services/driveLocation';
import { forgetMine, undoClosed, useMyClosed } from '../services/closedPlaces';
import { useHomeScreen } from '../services/homeScreen';
import { voiceSupported } from '../services/voiceInput';
import { CONTACT_EMAIL, PRIVACY_URL } from '../links';
import { store, useStore } from '../state/store';
import { TEST_SENT, TestSection, VERSION_TEXT } from '../testing/screens';
import { TEST_TOOLS } from '../testing/tools';
import { formatClock } from './format';
import { HomeBtn } from './HomeBtn';
import { Btn, Fold, LinkBtn, Rows, ScreenHeader, Stepper, ToggleRow } from './parts';
import { Text } from './Text';
import { C, S } from './theme';
import app from '../../app.json';

const VERSION: string = app.expo.version;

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
  const { state: home } = useHomeScreen();
  const set = (patch: Partial<Settings>) => store.setSettings(patch);
  const [notif, setNotif] = useState<Perm>('undetermined');
  const [geo, setGeo] = useState<Perm>('undetermined');
  const [always, setAlways] = useState<AlwaysState>(null);

  const refresh = useCallback(async () => {
    setNotif(await notificationPermission());
    setAlways(await alwaysAllowed());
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

  const wantAlways = async () => {
    if (always === 'denied') { Linking.openSettings().catch(() => undefined); return; }
    await askAlways();
    await refresh();
  };

  const askNotif = async () => {
    if (notif === 'denied') { Linking.openSettings().catch(() => undefined); return; }
    setNotif(await requestNotifications());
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
        <PermRow
          label="الموقع" perm={geo} onAsk={() => void askGeo()}
          note={LOCKED_ALERTS ? 'ننبهك حتى والشاشة مقفلة، لو فتحت التطبيق قبل ما تمشي.' : 'ننبهك والتطبيق مفتوح بس.'}
        />
        {(always === 'ask' || always === 'denied') && (
          <View style={[S.row, { justifyContent: 'space-between', gap: 12 }]}>
            <Text style={[S.sub, { flex: 1 }]}>تبي ننبهك بدون ما تفتحه؟ خلّ الموقع «دائمًا».</Text>
            <LinkBtn title={always === 'ask' ? 'اسمح' : 'افتح الإعدادات'} onPress={() => void wantAlways()} />
          </View>
        )}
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
        {home && home !== 'app' && (
          <View style={[S.row, { justifyContent: 'space-between', gap: 12 }]}>
            <Text style={[S.text, { flex: 1 }]}>افتحه كتطبيق من شاشتك</Text>
            <HomeBtn />
          </View>
        )}
      </Rows>

      <Preferences />
      <ClosedPlaces />

      <Text style={[S.h2, GROUP]}>بياناتك</Text>
      <Rows>
        <Text style={S.text}>أغراضك محفوظة على جوالك بس.</Text>
        <Fold title="وش نرسل من جوالك؟">
          {[...SENT, ...(voiceSupported ? [SENT_VOICE] : []), ...TEST_SENT].map((line) => <Text key={line} style={S.sub}>{line}</Text>)}
        </Fold>
        <LinkBtn title="سياسة الخصوصية" onPress={() => { Linking.openURL(PRIVACY_URL).catch(() => undefined); }} />
        {CONTACT_EMAIL !== '' && <LinkBtn title="تواصل معنا" onPress={() => { Linking.openURL(`mailto:${CONTACT_EMAIL}`).catch(() => undefined); }} />}
        <DangerLink title="احذف كل بياناتي" onPress={reset} />
      </Rows>

      {TEST_TOOLS && <View style={GROUP}><Rows><TestSection onTrip={onTrip} notifOn={notif === 'granted'} /></Rows></View>}

      <Text style={[S.sub, { textAlign: 'center' }]}>عالطريق · {VERSION_TEXT ?? VERSION}</Text>
    </ScrollView>
  );
}

/** نفس كل اللي يطلع من الجوال، كل حالة بسطر */
const SENT = [
  'وأنت تسوق: منطقتك التقريبية (مربع 1.5 كم) وأنواع المحلات اللي تحتاجها، مو أغراضك.',
  'لو كتبت اسم محل: اسمه ومنطقتك (مربع 12 كم)، أو موقعك لو ما لقيناه فيها.',
  'في «رايح لوجهة»: بداية مشوارك ووجهتك ومحلاتك، لـ OpenStreetMap وGoogle عشان الطريق ووقته.',
  'لو بلّغت إن محل مقفل: المحل ومكانه، ورقم عشوائي لجوالك.',
];
const SENT_VOICE = 'لو قلت غرضك بصوتك: متصفح جوالك يحوّله لكلام (ممكن عن طريق Apple أو Google)، وحنا ما نسجّله.';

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

/** الحذف كلام أحمر هادي مو زر أحمر كبير: ما يستخدمه إلا نادر، وله تأكيد */
function DangerLink({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [{ alignSelf: 'center', padding: 8 }, pressed && { opacity: 0.6 }]}>
      <Text style={{ color: C.bad, fontSize: 15, fontWeight: '700', writingDirection: 'rtl' }}>{title}</Text>
    </Pressable>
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
