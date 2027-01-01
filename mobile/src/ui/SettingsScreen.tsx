import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { learningText, NO_LEARNING, settleIfOver } from '../../../src/core/alertLearning';
import { targetLabel } from '../../../src/core/compose';
import { CAN_NOTIFY, confirmDelete, notificationPermission, notify, requestNotifications, showNotice, testVoice } from '../services/device';
import { account, emptyPhone, useAccount } from '../services/account';
import { useBack } from '../services/back';
import { engine, useEngine } from '../services/engine';
import { CAN_SIGN_IN } from '../services/signInWays';
import { alwaysAllowed, askAlways, type AlwaysState } from '../services/driveLocation';
import { useNewAnswer } from '../services/supportChat';
import { useHomeScreen } from '../services/homeScreen';
import { CONTACT_EMAIL, openLink } from '../links';
import { store, useStore } from '../state/store';
import { TestSection, VERSION_TEXT } from '../testing/screens';
import { TEST_TOOLS } from '../testing/tools';
import { formatClock } from './format';
import { HomeBtn } from './HomeBtn';
import { DangerLink, LinkBtn, NavRow, Panel, ScreenHeader, Stepper, ToggleRow } from './parts';
import { Text } from './Text';
import { C, ROW, S, sheet } from './theme';
import app from '../../app.json';

const VERSION: string = app.expo.version;

type Perm = 'granted' | 'denied' | 'undetermined';

/** «23:00» ← الساعة */
const hourOf = (hhmm: string) => Number(hhmm.split(':')[0]) || 0;
const hhmm = (h: number) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
/** «11 م». الوقت بالساعة دايم */
const hour = (hhmmText: string) => formatClock(new Date(2026, 0, 1, hourOf(hhmmText)).getTime()).replace(':00', '');

/** يمسح كل شي في الجوال */
export function wipePhone() {
  emptyPhone();
  if (CAN_SIGN_IN) account.forget();
  store.resetAll();
}

export function SettingsScreen({ onBack, onLegal, onTrip, onSupport, onAccount, onTour }: { onBack: () => void; onLegal: () => void; onTrip: () => void; onSupport: () => void; onTour: () => void; onAccount: () => void }) {
  const { user } = useAccount();
  const answered = useNewAnswer();
  const s = useStore((st) => st.settings);
  const dark = useStore((st) => st.dark);
  const learned = useLearned();
  const { state: home } = useHomeScreen();
  const places = useStore((st) => Object.keys(st.learned).length);
  const [page, setPage] = useState<'quiet' | 'places' | null>(null);
  useBack(() => setPage(null), page !== null);
  /** `null`: ما عرفنا بعد، فما نقول شي */
  const [notif, setNotif] = useState<Perm | null>(null);
  const [geo, setGeo] = useState<Perm | null>(null);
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
  const source = useEngine((st) => st.source);
  const waitingFix = useEngine((st) => st.waitingFix);
  const gpsError = useEngine((st) => st.gpsError);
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

  const reset = () => confirmDelete('نحذف كل تذاكيرك وإعداداتك ومشاويرك من هالجوال؟', 'ما تقدر ترجعها بعدين.', wipePhone);

  if (page === 'quiet') return <QuietPage onBack={() => setPage(null)} />;
  if (page === 'places') return <PlacesPage onBack={() => setPage(null)} />;
  return (
    <ScrollView contentContainerStyle={[S.scroll, { gap: 14 }]}>
      <ScreenHeader title="الإعدادات" onBack={onBack} />

      {/* الصلاحيات ما تبان إلا لو فيها شي يوقف التنبيه */}
      {geo && geo !== 'granted' && (
        <Alarm
          text={geo === 'denied' ? 'الموقع مقفل، فما ننبهك' : 'ما سمحت بالموقع، فما ننبهك'} onPress={() => void askGeo()}
          action={geo === 'undetermined' ? 'اسمح' : Platform.OS === 'web' ? 'كيف أفتحه؟' : 'افتح الإعدادات'}
        />
      )}
      {CAN_NOTIFY && notif && notif !== 'granted' && (
        <Alarm text="الإشعارات مقفلة، فما يوصلك التنبيه" action={notif === 'denied' ? 'افتح الإعدادات' : 'اسمح'} onPress={() => void askNotif()} />
      )}

      {CAN_SIGN_IN && (
        <Panel>
          {user ? <NavRow title={user.name || user.email} sub={user.name ? user.email : undefined} onPress={onAccount} />
            : <NavRow title="ادخل بحسابك" sub="أغراضك على هالجوال بس." onPress={() => account.openSignIn()} />}
        </Panel>
      )}

      <Panel><ToggleRow label="الوضع الداكن" value={dark} onChange={store.setDark} /></Panel>

      <Panel>
        {/* يشغّله ويسمعه على طول */}
        <ToggleRow label="اقرأ التنبيه بصوت" value={s.speak} onChange={(v) => { store.setSettings({ speak: v }); if (v) testVoice(); }} />
        <NavRow title="وقت الراحة" value={s.quietEnabled ? `${hour(s.quietStart)} إلى ${hour(s.quietEnd)}` : 'مطفي'} onPress={() => setPage('quiet')} />
        {places > 0 && <NavRow title="محلات اخترتها لأغراضك" value={String(places)} onPress={() => setPage('places')} />}
        {(always === 'ask' || always === 'denied') && <NavRow title="نبّهني بدون ما أفتحه" sub="خلّ الموقع «دائمًا»." onPress={() => void wantAlways()} />}
        {learned && (
          <View style={[S.row, { justifyContent: 'space-between' }]}>
            <Text style={[S.sub, { flex: 1 }]}>{learned}</Text>
            <LinkBtn title="رجّع مثل أول" onPress={() => store.setAlertLearning(() => NO_LEARNING)} />
          </View>
        )}
      </Panel>

      <Panel>
        <NavRow title="الدعم" sub="للأسئلة والاستفسارات" value={answered ? 'رد جديد' : undefined} fresh onPress={onSupport} />
        <NavRow title="جولة سريعة" onPress={onTour} />
        {home && home !== 'app' && (
          <View style={[S.row, { justifyContent: 'space-between', gap: 12 }]}>
            <Text style={[S.text, { flex: 1 }]}>افتحه كتطبيق من شاشتك</Text>
            <HomeBtn />
          </View>
        )}
        <NavRow title="السياسة والقوانين" onPress={onLegal} />
        {CONTACT_EMAIL !== '' && <NavRow title="تواصل معنا" onPress={() => openLink(`mailto:${CONTACT_EMAIL}`)} />}
      </Panel>

      {TEST_TOOLS && <Panel><TestSection onTrip={onTrip} notifOn={notif === 'granted'} /></Panel>}

      {/* له حساب: «احذف حسابي» في صفحته يحذف الاثنين. حذف الجوال لحاله يرجّعها الحساب */}
      {!user && <DangerLink title="احذف كل بياناتي" onPress={reset} />}
      <Text style={[S.sub, { textAlign: 'center' }]}>عالطريق · {VERSION_TEXT ?? VERSION}</Text>
    </ScrollView>
  );
}

