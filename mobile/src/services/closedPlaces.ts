import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { canReport, readReports, sharedId, withAnswers, type MyReports } from '../../../src/core/closedReports';
import { sameStore, type StorePoint } from '../../../src/core/sameStore';
import { deviceId } from './deviceId';
import { fetchWithin } from './net';

/**
 * «المحل مقفل نهائيًا»: بلاغ يروح للدعم، والمحل يبقى عند الكل وعند المبلّغ لين يرد (قاعدة صاحب المشروع ٣١ ديسمبر ٢٠٢٦). اللي يأكد الدعم إنه مقفل
 * ينشال عند الكل (دالة `closed-places`، وصفحة الدعم `public/support.html`). حالة البلاغ في `src/core/closedReports.ts`، وتبان في الإعدادات.
 * رقم المحل يختلف بين TomTom وGoogle، فنطابق كمان بالمكان والاسم (`sameStore`).
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const MINE_KEY = 'alatareeq:closed:mine';
const ALL_KEY = 'alatareeq:closed:all';
/** نحدّث قائمة الكل وردود الدعم كل ٦ ساعات بالكثير */
const REFRESH_MS = 6 * 3_600_000;
/** فتح الإعدادات يسأل عن الرد، بس مو كل ثانية */
const ASK_MS = 60_000;

/** محل يتشيك عليه: رقمه، ومكانه واسمه للمطابقة بين المصادر */
export interface PlaceRef extends StorePoint {
  id: string;
  branch?: string;
}

let mine: MyReports = {};
let all = new Set<string>();
/** المقفلة عند الكل بمكانها واسمها */
let allPoints: StorePoint[] = [];
let allAt = 0;
let askedAt = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function call(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  if (!URL || !KEY) return null;
  try {
    const r = await fetchWithin(`${URL}/functions/v1/closed-places`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function setMine(next: MyReports) {
  if (next === mine) return;
  mine = next;
  AsyncStorage.setItem(MINE_KEY, JSON.stringify(mine)).catch(() => undefined);
  emit();
}

async function refreshAll() {
  allAt = Date.now();
  const j = await call({ action: 'list' });
  if (!Array.isArray(j?.closed)) return;
  all = new Set(j.closed as string[]);
  allPoints = pointsOf(j.places);
  AsyncStorage.setItem(ALL_KEY, JSON.stringify({ ids: [...all], points: allPoints, at: allAt })).catch(() => undefined);
  emit();
}

function pointsOf(list: unknown): StorePoint[] {
  if (!Array.isArray(list)) return [];
  return (list as { name?: unknown; lat?: unknown; lon?: unknown }[])
    .filter((p) => typeof p?.name === 'string' && typeof p.lat === 'number' && typeof p.lon === 'number')
    .map((p) => ({ name: p.name as string, lat: p.lat as number, lon: p.lon as number }));
}

/** ردود الدعم على اللي لسا ينتظر */
export async function askAnswers() {
  if (Date.now() - askedAt < ASK_MS || !Object.values(mine).some((r) => r.sent && r.status === 'wait')) return;
  askedAt = Date.now();
  const j = await call({ action: 'status', device: await deviceId() });
  const next = withAnswers(mine, j?.reports, Date.now());
  const removed = Object.entries(next).some(([id, r]) => r.status === 'closed' && mine[id]?.status !== 'closed');
  setMine(next);
  if (removed) await refreshAll();
}

async function send(id: string) {
  const r = mine[id];
  if (!r || r.sent) return;
  const { name, branch, note, lat, lon, onSite } = r;
  const j = await call({ action: 'report', placeId: id, name, branch, note, lat, lon, onSite: !!onSite, device: await deviceId() });
  // لو سحبه قبل ما يوصل الرد ما نرجّعه
  if (!j?.ok || !mine[id]) return;
  setMine(withAnswers({ ...mine, [id]: { ...mine[id], sent: true } }, [{ id, status: j.status ?? 'wait' }], Date.now()));
}

/** بلاغات ما وصلت السيرفر (بدون نت وقتها، أو وصل حد اليوم) */
async function resend() {
  for (const id of Object.keys(mine)) await send(id);
}

void (async () => {
  try {
    // بلاغ صار قبل ما يخلص التحميل يبقى
    mine = { ...readReports(JSON.parse((await AsyncStorage.getItem(MINE_KEY)) ?? '{}'), Date.now()), ...mine };
    const saved = JSON.parse((await AsyncStorage.getItem(ALL_KEY)) ?? 'null') as { ids: string[]; points?: unknown; at: number } | null;
    if (saved) { all = new Set(saved.ids); allPoints = pointsOf(saved.points); allAt = saved.at; }
  } catch { /* تخزين تالف: نبدأ فاضي */ }
  emit();
  if (Date.now() - allAt > REFRESH_MS) void refreshAll();
  await resend();
  await askAnswers();
})();

/** أكد الدعم إنه مقفل، برقمه أو بمكانه واسمه. البلاغ اللي ينتظر ما يشيله */
export function isClosed(p: PlaceRef): boolean {
  if (Date.now() - allAt > REFRESH_MS) { void refreshAll(); void askAnswers(); }
  const id = sharedId(p.id) ?? p.id;
  return all.has(id) || mine[id]?.status === 'closed' || allPoints.some((q) => sameStore(p, q));
}

/** محل نقدر نرسل عنه بلاغ، وما عليه بلاغ منه ينتظر */
export const reportable = (id: string): boolean => canReport(mine, id);

/** onSite: الجوال عند المحل (يحسبها المحرك من الموقع الحقيقي)، يفيد الدعم وهو يتأكد */
export function reportClosed(p: PlaceRef, onSite: boolean, title?: string, note?: string) {
  const id = sharedId(p.id);
  if (!id || !canReport(mine, id)) return;
  const { name, branch, lat, lon } = p;
  setMine({ ...mine, [id]: { name, title, branch, note: note?.trim() || undefined, lat, lon, onSite, at: Date.now(), sent: false, status: 'wait' } });
  void send(id);
}

/** يسحب بلاغه (أو يشيله من القائمة بعد الرد): ينحذف من الجوال ومن السيرفر. رد الدعم نفسه يبقى */
export function undoClosed(id: string) {
  setMine(Object.fromEntries(Object.entries(mine).filter(([k]) => k !== id)));
  void deviceId().then((device) => call({ action: 'undo', placeId: id, device }));
}

/** «احذف كل بياناتي»: بلاغاتك تنمسح من الجوال، واللي وصل السيرفر يبقى للدعم */
export function forgetMine() {
  mine = {};
  AsyncStorage.removeItem(MINE_KEY).catch(() => undefined);
  emit();
}

/** بلاغاتك (للإعدادات). `mine` كائن جديد مع كل تغيير */
export function useMyClosed(): MyReports {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => mine);
}
