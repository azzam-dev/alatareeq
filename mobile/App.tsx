import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, Platform, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { targetLabel } from '../src/core/compose';
import { deadlineAlerts } from '../src/core/deadline';
import { joinItems } from '../src/core/items';
import type { Reminder } from '../src/core/types';
import { useBack } from './src/services/back';
import { setupNotifications, syncDeadlineNotifications } from './src/services/device';
import { account, useAccount } from './src/services/account';
import { askReady, engine, isMoving, useEngine } from './src/services/engine';
import { CAN_SIGN_IN } from './src/services/googleSignIn';
import { applyLook } from './src/services/look';
import { store, useStore } from './src/state/store';
import { startRecording, TripDetailsScreen } from './src/testing/screens';
import { TEST_TOOLS } from './src/testing/tools';
import { AccountScreen } from './src/ui/AccountScreen';
import { AddSheet } from './src/ui/AddSheet';
import { AlertCard } from './src/ui/AlertCard';
import { CrashGuard } from './src/ui/CrashGuard';
import { DoneScreen } from './src/ui/DoneScreen';
import { GoCheckCard } from './src/ui/GoCheckCard';
import { Icon, type IconName } from './src/ui/Icon';
import { LegalScreen } from './src/ui/LegalScreen';
import { NotesScreen } from './src/ui/NotesScreen';
import { Onboarding } from './src/ui/Onboarding';
import { PlanScreen } from './src/ui/PlanScreen';
import { deadlineNotification } from './src/ui/format';
import { draftFromReminder, ReminderEditor, type Draft } from './src/ui/ReminderEditor';
import { SettingsScreen, wipePhone } from './src/ui/SettingsScreen';
import { SignInScreen } from './src/ui/SignInScreen';
import { SupportScreen } from './src/ui/SupportScreen';
import { FONTS, fontsReady, Text } from './src/ui/Text';
import { C, paint, ROW, S, sheet } from './src/ui/theme';

type Tab = 'notes' | 'done';
type Screen = Tab | 'settings' | 'account' | 'support' | 'legal' | 'trip' | 'plan';

// تطبيق الجوال لغته عربي، وReact Native وقتها يقلب الشاشات من عنده وحنا قالبينها بيدنا (`ROW`). الأول يثبت من ثاني فتحة، و`LTR` من أول فتحة
if (Platform.OS !== 'web') I18nManager.allowRTL(false);
const LTR = Platform.OS === 'web' ? null : ({ flex: 1, direction: 'ltr' } as const);

export function App() {
  const [loaded, failed] = useFonts(FONTS);
  fontsReady(loaded);
  const dark = useStore((s) => s.dark);
  // قبل ما ترسم الشاشات: كلها تنرسم من جديد مع `App` وتقرا الألوان الجديدة
  paint(dark);
  useEffect(() => applyLook(dark, C.bg), [dark]);
  if (!loaded && !failed) return <View style={S.screen} />;
  return (
    <SafeAreaProvider style={LTR}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <CrashGuard>
        <Root />
      </CrashGuard>
    </SafeAreaProvider>
  );
}

