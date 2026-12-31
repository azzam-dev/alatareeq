import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { sameStore, type StorePoint } from '../../../src/core/sameStore';
import { deviceId } from './deviceId';
import { fetchWithin } from './net';

/**
 * «المحل مقفل نهائيًا»: مصادر الأماكن ما تعرف دايم إن المحل سكّر. قاعدة صاحب المشروع «أي شك ما يطلع»: اللي بلّغت عنه ينشال
 * عندك فورًا، ولو بلّغت والجوال عند المحل (١٥٠ م) ينشال عند الكل من بلاغ واحد (دالة `closed-places`). البلاغ من بعيد عندك بس.
 * رقم المحل يختلف بين TomTom وGoogle، فنطابق كمان بالمكان والاسم (`sameStore`): بلاغ «محطة اليمامة» من TomTom يمسكها عند Google.
 * الأماكن المحددة يدويًا (`sp:`) عندك بس، لأن رقمها ما يعرفه غيرك.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const MINE_KEY = 'alatareeq:closed:mine';
const ALL_KEY = 'alatareeq:closed:all';
/** نحدّث قائمة الكل كل ٦ ساعات بالكثير */
const REFRESH_MS = 6 * 3_600_000;

export interface MyReport {
  /** اسمه عند المصدر، للمطابقة */
  name: string;
  /** اللي انعرض له وقت البلاغ («بقالة» لو اسمه ما ينقرا) */
  title?: string;
  at: number;
  /** وصل السيرفر (وإلا نحاول مرة ثانية)، أو ما ينرسل أصلًا (من بعيد) */
  sent: boolean;
  lat?: number;
  lon?: number;
  /** بلّغ والجوال عند المحل: ينرسل للسيرفر وينشال عند الكل */
  onSite?: boolean;
}

/** محل يتشيك عليه: رقمه، ومكانه واسمه للمطابقة بين المصادر */
export interface PlaceRef extends StorePoint {
  id: string;
}

let mine: Record<string, MyReport> = {};
let all = new Set<string>();
/** المقفلة عند الكل بمكانها واسمها */
let allPoints: StorePoint[] = [];
let allAt = 0;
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

const shared = (id: string) => id.startsWith('tt:') || id.startsWith('gp:');

function saveMine() {
  AsyncStorage.setItem(MINE_KEY, JSON.stringify(mine)).catch(() => undefined);
}

async function refreshAll() {
  const j = await call({ action: 'list' });
  if (!Array.isArray(j?.closed)) return;
  all = new Set(j.closed as string[]);
  allPoints = pointsOf(j.places);
  allAt = Date.now();
  AsyncStorage.setItem(ALL_KEY, JSON.stringify({ ids: [...all], points: allPoints, at: allAt })).catch(() => undefined);
  emit();
}

function pointsOf(list: unknown): StorePoint[] {
  if (!Array.isArray(list)) return [];
  return (list as { name?: unknown; lat?: unknown; lon?: unknown }[])
    .filter((p) => typeof p?.name === 'string' && typeof p.lat === 'number' && typeof p.lon === 'number')
    .map((p) => ({ name: p.name as string, lat: p.lat as number, lon: p.lon as number }));
}

/** تبليغات من عند المحل ما وصلت السيرفر (بدون نت وقتها) */
async function resend() {
  const device = await deviceId();
  for (const [id, r] of Object.entries(mine)) {
    if (r.sent || !shared(id) || !r.onSite) continue;
    if (await call({ action: 'report', placeId: id, name: r.name, lat: r.lat, lon: r.lon, device })) {
      mine = { ...mine, [id]: { ...r, sent: true } };
      saveMine();
    }
  }
}

void (async () => {
  try {
    // تبليغ صار قبل ما يخلص التحميل يبقى
    const reports = Object.entries((JSON.parse((await AsyncStorage.getItem(MINE_KEY)) ?? '{}') ?? {}) as Record<string, MyReport>);
    mine = { ...Object.fromEntries(reports.filter(([, r]) => typeof r?.name === 'string')), ...mine };
    const saved = JSON.parse((await AsyncStorage.getItem(ALL_KEY)) ?? 'null') as { ids: string[]; points?: unknown; at: number } | null;
    if (saved) { all = new Set(saved.ids); allPoints = pointsOf(saved.points); allAt = saved.at; }
  } catch { /* تخزين تالف: نبدأ فاضي */ }
  emit();
  if (Date.now() - allAt > REFRESH_MS) void refreshAll();
  void resend();
})();

/** المحل مقفل: بلّغت عنه أنت، أو انبلّغ عنه من عنده، برقمه أو بمكانه واسمه */
export function isClosed(p: PlaceRef): boolean {
  if (Date.now() - allAt > REFRESH_MS) { allAt = Date.now(); void refreshAll(); }
  if (mine[p.id] || all.has(p.id)) return true;
  for (const r of Object.values(mine)) {
    if (r.lat !== undefined && r.lon !== undefined && sameStore(p, { name: r.name, lat: r.lat, lon: r.lon })) return true;
  }
  return allPoints.some((q) => sameStore(p, q));
}

/** onSite: الجوال عند المحل (يحسبها المحرك من الموقع الحقيقي)، فالبلاغ يشيله عند الكل */
export function reportClosed(p: PlaceRef, onSite: boolean, title?: string) {
  const { id, name, lat, lon } = p;
  if (mine[id]) return;
  const send = shared(id) && onSite;
  mine = { ...mine, [id]: { name, title, lat, lon, onSite, at: Date.now(), sent: !send } };
  saveMine();
  emit();
  if (!send) return;
  void deviceId().then(async (device) => {
    // لو رجع عنه قبل ما يوصل الرد، ما نرجّعه
    if (await call({ action: 'report', placeId: id, name, lat, lon, device }) && mine[id]) {
      mine = { ...mine, [id]: { ...mine[id], sent: true } };
      saveMine();
    }
  });
}

/** غلطت: يرجع عندك فورًا، وتبليغك ينشال من السيرفر (لو بلّغ عنه غيرك من عنده يبقى مقفل عند الكل) */
export function undoClosed(id: string) {
  mine = Object.fromEntries(Object.entries(mine).filter(([k]) => k !== id));
  saveMine();
  emit();
  if (shared(id)) void deviceId().then((device) => call({ action: 'undo', placeId: id, device })).then(() => refreshAll());
}

/** «احذف كل بياناتي»: تبليغاتك تنمسح من الجوال، واللي وصل السيرفر يبقى للكل */
export function forgetMine() {
  mine = {};
  AsyncStorage.removeItem(MINE_KEY).catch(() => undefined);
  emit();
}

/** تبليغاتك (للإعدادات). `mine` كائن جديد مع كل تغيير */
export function useMyClosed(): Record<string, MyReport> {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => mine);
}
