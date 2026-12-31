import { MAX_ROUTES, type RoutePoint, type RouteTime } from '../../../src/core/googleRoutes';

/**
 * وقت الطريق من Google مع الزحمة (دالة `route-times`). كل طريق = طلب واحد من حد Routes اليومي (١٠٠ على مفتاح التجربة، غير حد الأماكن).
 * مصدر الوقت في هالملف بس: لو تغير المزود يتغير هنا.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const TIMEOUT_MS = 12_000;
/** Google رفض (خلص حد اليوم): ننتظر قبل ما نسأل مرة ثانية */
const PAUSE_MS = 10 * 60_000;
let pausedUntil = 0;

export type TimesError = 'quota' | 'net';

/** `null` لطريق ما رد Google عليه */
export async function askRouteTimes(routes: RoutePoint[][]): Promise<(RouteTime | null)[] | TimesError> {
  if (Date.now() < pausedUntil) return 'quota';
  if (!URL || !KEY || !routes.length || routes.length > MAX_ROUTES) return 'net';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${URL}/functions/v1/route-times`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ routes }),
      signal: ctrl.signal,
    });
    const j = (await r.json().catch(() => null)) as { times?: (RouteTime | null)[]; refused?: boolean } | null;
    if (j?.refused) pausedUntil = Date.now() + PAUSE_MS;
    if (r.ok && j?.times?.some(Boolean)) return routes.map((_, i) => j.times![i] ?? null);
    return j?.refused ? 'quota' : 'net';
  } catch {
    return 'net';
  } finally {
    clearTimeout(timer);
  }
}
