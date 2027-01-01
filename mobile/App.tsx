import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, I18nManager, Platform, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { targetLabel } from '../src/core/compose';
import { deadlineAlerts } from '../src/core/deadline';
import { joinItems } from '../src/core/items';
import type { Reminder } from '../src/core/types';
import { useBack } from './src/services/back';
import { announce, setupNotifications, syncDeadlineNotifications } from './src/services/device';
import { account, asUser, useAccount } from './src/services/account';
import { family, hideFamilyNotice, useFamily, useFamilyNotice } from './src/services/family';
import { askReady, engine, isMoving, useEngine } from './src/services/engine';
import { CAN_SIGN_IN, MUST_SIGN_IN } from './src/services/signInWays';
import { applyLook } from './src/services/look';
import { cutOpening, openingReady } from './src/services/opening';
import { store, useAll, useStore } from './src/state/store';
import { startRecording, TripDetailsScreen } from './src/testing/screens';
import { TEST_TOOLS } from './src/testing/tools';
import { AccountScreen } from './src/ui/AccountScreen';
import { AddSheet } from './src/ui/AddSheet';
import { AlertCard } from './src/ui/AlertCard';
import { BottomBar } from './src/ui/BottomBar';
import { CrashGuard } from './src/ui/CrashGuard';
import { DoneScreen } from './src/ui/DoneScreen';
import { FamilyDone, FamilyNotes, type FamilyPage } from './src/ui/FamilyNotes';
import { FamilyScreen } from './src/ui/FamilyScreen';
import { GoCheckCard } from './src/ui/GoCheckCard';
import { LegalScreen } from './src/ui/LegalScreen';
import { ListTabs, type ListName } from './src/ui/ListTabs';
import { NotesScreen } from './src/ui/NotesScreen';
import { Onboarding } from './src/ui/Onboarding';
import { PlanScreen } from './src/ui/PlanScreen';
import { deadlineNotification } from './src/ui/format';
import { draftFromReminder, ReminderEditor, type Draft } from './src/ui/ReminderEditor';
import { SettingsScreen, wipePhone } from './src/ui/SettingsScreen';
import { SignInScreen } from './src/ui/SignInScreen';
import { SupportScreen } from './src/ui/SupportScreen';
import { TourAsk, TourGuide } from './src/ui/TourScreen';
import { VisitorScreen } from './src/ui/VisitorScreen';
import { useSame } from './src/ui/still';
import { FONTS, fontsReady, Text } from './src/ui/Text';
import { C, paint, ROW, S, sheet } from './src/ui/theme';

