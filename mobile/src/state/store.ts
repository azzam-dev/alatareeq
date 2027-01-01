import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState as Phone, Platform } from 'react-native';
import { NO_LEARNING, type AlertLearning } from '../../../src/core/alertLearning';
import { withoutFinished } from '../../../src/core/doneGroups';
import { familyErrands, NO_FAMILY, savedFamily, type Family } from '../../../src/core/family';
import { cleanTitle, splitItems } from '../../../src/core/items';
import type { Learned, LearnedPlace } from '../../../src/core/learned';
import { isCategory } from '../../../src/core/lexicon';
import { savedAsk, savedLearned, savedLearning, savedReminders, savedSettings } from '../../../src/core/savedState';
import { savedDark } from '../services/look';
import { CAN_SIGN_IN } from '../services/signInWays';
import { DEFAULT_SETTINGS, type Reminder, type Settings, type SpecificPlace } from '../../../src/core/types';

/** ضغط «اذهب» وننتظر نسأله «خلصت؟» لما يرجع للتطبيق */
export interface PendingGo {
  alertId: string;
  place: SpecificPlace;
  reminderIds: string[];
  at: number;
  /**
   * ما ضغط «اذهب»: نبهناه ووقف جنب المحل (يمكن دخله ويمكن إشارة)، فنسأله «جبت شي؟» بعد المشوار. أغراضه تبقى تنبه لين يجاوب،
   * واللي ما يعلّم عليه ما نكتب عنه «ما حصلته»
   */
  stopped?: boolean;
  /** وقف عند المحل بعد «اذهب» (`watchGo`): أغراضه ما تنبه لين يجاوب «حصلت؟» */
  stayed?: boolean;
}

/** رسالة «بنتذكر» بعد ما يتعلم تفضيل، مع اللي كان قبله للتراجع */
export interface LearnNotice {
  key: string;
  place: LearnedPlace;
  prev: LearnedPlace | null;
  at: number;
}

/** نوعين (طلب صاحب المشروع ٢٥ ديسمبر ٢٠٢٦): `alerts` ننبهه وهو يسوق (النظام الأول)، و`plan` يحدد وجهته ويختار محلاته قبل ما يمشي */
export type TripMode = 'alerts' | 'plan';

export interface AppState {
  /** «مذكرتي» بس. مع أغراض العائلة: `store.all` */
  reminders: Reminder[];
  /** مذكرة العائلة (`services/family.ts`). ما تدخل حساب صاحب الجوال (`accountDoc.ts`)، وتنمسح لما يطلع منه */
  family: Family;
  tripMode: TripMode;
  settings: Settings;
  /** الوضع الداكن (زر في الإعدادات) */
  dark: boolean;
  /** تفضيلات «الغرض ← المحل» (`src/core/learned.ts`) */
  learned: Learned;
  /** عدد التنبيهات وأقصى تأخير من ردوده (`src/core/alertLearning.ts`) */
  alertLearning: AlertLearning;
  /** مؤقت، ما ينحفظ على الجهاز */
  learnNotice: LearnNotice | null;
  pendingGo: PendingGo | null;
  /** أسئلة «رحت له؟» و«جبت شي؟» اللي تنتظر دورها بعد `pendingGo`. محفوظة: المتصفح يقفل الصفحة لما تفتح الخرائط */
  asks: PendingGo[];
  onboarded: boolean;
  /** انعرضت عليه «تبي جولة سريعة؟» (`ui/TourScreen.tsx`) */
  toured: boolean;
  /** انقرت البيانات من الجهاز. قبلها ما نحفظ شيء عشان ما نمسح المحفوظ بحالة فاضية */
  hydrated: boolean;
  /** ما لقينا محفوظ سليم وقت ما فتح: قائمته فاضية لأنها ضاعت، مو لأنه حذفها (`services/account.ts`) */
  blank: boolean;
  /** الجوال رفض يحفظ (الذاكرة مليانة): القائمة على الشاشة بس وتضيع لو انقفل التطبيق */
  saveFailed: boolean;
}

