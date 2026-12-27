import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { learningFromSettings, NO_LEARNING, type AlertLearning } from '../../../src/core/alertLearning';
import { withoutFinished } from '../../../src/core/doneGroups';
import { cleanTitle, splitItems } from '../../../src/core/items';
import type { Learned, LearnedPlace } from '../../../src/core/learned';
import { savedDark } from '../services/look';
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
  reminders: Reminder[];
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
  onboarded: boolean;
  /** انقرت البيانات من الجهاز. قبلها ما نحفظ شيء عشان ما نمسح المحفوظ بحالة فاضية */
  hydrated: boolean;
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

const EMPTY: Omit<AppState, 'hydrated'> = {
  reminders: [], tripMode: 'alerts', settings: DEFAULT_SETTINGS, dark: false, learned: {}, alertLearning: NO_LEARNING, learnNotice: null,
  pendingGo: null, onboarded: false,
};

let state: AppState = { ...EMPTY, dark: savedDark(), hydrated: false };
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function emit() {
  listeners.forEach((l) => l());
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { reminders, tripMode, settings, dark, learned, alertLearning, pendingGo, onboarded } = state;
    AsyncStorage.setItem(KEY, JSON.stringify({ reminders, tripMode, settings, dark, learned, alertLearning, pendingGo, onboarded, itemTitles: ITEM_TITLES, passOnly: PASS_ONLY, oneItem: ONE_ITEM }))
      .catch(() => undefined);
  }, 150);
}

export const store = {
  get: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  set(update: (s: AppState) => AppState) {
    state = update(state);
    if (state.hydrated) persist();
    emit();
  },

  async hydrate() {
    let migrated = false;
    let dark = false;
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as Partial<AppState> & { itemTitles?: unknown; passOnly?: unknown; oneItem?: unknown };
        dark = s.dark === true;
        let reminders = s.reminders ?? [];
        // مرة لكل نسخة تنظيف: تذاكير انحفظت بالكلام كامل («راح اشتري خبز») تصير بالأغراض بس
        const clean = s.itemTitles !== ITEM_TITLES;
        if (clean) reminders = reminders.map((r) => ({ ...r, title: cleanTitle(r.title) }));
        const passOnly = s.passOnly !== PASS_ONLY;
        if (passOnly) reminders = reminders.map(toPass);
        let pendingGo = s.pendingGo ?? null;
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
        }
        migrated = (clean || passOnly || oneItem) && reminders.length > 0;
        state = {
          ...state,
          reminders,
          tripMode: s.tripMode === 'plan' ? 'plan' : 'alerts',
          // «من كم بعيد نبدأ نشيك؟» انشال من الإعدادات (قرار صاحب المشروع ٢٣ سبتمبر): اللي غيّره يرجع للافتراضي
          // «أقصى تأخير» و«تنبيهات كل مشوار» انشالوا ٢٧ ديسمبر وصاروا يتعلمون: اللي غيّرهم يبدأ التعلم من اختياره
          settings: {
            ...DEFAULT_SETTINGS, ...s.settings, outerRingM: DEFAULT_SETTINGS.outerRingM,
            maxDetourMin: DEFAULT_SETTINGS.maxDetourMin, maxAlertsPerTrip: DEFAULT_SETTINGS.maxAlertsPerTrip,
            // «وش يعتبر قدامك؟» انشال مع تبسيط الإعدادات: «عادي» للكل
            aheadAngleDeg: DEFAULT_SETTINGS.aheadAngleDeg,
          },
          learned: s.learned ?? {},
          alertLearning: s.alertLearning ?? learningFromSettings(s.settings),
          pendingGo,
          onboarded: s.onboarded ?? false,
        };
      }
    } catch { /* تخزين تالف: نبدأ من جديد */ }
    state = { ...state, dark, hydrated: true };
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
    AsyncStorage.removeItem(KEY).catch(() => undefined);
    state = { ...EMPTY, hydrated: true };
    emit();
  },
};

export function useStore<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(state));
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