/** شي يوقف التنبيه: فوق كل الإعدادات لين ينحل */
function Alarm({ text, action, onPress }: { text: string; action: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.alarm, pressed && { opacity: 0.7 }]}>
      <Text style={[S.text, { flex: 1, color: C.bad, fontWeight: '700' }]}>{text}</Text>
      <Text style={[S.sub, { color: C.brand, fontWeight: '700' }]}>{action}</Text>
    </Pressable>
  );
}

/** وش تغيّر في التنبيهات من استخدامه (`src/core/alertLearning.ts`). `null` = ما تغيّر شي، فما يبان */
function useLearned(): string | null {
  const learning = useStore((s) => s.alertLearning);
  const reminders = useStore((s) => s.reminders);
  return useMemo(() => learningText(settleIfOver(learning, reminders, Date.now())), [learning, reminders]);
}

function QuietPage({ onBack }: { onBack: () => void }) {
  const s = useStore((st) => st.settings);
  const move = (key: 'quietStart' | 'quietEnd', by: number) => store.setSettings({ [key]: hhmm(hourOf(s[key]) + by) });
  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="وقت الراحة" onBack={onBack} />
      <Panel>
        <ToggleRow label="لا تنبهني وقت الراحة" value={s.quietEnabled} onChange={(v) => store.setSettings({ quietEnabled: v })} />
        {s.quietEnabled && <Stepper label="من" show={hour(s.quietStart)} onMinus={() => move('quietStart', -1)} onPlus={() => move('quietStart', 1)} />}
        {s.quietEnabled && <Stepper label="إلى" show={hour(s.quietEnd)} onMinus={() => move('quietEnd', -1)} onPlus={() => move('quietEnd', 1)} />}
      </Panel>
    </ScrollView>
  );
}

/** «الغرض ← المحل» اللي اختاره المستخدم بنفسه في المحرر (`src/core/learned.ts`) */
function PlacesPage({ onBack }: { onBack: () => void }) {
  const learned = useStore((st) => st.learned);
  const prefs = useMemo(() => Object.entries(learned).sort((a, b) => b[1].at - a[1].at), [learned]);
  return (
    <ScrollView contentContainerStyle={S.scroll}>
      <ScreenHeader title="محلات اخترتها لأغراضك" onBack={onBack} />
      <Text style={S.sub}>{prefs.length ? 'نستخدمها كل مرة. لو غيّرت رايك اضغط ✕.' : 'ما فيه محلات مختارة.'}</Text>
      {prefs.length > 0 && (
        <Panel>
          {prefs.map(([key, p]) => (
            <View key={key} style={[S.row, { justifyContent: 'space-between', gap: 12 }]}>
              <Text style={[S.text, { flex: 1 }]}>{p.item} ← {targetLabel(p.target)}</Text>
              <Pressable
                accessibilityRole="button" accessibilityLabel={`رجّع ${p.item} للافتراضي`} hitSlop={12}
                onPress={() => store.setLearned(key, null)}
              >
                <Text style={{ color: C.sub, fontSize: 18, fontWeight: '700' }}>✕</Text>
              </Pressable>
            </View>
          ))}
        </Panel>
      )}
    </ScrollView>
  );
}

const styles = sheet(() => ({
  alarm: { flexDirection: ROW, alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, backgroundColor: C.badSoft },
}));
