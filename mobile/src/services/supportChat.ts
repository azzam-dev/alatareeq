import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { isNew, lastAnswer, readTickets, type Ticket, type TicketKind } from '../../../src/core/supportChat';
import { VERSION_TEXT } from '../testing/screens';
import { fetchWithin } from './net';
import app from '../../app.json';

/**
 * رسايل المستخدم للدعم وردوده (دالة `support-messages`، والدعم يرد من `public/support.html`). بدون حساب: عند الجوال مفتاح عشوائي ينفتح فيه
 * كلامه هو بس. ما فيه إشعار: نسأل عن الرد لما يفتح التطبيق، و«مذكرة» تقول له.
 */
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const SAVED = 'alatareeq:support:mine';
/** مفاتيح انحذفت من الجوال وما وصل حذفها السيرفر */
const DROP = 'alatareeq:support:drop';
const REFRESH_MS = 10 * 60_000;

interface Mine {
  key: string | null;
  tickets: Ticket[];
  seen: Record<string, number>;
  /** كم ساعة السيرفر قدّام ساعة الجوال: وقت الرسايل من السيرفر، وساعة الجوال ممكن غلط، فيتلخبط ترتيب المحادثة */
  skew: number;
}

const NONE: Mine = { key: null, tickets: [], seen: {}, skew: 0 };
let mine = NONE;
let askedAt = 0;
const listeners = new Set<() => void>();

function set(next: Partial<Mine>, keep = true) {
  mine = { ...mine, ...next };
  if (keep) AsyncStorage.setItem(SAVED, JSON.stringify(mine)).catch(() => undefined);
  listeners.forEach((l) => l());
}