type Tab = 'notes' | 'done';
type Screen = Tab | 'settings' | 'account' | 'support' | 'legal' | 'trip' | 'plan' | 'family';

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
  const all = useAll();
  const dark = useStore((s) => s.dark);
  // المحرك يتحدث كل ثانية وهو يسوق: ناخذ التنبيه والسؤال بس، عشان ما ينرسم التطبيق كله معه
  const alert = useEngine((st) => st.alerts[0]);
  const asking = useEngine((st) => !st.alerts[0] && !!pendingGo && askReady(st, pendingGo));
  const { ready, entry } = useAccount();
  // شاشة الدخول قدام كل شي، وتحتها التطبيق يبدأ من أوله
  const signIn = CAN_SIGN_IN && entry === 'ask';
  // بدون حساب والتسجيل إجباري: يتفرج بس
  const visitor = CAN_SIGN_IN && MUST_SIGN_IN && entry === 'none';
  const toured = useStore((s) => s.toured);
  const [touring, setTouring] = useState(false);
  const endTour = () => { setTouring(false); store.set((s) => ({ ...s, toured: true })); };
  const inside = onboarded && toured && !signIn && !visitor;
  const [screen, setScreen] = useState<Screen>('notes');
  // الإعدادات ترجع للتبويب اللي انفتحت منه
  const [lastTab, setLastTab] = useState<Tab>('notes');
  const [supportFrom, setSupportFrom] = useState<Screen>('settings');
  const [tripFrom, setTripFrom] = useState<'tab' | 'settings'>('settings');
  // أكثر من واحد لو الجملة فيها كذا غرض بدون محل: محرر لكل واحد
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const setDraft = useSame((d: Draft) => setDrafts([d]));
  const [adding, setAdding] = useState<ListName | null>(null);
  // ما ينحفظ: التطبيق يفتح دايم على «مذكرتي»، عشان ما ينكتب شي خاص عند أهله بالغلط
  const [list, setList] = useState<ListName>('mine');
  const [familyPage, setFamilyPage] = useState<FamilyPage>('people');
  const home = useFamily();
  const familyNotice = useFamilyNotice();
  // `learned`: فيها غرض محله من تفضيل المستخدم
  const [added, setAdded] = useState<{ rs: Reminder[]; learned: boolean } | null>(null);
  const learnNotice = useStore((s) => s.learnNotice);

  const openTab = useSame((t: Tab) => { setScreen(t); setLastTab(t); });
  // «رجوع» في الشاشة وسهم المتصفح يروحون لنفس المكان. الترتيب: كل شاشة فوق اللي انفتحت منها
  const leaveTrip = () => setScreen(tripFrom === 'settings' ? 'settings' : lastTab);
  const overTab = screen === 'settings' || screen === 'account' || screen === 'support' || screen === 'legal' || screen === 'trip';
  useBack(() => openTab('notes'), inside && (screen === 'done' || (overTab && lastTab === 'done')));
  useBack(() => setScreen(lastTab), inside && (screen === 'settings' || screen === 'account' || screen === 'legal' || screen === 'support' || (screen === 'trip' && tripFrom === 'settings')));
  useBack(leaveTrip, inside && screen === 'trip');
  useBack(() => setScreen('settings'), inside && (screen === 'legal' || screen === 'account' || (screen === 'support' && supportFrom === 'settings')));
  useBack(() => openTab('notes'), inside && screen === 'plan');
  const leaveFamily = () => setScreen(lastTab);
  useBack(leaveFamily, inside && screen === 'family');
  // «أضف واحد» انفتحت من «أهل البيت»
  const [fromPeople, setFromPeople] = useState(false);
  useBack(() => setFamilyPage('people'), inside && screen === 'family' && familyPage === 'code' && fromPeople);
  useEffect(() => { if (signIn) { openTab('notes'); setList('mine'); } }, [signIn]);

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

  // «انجاب خبز: فهد»، وتختفي لحالها. وهو يسوق تنقال
  useEffect(() => {
    if (!familyNotice) return;
    if (isMoving(engine.getSnapshot())) announce(store.get().settings, familyNotice.text);
    const t = setTimeout(hideFamilyNotice, 8000);
    return () => clearTimeout(t);
  }, [familyNotice]);

  // دخل بحسابه: يمكن له عائلة من جوال ثاني
  useEffect(() => { if (CAN_SIGN_IN && hydrated && ready && inside) void family.sync(); }, [hydrated, ready, inside]);

  useEffect(() => {
    void store.hydrate().then(account.init).then(() => { if (CAN_SIGN_IN) family.start(asUser); });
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

  // طلع من حسابه أو انتهى دخوله: ما نقرا موقعه لين يدخل. وهو يسوق ما يوصل هنا (`later` في `account.ts`)
  const locked = signIn || visitor;
  useEffect(() => { if (hydrated && ready && locked) engine.stop(); }, [hydrated, ready, locked]);

  // بدون زر «ابدأ مشوار»: أول ما يفتح التطبيق نراقب الموقع لو الصلاحية موجودة
  useEffect(() => {
    if (hydrated && ready && inside) void engine.resumeGps();
  }, [hydrated, ready, inside]);

  // أزرار «مذكرة» و«تمت» و«العائلة»: ثابتة، فنافذة تنفتح أو رسالة تطلع ما ترسم القائمة من جديد
  const openSettings = useSame(() => setScreen('settings'));
  // نسخة التجربة بس: الخريطة الحية من 🗺 فوق، وتشغّل تسجيل المشوار لو كان مطفي (المسار والمربعات منه)
  const toMap = useSame(() => { startRecording(); setTripFrom('tab'); setScreen('trip'); });
  const openMap = TEST_TOOLS ? toMap : undefined;
  const openPlan = useSame(() => setScreen('plan'));
  const openSupport = useSame(() => { setSupportFrom('notes'); setScreen('support'); });
  const openFamily = useSame((p: FamilyPage) => { setFamilyPage(p); setFromPeople(false); setScreen('family'); });
  const showFamily = CAN_SIGN_IN && list === 'family';
  // للي قدامه: وهو في قائمة العائلة تنكتب لهم
  const add = useSame(() => setAdding(showFamily && home.state === 'in' && (screen === 'notes' || screen === 'done') ? 'family' : 'mine'));
  const toNotes = useSame(() => openTab('notes'));
  const toDone = useSame(() => openTab('done'));
  const pickList = useSame((v: ListName) => setList(v));
  // «العائلة» قدامه: جديد أهله يبان على طول
  const watching = inside && (screen === 'family' || (showFamily && (screen === 'notes' || screen === 'done')));
  useEffect(() => { if (watching) { family.watch(true); return () => family.watch(false); } }, [watching]);
  const dot = home.asking.length > 0 && list === 'mine';
  // بدون حسابات (نسخة بدون إعداد Google، وتطبيق الجوال): بدون عائلة، والعنوان مثل قبل
  const tabs = useMemo(() => (CAN_SIGN_IN ? <ListTabs value={list} dot={dot} onChange={pickList} /> : undefined), [list, dot, dark]);

  // حركة الدخول تسلّم لأول شاشة، ولو جاء تنبيه ما تغطيه
  const drawn = hydrated && ready;
  useEffect(() => { if (drawn) openingReady(); }, [drawn]);
  const alerting = !!alert;
  useEffect(() => { if (alerting) { cutOpening(); if (touring) endTour(); } }, [alerting]);

  if (!drawn) {
    return <View style={[S.screen, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={C.brand} /></View>;
  }

  if (signIn) return <SignInScreen />;
  if (!onboarded && !visitor) return <Onboarding start={CAN_SIGN_IN ? 1 : 0} />;
  if (!toured && !touring) return <TourAsk onYes={() => setTouring(true)} onNo={endTour} />;
  // فوق الشاشة الحقيقية: تأشر على أزرارها
  const guide = touring && <TourGuide onDone={endTour} />;
  if (visitor) return <>
    <VisitorScreen onTour={() => setTouring(true)} />
    {guide}
  </>;

  // انحذف أو خلص والرسالة ظاهرة: «تعديل» كان يفتح نسخة قديمة وحفظها يضيع
  const fresh = added?.rs.flatMap((r) => all.filter((x) => x.id === r.id && x.status === 'active')) ?? [];

  return (
    <SafeAreaView style={S.screen} edges={['top', 'left', 'right']}>
      {/* سؤال «خلصت؟» ما يطلع وأنت تسوق. مكانه فوق الشاشة وهي تنزل تحته، فما يغطي شي وهو ينتظر الجواب */}
      {asking && pendingGo && (
        <View style={styles.askWrap}>
          <GoCheckCard key={pendingGo.alertId} pending={pendingGo} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        {screen === 'notes' && showFamily && <FamilyNotes dark={dark} tabs={tabs} onSettings={openSettings} onEdit={setDraft} onPage={openFamily} />}
        {screen === 'done' && showFamily && <FamilyDone dark={dark} tabs={tabs} onSettings={openSettings} />}
        {screen === 'family' && <FamilyScreen page={familyPage} onBack={() => (familyPage === 'code' && fromPeople ? setFamilyPage('people') : leaveFamily())} onPage={(p) => { setFromPeople(familyPage === 'people'); setFamilyPage(p); }} />}
        {screen === 'notes' && !showFamily && <NotesScreen dark={dark} tabs={tabs} onAdd={add} onEdit={setDraft} onSettings={openSettings} onMap={openMap} onPlan={openPlan} onSupport={openSupport} />}
        {screen === 'plan' && <PlanScreen onBack={() => openTab('notes')} />}
        {screen === 'done' && !showFamily && <DoneScreen dark={dark} tabs={tabs} onEdit={setDraft} onSettings={openSettings} onMap={openMap} />}
        {screen === 'settings' && (
          <SettingsScreen onBack={() => setScreen(lastTab)} onLegal={() => setScreen('legal')} onAccount={() => setScreen('account')} onSupport={() => { setSupportFrom('settings'); setScreen('support'); }} onTour={() => { openTab('notes'); setList('mine'); setTouring(true); }} onTrip={() => { setTripFrom('settings'); setScreen('trip'); }} />
        )}
        {screen === 'support' && <SupportScreen chat={supportFrom === 'notes'} onBack={() => setScreen(supportFrom)} />}
        {screen === 'account' && <AccountScreen onBack={() => setScreen('settings')} wipe={wipePhone} />}
        {screen === 'legal' && <LegalScreen onBack={() => setScreen('settings')} />}
        {screen === 'trip' && <TripDetailsScreen onBack={leaveTrip} />}
        {familyNotice ? (
          <View style={styles.bottomWrap}>
            <View style={styles.toast} accessibilityRole="alert">
              <Text style={[S.text, { color: C.on, flex: 1 }]} numberOfLines={2}>{familyNotice.text}</Text>
            </View>
          </View>
        ) : learnNotice ? (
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

      {alert && (
        <View style={styles.alertWrap}>
          <AlertCard key={alert.id} alert={alert} />
        </View>
      )}

      {/* «الدعم» و«العائلة» بدون الشريط: شي واحد قدامه، والمحادثة لها خانة الكتابة تحت */}
      {screen === 'support' || screen === 'family' ? <SafeAreaView edges={['bottom']} /> : (
        <BottomBar dark={dark} on={screen === 'notes' || screen === 'done' ? screen : null} onNotes={toNotes} onAdd={add} onDone={toDone} />
      )}

      {adding && (
        <AddSheet
          shared={adding === 'family'}
          onClose={() => setAdding(null)}
          onAdded={(rs, learned) => { setAdding(null); store.setLearnNotice(null); setAdded({ rs, learned }); }}
          onNeedPlace={(l) => { setAdding(null); setDrafts(l); }}
        />
      )}
      {guide}
      {drafts[0] && <ReminderEditor key={drafts.length} draft={drafts[0]} onClose={() => setDrafts((l) => l.slice(1))} />}
    </SafeAreaView>
  );
}

/** غرض واحد مع محله («خبز · بقالة»)، وأكثر من غرض بأسمائهم بس («خبز، بنادول») */
function addedText(rs: Reminder[]): string {
  return rs.length === 1 ? `${rs[0].title} · ${targetLabel(rs[0].target)}` : joinItems(rs.map((r) => r.title));
}

const styles = sheet(() => ({
  alertWrap: { position: 'absolute', top: 8, left: 12, right: 12, pointerEvents: 'box-none' },
  askWrap: { paddingTop: 8, paddingHorizontal: 12 },
  bottomWrap: { position: 'absolute', bottom: 12, left: 12, right: 12, pointerEvents: 'box-none' },
  toast: {
    flexDirection: ROW, alignItems: 'center', gap: 12, backgroundColor: C.toast, borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  toastAction: { color: C.sand, fontWeight: '700', fontSize: 15, textDecorationLine: 'underline' },
}));
