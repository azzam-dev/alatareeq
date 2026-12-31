import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * نسخة الرابط تنفتح كأنها تطبيق من الشاشة الرئيسية. `app`: مفتوحة منها الحين. `ios`: Safari، يضيفها بيده. `prompt`: Chrome يضيفها بزر.
 * `null`: ما ينفع هنا (كمبيوتر، أو تطبيق الجوال نفسه).
 */
export type HomeScreen = 'app' | 'ios' | 'prompt' | null;

const web = Platform.OS === 'web' && typeof window !== 'undefined';
const SEEN_KEY = 'alatareeq:home:seen';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

let install: InstallEvent | null = null;
let seen = false;
let state: HomeScreen = null;
const listeners = new Set<() => void>();

function detect(): HomeScreen {
  if (!web) return null;
  try {
    const nav = navigator as { standalone?: boolean };
    if (nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches) return 'app';
    if (install) return 'prompt';
    const ua = navigator.userAgent;
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : null;
  } catch {
    return null;
  }
}

function changed() {
  state = detect();
  listeners.forEach((l) => l());
}

if (web) {
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch { /* تجاهل */ }
  state = detect();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e as InstallEvent; changed(); });
  window.addEventListener('appinstalled', () => { install = null; changed(); });
  // يفتح بدون نت، ومن الشاشة الرئيسية أسرع (`public/sw.js`). مو في وضع التطوير: يخبّي التعديلات
  if (!__DEV__) navigator.serviceWorker?.register('/sw.js').catch(() => undefined);
}

/** قفل السطر أو جرّبه: ما يطلع في «مذكرة» مرة ثانية، ويبقى في الإعدادات */
export function dismissHome() {
  seen = true;
  try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* تجاهل */ }
  listeners.forEach((l) => l());
}

export function installApp() {
  const e = install;
  install = null;
  e?.prompt().catch(() => undefined);
  changed();
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function useHomeScreen(): { state: HomeScreen; seen: boolean } {
  const s = useSyncExternalStore(subscribe, () => state);
  return { state: s, seen: useSyncExternalStore(subscribe, () => seen) };
}