async function call(body: Record<string, unknown>): Promise<{ status: number; json: Record<string, unknown> } | null> {
  if (!URL || !KEY) return null;
  try {
    const r = await fetchWithin(`${URL}/functions/v1/support-messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: r.status, json: (await r.json()) as Record<string, unknown> };
  } catch {
    return null;
  }
}

/** ردود الدعم. `wait`: كم مضى على آخر سؤال قبل ما نسأل من جديد */
export async function askSupport(wait = REFRESH_MS): Promise<void> {
  const { key } = mine;
  if (!key || Date.now() - askedAt < wait) return;
  askedAt = Date.now();
  const r = await call({ action: 'list', key });
  if (r?.status !== 200 || !Array.isArray(r.json.tickets) || mine.key !== key) return;
  const tickets = readTickets(r.json.tickets);
  if (JSON.stringify(tickets) !== JSON.stringify(mine.tickets)) set({ tickets });
}

/** لا يهم إنه عشوائي ضعيف: يمنع التكرار بس، والسر هو المفتاح */
const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

export interface Outgoing { id: string; ticket?: string; kind: TicketKind; body: string }
/** نفس الرسالة بنفس رقمها لو أعاد الإرسال: ما تنكتب مرتين */
export const outgoing = (kind: TicketKind, ticket?: string): Outgoing => ({ id: uuid(), kind, ticket, body: '' });

/** يرجّع رقم المحادثة، أو `problem` يقول له وش صار */
export async function sendSupport(m: Outgoing): Promise<{ ticket: string } | { problem: string; /** ما تنفع إعادتها بنفس الرقم */ gone?: boolean }> {
  if (!mine.key) {
    const got = await call({ action: 'key' });
    if (typeof got?.json.key !== 'string') return { problem: OFFLINE };
    set({ key: got.json.key });
  }
  const r = await call({ action: 'send', key: mine.key, id: m.id, ticket: m.ticket, kind: m.kind, body: m.body, about: m.kind === 'problem' ? about() : undefined });
  if (r?.status === 429) return { problem: 'رسايل كثيرة اليوم. جرّب بكرة.' };
  if (r?.status === 404) { await askSupport(0); return { problem: 'المحادثة الأولى انحذفت. أرسلها مرة ثانية.', gone: true }; }
  if (r?.status !== 200 || typeof r.json.ticket !== 'string') return { problem: OFFLINE };
  const sentAt = Date.now();
  await askSupport(0);
  const now = mine.tickets.find((t) => t.id === r.json.ticket)?.messages.reduce((n, x) => (x.support ? n : Math.max(n, x.at)), 0);
  if (now) set({ skew: now - sentAt });
  return { ticket: r.json.ticket };
}

const OFFLINE = 'ما وصلت. شيّك على النت وجرّب.';

/** مع «مشكلة» بس: نسخة التطبيق ونوع الجوال */
function about(): string {
  const version = `عالطريق ${VERSION_TEXT ?? app.expo.version}`;
  if (Platform.OS !== 'web') return `${version} · ${Platform.OS} ${Platform.Version}`;
  try {
    const ua = navigator.userAgent;
    const ios = ua.match(/OS (\d+)_(\d+)/);
    const phone = ios ? `iPhone ${ios[1]}.${ios[2]}` : ua.match(/Android \d+/)?.[0] ?? 'كمبيوتر';
    const home = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
    return `${version} · ${phone} · ${home ? 'من الشاشة الرئيسية' : 'من المتصفح'}`;
  } catch {
    return version;
  }
}

/** شاف كل الردود: كلها بمحادثة وحدة */
export function seeAll() {
  const fresh = mine.tickets.filter((t) => isNew(t, mine.seen));
  if (fresh.length) set({ seen: { ...mine.seen, ...Object.fromEntries(fresh.map((t) => [t.id, lastAnswer(t)])) } });
}

/** كل رسايله وردودها، من هنا ومن السيرفر. `false`: ما وصلنا السيرفر، فتبقى */
export async function dropAll(): Promise<boolean> {
  const r = await call({ action: 'drop', key: mine.key });
  if (r?.status !== 200) return false;
  set({ tickets: [], seen: {} });
  return true;
}

async function dropOld() {
  try {
    const keys = JSON.parse((await AsyncStorage.getItem(DROP)) ?? '[]') as string[];
    for (const key of [...keys]) {
      if ((await call({ action: 'drop', key }))?.status !== 200) continue;
      keys.splice(keys.indexOf(key), 1);
      if (keys.length) await AsyncStorage.setItem(DROP, JSON.stringify(keys));
      else await AsyncStorage.removeItem(DROP);
    }
  } catch { /* نحاول المرة الجاية */ }
}

/** «احذف كل بياناتي»: من الجوال على طول، ومن السيرفر الحين أو أول ما يرجع النت */
export function forgetSupport() {
  const { key } = mine;
  mine = NONE;
  listeners.forEach((l) => l());
  void (async () => {
    await AsyncStorage.removeItem(SAVED).catch(() => undefined);
    if (!key) return;
    const old = JSON.parse((await AsyncStorage.getItem(DROP).catch(() => null)) ?? '[]') as string[];
    await AsyncStorage.setItem(DROP, JSON.stringify([...old, key])).catch(() => undefined);
    await dropOld();
  })();
}

void (async () => {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(SAVED)) ?? 'null') as Partial<Mine> | null;
    if (s && !mine.key) set({ key: s.key ?? null, tickets: readTickets(s.tickets), seen: s.seen ?? {}, skew: Number(s.skew) || 0 }, false);
  } catch { /* خربان: نبدأ فاضي */ }
  void askSupport();
  void dropOld();
})();
AppState.addEventListener('change', (st) => { if (st === 'active') void askSupport(); });

export type SupportState = Pick<Mine, 'tickets' | 'seen' | 'skew'>;

export function useSupport(): SupportState {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => mine);
}

/** فيه رد ما شافه */
export function useNewAnswer(): boolean {
  const { tickets, seen } = useSupport();
  return tickets.some((t) => isNew(t, seen));
}