const KEY = 'alatareeq:v1';
/** نسخة تنظيف العناوين (`cleanTitle`). ٢: حروف الاتجاه المخفية من iPhone. ٣: الكلام قبل الفعل («خليني») والفواصل بدل «و». ٤: قاموس المنتجات */
const ITEM_TITLES = 4;
/** ١: كل التذاكير «عند المرور»، والوقت صار آخر موعد */
const PASS_ONLY = 1;
/** ١: كل غرض تذكير مستقل بأولويته */
const ONE_ITEM = 1;

/** «عند الوصول» يصير مرور بنفس المكان، و«بوقت» يصير آخر موعد */
function toPass(r: Reminder): Reminder {
  if (r.trigger === 'pass') return r;
  return {
    ...r,
    trigger: 'pass',
    deadline: r.deadline ?? (r.trigger === 'time' ? r.at : undefined),
    at: undefined,
    snoozedUntil: undefined,
  };
}

/** تذكير نشط فيه أكثر من غرض («خبز، حليب») يصير تذكير لكل غرض بنفس المحل والموعد */
function splitReminder(r: Reminder): Reminder[] {
  if (r.status !== 'active') return [r];
  const items = splitItems(r.title);
  if (items.length < 2) return [r];
  return items.map((title) => ({ ...r, id: uid(), title, priority: 'normal' }));
}

/** اللي نقدر نجيبه مرة ثانية أو للاختبار بس، بالترتيب: نفضّيه لو الذاكرة مليانة عشان تنحفظ القائمة */
const SPARE_KEYS = [
  'alatareeq:triplog:history', 'alatareeq:places:google:v2', 'alatareeq:brands:google:v2', 'alatareeq:triplog:pending',
  'alatareeq:triplog:current', 'alatareeq:plan:v1',
];

const EMPTY: Omit<AppState, 'hydrated' | 'saveFailed' | 'blank'> = {
  reminders: [], family: NO_FAMILY, tripMode: 'alerts', settings: DEFAULT_SETTINGS, dark: false, learned: {}, alertLearning: NO_LEARNING, learnNotice: null,
  pendingGo: null, asks: [], onboarded: false, toured: false,
};

let state: AppState = { ...EMPTY, dark: savedDark(), hydrated: false, saveFailed: false, blank: false };
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function emit() {
  listeners.forEach((l) => l());
}

/** آخر نص حفظناه أو قريناه، عشان نعرف لو نافذة ثانية غيّرته */
let lastRaw: string | null = null;

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(write, 150);
}

/** يحفظ على طول لو فيه تغيير ينتظر: قبل ما تنقفل الصفحة أو تنفتح الخرائط */
function flush() {
  if (saveTimer !== undefined) write();
}

function write() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const { reminders, family, tripMode, settings, dark, learned, alertLearning, pendingGo, asks, onboarded, toured } = state;
  const raw = JSON.stringify({ reminders, family, tripMode, settings, dark, learned, alertLearning, pendingGo, asks, onboarded, toured, itemTitles: ITEM_TITLES, passOnly: PASS_ONLY, oneItem: ONE_ITEM });
  // في المتصفح ينحفظ فورًا، فما ننتظر شي قبله
  AsyncStorage.setItem(KEY, raw).catch(() => makeRoom(raw)).then(() => saved(raw, false), () => saved(raw, true));
}

function saved(raw: string, saveFailed: boolean) {
  if (!saveFailed) lastRaw = raw;
  if (state.saveFailed === saveFailed) return;
  state = { ...state, saveFailed };
  emit();
}

async function makeRoom(raw: string) {
  for (const k of SPARE_KEYS) {
    await AsyncStorage.removeItem(k).catch(() => undefined);
    try { await AsyncStorage.setItem(KEY, raw); return; } catch { /* نفضّي اللي بعده */ }
  }
  throw new Error('الذاكرة مليانة');
}

/** التطبيق مفتوح في نافذتين: نافذة ما درت عن الثانية كانت تكتب فوقها وتضيّع اللي انضاف فيها */
function sync(raw: string | null) {
  if (!state.hydrated || raw === lastRaw || saveTimer !== undefined) return;
  if (raw === null) { lastRaw = null; state = { ...EMPTY, hydrated: true, saveFailed: false, blank: true }; emit(); return; }
  try {
    const { next } = read(raw);
    lastRaw = raw;
    state = { ...state, ...next };
    emit();
  } catch { /* ما ينقرا: نبقى على اللي عندنا */ }
}

