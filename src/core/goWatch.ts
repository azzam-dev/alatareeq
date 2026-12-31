import { distanceM, relativeTo, type LatLon } from './geo';

/**
 * بعد «اذهب»: وصل المحل ووقف، ولا تجاوزه وكمّل؟ قبلها كانت أغراضه تسكت لين يجاوب «حصلت؟»، حتى لو تجاوز المحل.
 * السبب (مشوار ٢٨ ديسمبر ٢٠٢٦ في الزلفي): «اذهب» لمحل، هدّى جنبه ٩ م وكمّل، ومر على بقالة ثانية بـ٦٠ م وما نبهناه.
 */
export interface GoWatch {
  closest: number;
  /** كم وقف حوله، بالملي ثانية */
  still: number;
  last?: { me: LatLon; t: number };
}

export type GoState = 'going' | 'stayed' | 'passed';

/** حول المحل: موقفه جزء منه، ومكانه في الخريطة مو دقيق */
export const GO_NEAR_M = 150;
/** وقف هالمدة = دخله. أقل منها زحمة أو إشارة. وإشارة أطول منها جنب المحل تنحسب وقفة، والسؤال يطلع له وهو واقف */
export const GO_STAY_MS = 60_000;
/** تجاوزه وبعد عنه هالمسافة: أقرب من كذا ممكن يكون رايح للفّة (U-turn) ويرجع له */
export const GO_PASSED_M = 400;
/** وقف لحظة ثم كمّل: ما نجزم إنه ما أخذ شي، فالسؤال يبقى لنهاية المشوار */
export const GO_BRIEF_MS = 10_000;
/** أبطأ من كذا (م/ث) واقف */
const STILL_MS = 3;
/** انقطع الموقع (خرائط Google مفتوحة أو الجوال مقفول) مدة أطول من كذا: الوقت الزايد عن مدة الطريق ممكن يكون وقفة */
const GAP_MS = 20_000;
const GAP_SPEED = 8;
const GAP_NEAR_M = 300;

export const newGoWatch = (): GoWatch => ({ closest: Infinity, still: 0 });

/** ينادى مع كل موقع، ويعدّل `w` */
export function watchGo(w: GoWatch, me: LatLon, heading: number | null, speed: number, t: number, place: LatLon): GoState {
  const d = distanceM(me, place);
  if (w.last) {
    const dt = Math.max(0, t - w.last.t);
    const near = between(w.last.me, me, place);
    w.closest = Math.min(w.closest, near);
    if (dt > GAP_MS) {
      if (near <= GAP_NEAR_M) w.still += Math.max(0, dt - (distanceM(w.last.me, me) / GAP_SPEED) * 1000);
    } else if (d <= GO_NEAR_M && speed < STILL_MS) w.still += dt;
  }
  w.last = { me, t };
  w.closest = Math.min(w.closest, d);
  if (w.still >= GO_STAY_MS) return 'stayed';
  const away = heading !== null && speed >= STILL_MS && relativeTo(me, heading, place).angle > 100;
  return away && d >= w.closest + GO_PASSED_M ? 'passed' : 'going';
}

/** أقرب مسافة للمحل على الخط بين موقعين */
function between(a: LatLon, b: LatLon, p: LatLon): number {
  const kx = Math.cos((p.lat * Math.PI) / 180);
  const [ax, ay, bx, by] = [(a.lon - p.lon) * kx, a.lat - p.lat, (b.lon - p.lon) * kx, b.lat - p.lat];
  const [dx, dy] = [bx - ax, by - ay];
  const len = dx * dx + dy * dy;
  const f = len ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len)) : 0;
  return distanceM({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }, p);
}
