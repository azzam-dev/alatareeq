import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { keepAwake } from './keepAwake';

/**
 * نسخة المتصفح وأنت تسوق: الشاشة ما تقفل (لو قفلت وقف الموقع والتنبيه)، والصوت يشتغل.
 * Safari ما ينطق إلا بعد لمسة في الصفحة، وأحيانًا يرفض إبقاء الشاشة بدونها، فأول لمسة تجهّز الاثنين.
 * تطبيق الجوال نفسه يبقي الشاشة بـ `keepAwake.ts`.
 */

interface Lock {
  release(): Promise<void>;
  addEventListener(type: 'release', fn: () => void): void;
}

const web = Platform.OS === 'web' && typeof document !== 'undefined';

export interface WebDrive {
  /** الجوال رفض يخلي الشاشة شغالة (توفير الطاقة، أو متصفح قديم) */
  screenBlocked: boolean;
  /** انلمست الصفحة، فالصوت مسموح */
  soundReady: boolean;
}

let state: WebDrive = { screenBlocked: false, soundReady: !web };
const listeners = new Set<() => void>();

function set(patch: Partial<WebDrive>) {
  if ((Object.keys(patch) as (keyof WebDrive)[]).every((k) => state[k] === patch[k])) return;
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** الجوال رفض: ما نعيد الطلب مع كل موقع (اللمسة والرجوع للصفحة يعيدونه على طول) */
const RETRY_MS = 30_000;

let wanted = false;
let lock: Lock | null = null;
let asking = false;
let refusedAt = 0;

async function acquire() {
  const api = web ? (navigator as { wakeLock?: { request(type: 'screen'): Promise<Lock> } }).wakeLock : undefined;
  if (web && wanted && !api) set({ screenBlocked: true });
  if (!api || !wanted || lock || asking || document.visibilityState !== 'visible') return;
  asking = true;
  try {
    const got = await api.request('screen');
    lock = got;
    // ينشال لحاله لما تطلع من الصفحة، ونرجّعه لما ترجع
    got.addEventListener('release', () => {
      if (lock !== got) return;
      lock = null;
    });
    set({ screenBlocked: false });
    if (!wanted) release();
  } catch {
    refusedAt = Date.now();
    // بدون لمسة ممكن يرفض: نحاول مع اللمسة الجاية، ولو رفض بعدها نقول للمستخدم
    if (state.soundReady) set({ screenBlocked: true });
  } finally {
    asking = false;
  }
}

function release() {
  const l = lock;
  lock = null;
  if (!l) return;
  l.release().catch(() => undefined);
}

/** المحرك يناديها كل شوي: تبقى الشاشة شغالة ولا لا */
export function keepScreenOn(on: boolean) {
  if (!web) { keepAwake(on); return; }
  wanted = on;
  if (on && Date.now() - refusedAt > RETRY_MS) void acquire();
  if (!on) release();
}

function onTouch() {
  void acquire();
  if (state.soundReady) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch { /* المتصفح ما ينطق */ }
  set({ soundReady: true });
}

if (web) {
  // `click` يجي بعد اللمسة، وهو اللي يعتبره Safari موافقة على الصوت
  document.addEventListener('click', onTouch, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void acquire(); });
}

export function useWebDrive(): WebDrive {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => state);
}