function watchPage() {
  if (Platform.OS !== 'web') { Phone.addEventListener('change', (st) => { if (st !== 'active') flush(); }); return; }
  if (typeof window === 'undefined' || !window.addEventListener) return;
  window.addEventListener('pagehide', flush);
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) sync(e.newValue); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { flush(); return; }
    AsyncStorage.getItem(KEY).then(sync).catch(() => undefined);
  });
}

/** يقرا المحفوظ وينظفه. `migrated`: تغيّر شي لازم ينحفظ. يرمي خطأ لو النص نفسه خربان */
function read(raw: string): { next: Omit<AppState, 'hydrated' | 'saveFailed' | 'blank' | 'learnNotice'>; migrated: boolean } {
  const s = JSON.parse(raw) as Record<string, unknown> | null;
  if (typeof s !== 'object' || s === null) throw new Error('محفوظ مو معروف');
  const now = Date.now();
  let reminders = savedReminders(s.reminders, isCategory, uid, now);
  // مرة لكل نسخة تنظيف: تذاكير انحفظت بالكلام كامل («راح اشتري خبز») تصير بالأغراض بس
  const clean = s.itemTitles !== ITEM_TITLES;
  if (clean) reminders = reminders.map((r) => ({ ...r, title: cleanTitle(r.title) || r.title }));
  const passOnly = s.passOnly !== PASS_ONLY;
  if (passOnly) reminders = reminders.map(toPass);
  let pendingGo = savedAsk<PendingGo>(s.pendingGo, now);
  let asks = (Array.isArray(s.asks) ? s.asks : []).flatMap((a) => savedAsk<PendingGo>(a, now) ?? []);
  const oneItem = s.oneItem !== ONE_ITEM;
  if (oneItem) {
    const split = new Set<string>();
    reminders = reminders.flatMap((r) => {
      const out = splitReminder(r);
      if (out.length > 1) split.add(r.id);
      return out;
    });
    // «رحت له؟» ينتظر تذاكير انقسمت: ما نقدر نربط أجوبته بالتذاكير الجديدة
    if (pendingGo?.reminderIds.some((id) => split.has(id))) pendingGo = null;
    asks = asks.filter((a) => !a.reminderIds.some((id) => split.has(id)));
  }
  return {
    migrated: (clean || passOnly || oneItem) && reminders.length > 0,
    next: {
      reminders,
      family: savedFamily(s.family, isCategory, now),
      tripMode: s.tripMode === 'plan' ? 'plan' : 'alerts',
      dark: s.dark === true,
      // «من كم بعيد نبدأ نشيك؟» و«وش يعتبر قدامك؟» و«أقصى تأخير» و«تنبيهات كل مشوار» انشالوا من الإعدادات، فـ`savedSettings`
      // يرجعهم للافتراضي. آخر اثنين صاروا يتعلمون: اللي غيّرهم يبدأ التعلم من اختياره
      settings: savedSettings(s.settings),
      learned: savedLearned(s.learned, isCategory),
      alertLearning: savedLearning(s.alertLearning, s.settings),
      pendingGo,
      asks,
      onboarded: s.onboarded === true,
      // مستخدم من قبل الجولة: يعرف التطبيق. ولو صار فيه تسجيل ينعرض عليه مرة، مثل كل من يدخل حساب أول مرة
      toured: typeof s.toured === 'boolean' ? s.toured : s.onboarded === true && !CAN_SIGN_IN,
    },
  };
}

let both: { reminders: Reminder[]; family: Family; out: Reminder[] } | null = null;