function Root() {
  const hydrated = useStore((s) => s.hydrated);
  const onboarded = useStore((s) => s.onboarded);
  const pendingGo = useStore((s) => s.pendingGo);
  const reminders = useStore((s) => s.reminders);
  const status = useEngine();
  const { alerts } = status;
  const { ready, entry } = useAccount();
  // شاشة الدخول قدام كل شي، وتحتها التطبيق يبدأ من أوله
  const signIn = CAN_SIGN_IN && entry === 'ask';
  const inside = onboarded && !signIn;
  const [screen, setScreen] = useState<Screen>('notes');
  // الإعدادات ترجع للتبويب اللي انفتحت منه
  const [lastTab, setLastTab] = useState<Tab>('notes');
  const [supportFrom, setSupportFrom] = useState<Screen>('settings');
  const [tripFrom, setTripFrom] = useState<'tab' | 'settings'>('settings');
  // أكثر من واحد لو الجملة فيها كذا غرض بدون محل: محرر لكل واحد
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const setDraft = (d: Draft) => setDrafts([d]);
  const [adding, setAdding] = useState(false);
  // `learned`: فيها غرض محله من تفضيل المستخدم
  const [added, setAdded] = useState<{ rs: Reminder[]; learned: boolean } | null>(null);
  const learnNotice = useStore((s) => s.learnNotice);

  const openTab = (t: Tab) => { setScreen(t); setLastTab(t); };
  // «رجوع» في الشاشة وسهم المتصفح يروحون لنفس المكان. الترتيب: كل شاشة فوق اللي انفتحت منها
  const leaveTrip = () => setScreen(tripFrom === 'settings' ? 'settings' : lastTab);
  const overTab = screen === 'settings' || screen === 'account' || screen === 'support' || screen === 'legal' || screen === 'trip';
  useBack(() => openTab('notes'), inside && (screen === 'done' || (overTab && lastTab === 'done')));
  useBack(() => setScreen(lastTab), inside && (screen === 'settings' || screen === 'account' || screen === 'legal' || screen === 'support' || (screen === 'trip' && tripFrom === 'settings')));
  useBack(leaveTrip, inside && screen === 'trip');
  useBack(() => setScreen('settings'), inside && (screen === 'legal' || screen === 'account' || (screen === 'support' && supportFrom === 'settings')));
  useBack(() => openTab('notes'), inside && screen === 'plan');
  useEffect(() => { if (signIn) openTab('notes'); }, [signIn]);

  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(null), 5000);
    return () => clearTimeout(t);
  }, [added]);

  // «بنتذكر» بعد ما تعلّمنا تفضيل، وتختفي لحالها
  useEffect(() => {
    if (!learnNotice) return;
    const t = setTimeout(() => store.setLearnNotice(null), 6000);
    return () => clearTimeout(t);
  }, [learnNotice]);

  useEffect(() => {
    void store.hydrate().then(account.init);
    engine.init();
    return setupNotifications(
      (alertId, action) => engine.respond(alertId, action),
      // إشعار الموعد يفتح «مذكرة»
      () => { setScreen('notes'); setLastTab('notes'); },
      () => isMoving(engine.getSnapshot()),
    );
  }, []);

  // تنبيهات قبل الموعد تُجدول من جديد بعد ثانية من آخر تغيير في التذاكير
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      void syncDeadlineNotifications(deadlineAlerts(reminders, Date.now()).map(deadlineNotification));
    }, 1000);
    return () => clearTimeout(t);
  }, [hydrated, reminders]);

  // بدون زر «ابدأ مشوار»: أول ما يفتح التطبيق نراقب الموقع لو الصلاحية موجودة
  useEffect(() => {
    if (hydrated && ready && inside) void engine.resumeGps();
  }, [hydrated, ready, inside]);

  if (!hydrated || !ready) {
    return <View style={[S.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={C.brand} /></View>;
  }

  if (signIn) return <SignInScreen />;
  if (!onboarded) return <Onboarding start={CAN_SIGN_IN ? 1 : 0} />;

  // انحذف أو خلص والرسالة ظاهرة: «تعديل» كان يفتح نسخة قديمة وحفظها يضيع
  const fresh = added?.rs.flatMap((r) => reminders.filter((x) => x.id === r.id && x.status === 'active')) ?? [];

  const openSettings = () => setScreen('settings');
  // نسخة التجربة بس: الخريطة الحية من 🗺 فوق، وتشغّل تسجيل المشوار لو كان مطفي (المسار والمربعات منه)
  const openMap = TEST_TOOLS ? () => { startRecording(); setTripFrom('tab'); setScreen('trip'); } : undefined;

  return (
    <SafeAreaView style={S.screen} edges={['top', 'left', 'right']}>
      {/* سؤال «خلصت؟» ما يطلع وأنت تسوق. مكانه فوق الشاشة وهي تنزل تحته، فما يغطي شي وهو ينتظر الجواب */}
      {!alerts[0] && pendingGo && askReady(status, pendingGo) && (
        <View style={styles.askWrap}>
          <GoCheckCard key={pendingGo.alertId} pending={pendingGo} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        {screen === 'notes' && <NotesScreen onAdd={() => setAdding(true)} onEdit={setDraft} onSettings={openSettings} onMap={openMap} onPlan={() => setScreen('plan')} onSupport={() => { setSupportFrom('notes'); setScreen('support'); }} />}
        {screen === 'plan' && <PlanScreen onBack={() => openTab('notes')} />}
        {screen === 'done' && <DoneScreen onEdit={setDraft} onSettings={openSettings} onMap={openMap} />}
        {screen === 'settings' && (
          <SettingsScreen onBack={() => setScreen(lastTab)} onLegal={() => setScreen('legal')} onAccount={() => setScreen('account')} onSupport={() => { setSupportFrom('settings'); setScreen('support'); }} onTrip={() => { setTripFrom('settings'); setScreen('trip'); }} />
        )}
        {screen === 'support' && <SupportScreen chat={supportFrom === 'notes'} onBack={() => setScreen(supportFrom)} />}
        {screen === 'account' && <AccountScreen onBack={() => setScreen('settings')} wipe={wipePhone} />}
        {screen === 'legal' && <LegalScreen onBack={() => setScreen('settings')} />}
        {screen === 'trip' && <TripDetailsScreen onBack={leaveTrip} />}
        {learnNotice ? (
          <View style={styles.bottomWrap}>
            <View style={styles.toast} accessibilityRole="alert">
              <Text style={[S.text, { color: C.on, flex: 1 }]} numberOfLines={2}>
                ✓ بنتذكر: {learnNotice.place.item} ← {targetLabel(learnNotice.place.target)}
              </Text>
              <Pressable
                accessibilityRole="button" hitSlop={10}
                onPress={() => { store.setLearned(learnNotice.key, learnNotice.prev); store.setLearnNotice(null); }}
              >
                <Text style={styles.toastAction}>تراجع</Text>
              </Pressable>
            </View>
          </View>
        ) : added && fresh.length > 0 && (
          <View style={styles.bottomWrap}>
            <View style={styles.toast} accessibilityRole="alert">
              <Text style={[S.text, { color: C.on, flex: 1 }]} numberOfLines={2}>
                ✓ انضاف: {addedText(fresh)}{added.learned ? ' · حسب تفضيلك' : ''}
              </Text>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => { setDraft(draftFromReminder(fresh[0])); setAdded(null); }}>
                <Text style={styles.toastAction}>تعديل</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {alerts[0] && (
        <View style={styles.alertWrap}>
          <AlertCard key={alerts[0].id} alert={alerts[0]} />
        </View>
      )}

      {/* «الدعم» بدون الشريط: شي واحد قدامه، والمحادثة لها خانة الكتابة تحت */}
      {screen === 'support' ? <SafeAreaView edges={['bottom']} /> : (
        <SafeAreaView edges={['bottom']} style={styles.bar}>
          <View style={{ flexDirection: ROW, alignItems: 'center' }}>
            <TabButton label="مذكرة" icon="list" on={screen === 'notes'} onPress={() => openTab('notes')} />
            <View style={styles.plusSlot}>
              <Pressable
                accessibilityRole="button" accessibilityLabel="أضف تذكير" onPress={() => setAdding(true)}
                style={({ pressed }) => [styles.plus, pressed && { transform: [{ scale: 0.94 }] }]}
              >
                <Icon name="plus" size={26} color={C.on} />
              </Pressable>
            </View>
            <TabButton label="تمت" icon="check" on={screen === 'done'} onPress={() => openTab('done')} />
          </View>
        </SafeAreaView>
      )}

      {adding && (
        <AddSheet
          onClose={() => setAdding(false)}
          onAdded={(rs, learned) => { setAdding(false); store.setLearnNotice(null); setAdded({ rs, learned }); }}
          onNeedPlace={(list) => { setAdding(false); setDrafts(list); }}
        />
      )}
      {drafts[0] && <ReminderEditor key={drafts.length} draft={drafts[0]} onClose={() => setDrafts((l) => l.slice(1))} />}
    </SafeAreaView>
  );
}

/** غرض واحد مع محله («خبز · بقالة»)، وأكثر من غرض بأسمائهم بس («خبز، بنادول») */
function addedText(rs: Reminder[]): string {
  return rs.length === 1 ? `${rs[0].title} · ${targetLabel(rs[0].target)}` : joinItems(rs.map((r) => r.title));
}

function TabButton({ label, icon, on, onPress }: { label: string; icon: IconName; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress} style={styles.tab}>
      <Icon name={icon} color={on ? C.brand : C.sub} />
      <Text style={[styles.tabText, on && { color: C.brand, fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = sheet(() => ({
  alertWrap: { position: 'absolute', top: 8, left: 12, right: 12, pointerEvents: 'box-none' },
  askWrap: { paddingTop: 8, paddingHorizontal: 12 },
  bottomWrap: { position: 'absolute', bottom: 12, left: 12, right: 12, pointerEvents: 'box-none' },
  bar: { borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, gap: 2 },
  tabText: { fontSize: 13, color: C.sub },
  plusSlot: { width: 84, alignItems: 'center' },
  plus: {
    width: 64, height: 44, borderRadius: 10, backgroundColor: C.brandFill, alignItems: 'center', justifyContent: 'center',
  },
  toast: {
    flexDirection: ROW, alignItems: 'center', gap: 12, backgroundColor: C.toast, borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  toastAction: { color: C.sand, fontWeight: '700', fontSize: 15, textDecorationLine: 'underline' },
}));