export const store = {
  get: () => state,
  /** «مذكرتي» والباقي من مذكرة العائلة: كل اللي ممكن يجيبه. نفس المصفوفة لين يتغير شي */
  all(): Reminder[] {
    const { reminders, family } = state;
    if (family.state !== 'in') return reminders;
    if (both?.reminders !== reminders || both.family !== family) both = { reminders, family, out: [...reminders, ...familyErrands(family).filter((r) => r.status === 'active')] };
    return both.out;
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  set(update: (s: AppState) => AppState) {
    state = update(state);
    if (state.hydrated) persist();
    emit();
  },

  flush,

  async hydrate() {
    let migrated = false;
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) {
        const got = read(raw);
        lastRaw = raw;
        migrated = got.migrated;
        state = { ...state, ...got.next };
      } else state = { ...state, dark: false, blank: true };
    } catch { state = { ...state, dark: false, blank: true }; /* تخزين تالف: نبدأ من جديد */ }
    state = { ...state, hydrated: true };
    watchPage();
    if (migrated) persist();
    emit();
  },

  addReminder(r: Reminder) {
    store.set((s) => ({ ...s, reminders: [r, ...s.reminders] }));
  },
  updateReminder(id: string, patch: Partial<Reminder>) {
    store.set((s) => ({ ...s, reminders: s.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  },
  updateReminders(ids: string[], patch: (r: Reminder) => Partial<Reminder>) {
    const set = new Set(ids);
    store.set((s) => ({ ...s, reminders: s.reminders.map((r) => (set.has(r.id) ? { ...r, ...patch(r) } : r)) }));
  },
  deleteReminder(id: string) {
    store.set((s) => ({ ...s, reminders: s.reminders.filter((r) => r.id !== id) }));
  },
  /** الحذف من «مذكرة»: الباقي بس. لو خلص واحد منها وهو يحدد ما ينحذف من «تمت» */
  deleteActive(ids: ReadonlySet<string>) {
    store.set((s) => ({ ...s, reminders: s.reminders.filter((r) => r.status !== 'active' || !ids.has(r.id)) }));
  },
  /** الحذف من «تمت» */
  deleteFinished(ids: ReadonlySet<string>) {
    store.set((s) => ({ ...s, reminders: withoutFinished(s.reminders, ids) }));
  },
  setFamily(update: (f: Family) => Family) {
    const family = update(state.family);
    if (family !== state.family) store.set((s) => ({ ...s, family }));
  },
  setSettings(patch: Partial<Settings>) {
    store.set((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  },
  setDark(dark: boolean) {
    store.set((s) => ({ ...s, dark }));
  },
  setTripMode(tripMode: TripMode) {
    store.set((s) => ({ ...s, tripMode }));
  },
  setPendingGo(pendingGo: PendingGo | null) {
    store.set((s) => ({ ...s, pendingGo }));
  },
  setAsks(asks: PendingGo[]) {
    store.set((s) => ({ ...s, asks }));
  },
  /** يحفظ تفضيل أو يشيله (`null`) */
  setLearned(key: string, place: LearnedPlace | null) {
    store.set((s) => {
      const learned = { ...s.learned };
      if (place) learned[key] = place;
      else delete learned[key];
      return { ...s, learned };
    });
  },
  /** يتعلم تفضيل ويطلع رسالة «بنتذكر» فيها «تراجع» */
  learn(key: string, place: LearnedPlace) {
    const prev = state.learned[key] ?? null;
    store.setLearned(key, place);
    store.set((s) => ({ ...s, learnNotice: { key, place, prev, at: Date.now() } }));
  },
  setAlertLearning(update: (l: AlertLearning) => AlertLearning) {
    store.set((s) => ({ ...s, alertLearning: update(s.alertLearning) }));
  },
  setLearnNotice(learnNotice: LearnNotice | null) {
    store.set((s) => ({ ...s, learnNotice }));
  },
  resetAll() {
    // حفظ ينتظر كان يرجّع البيانات بعد ما تنمسح
    clearTimeout(saveTimer);
    saveTimer = undefined;
    lastRaw = null;
    AsyncStorage.removeItem(KEY).catch(() => undefined);
    state = { ...EMPTY, hydrated: true, saveFailed: false, blank: true };
    emit();
  },
  /** طلع من حسابه: أغراضه واختياراته وإعداداته تنشال من الجوال، والشكل والترحيب يبقون */
  clearMine() {
    store.set((s) => ({ ...s, reminders: [], family: NO_FAMILY, tripMode: 'alerts', settings: DEFAULT_SETTINGS, learned: {}, alertLearning: NO_LEARNING, learnNotice: null, pendingGo: null, asks: [] }));
    flush();
  },
};

export function useStore<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(state));
}

/** «مذكرتي» وأغراض العائلة سوا */
export const useAll = (): Reminder[] => useSyncExternalStore(store.subscribe, store.all);

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
