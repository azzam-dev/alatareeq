import { areaOf, quarterOf } from './brandAreas';
import { estimateDetourFallback } from './detour';
import { placeMatches } from './gate';
import { distanceM, type LatLon } from './geo';
import { GOOGLE_TYPES } from './googlePlaces';
import { hasPlaceSource, tileBounds, tileOf } from './placeTiles';
import type { CategoryId, Place, Reminder, Target } from './types';

/**
 * «رايح لوجهة»: تحدد وين رايح، ولكل نوع محل تحتاجه نعطيك المحلات اللي على خط مشوارك، تختار منها، ونرسم الخط عليها ونفتحه في
 * خرائط Google بنقاط توقف. النظام الأول (التنبيه وأنت تسوق) ما يتغير.
 *
 * الصرفية: المحفوظ (الجوال والسيرفر) أول وبدون طلبات، ثم Google للناقص بس، و`PLAN_REQUESTS` طلب بالكثير لكل بحث.
 */

/** حد روابط خرائط Google (توثيق Maps URLs، ديسمبر ٢٠٢٦): ٩ نقاط توقف في التطبيق، و٣ لو انفتح الرابط في متصفح الجوال */
export const MAX_STOPS = 9;
export const MAX_STOPS_BROWSER = 3;
/** أقصى طلبات Google لكل بحث. حد الدالة نفسها ٨ للمربعات (`MAX_FETCHES`)، ومفتاح التجربة ١٠٠ باليوم */
export const PLAN_REQUESTS = 8;
/** كم اختيار يكفي لنوع المحل قبل ما نسأل Google */
export const ENOUGH_OPTIONS = 3;

// ——— وش تحتاج ———

/** أغراض من نفس المحل: «خبز» و«حليب» من بقالة */
export interface Need {
  key: string;
  target: Target;
  reminders: Reminder[];
  /** فيه أماكن لهالنوع أصلًا (بعض الفئات ما لها نوع عند Google) */
  searchable: boolean;
}

function targetKey(t: Target): string {
  switch (t.kind) {
    case 'category': return `c:${[...t.categories].sort().join('+')}`;
    case 'brand': return `b:${t.brandId}`;
    case 'place': return `p:${t.place.id}`;
  }
}

/** الفئات اللي نقدر نسأل عنها */
export function askable(categories: CategoryId[]): CategoryId[] {
  return categories.filter((c) => hasPlaceSource(c) && GOOGLE_TYPES[c] !== null);
}

/** التذاكير الحالية مجموعة بالمحل. المؤجلة («من بكرة») ما تدخل */
export function needsOf(reminders: Reminder[], now: number): Need[] {
  const out = new Map<string, Need>();
  for (const r of reminders) {
    if (r.status !== 'active' || !r.target || (r.notBefore && r.notBefore > now)) continue;
    const key = targetKey(r.target);
    const have = out.get(key);
    if (have) { have.reminders.push(r); continue; }
    out.set(key, {
      key, target: r.target, reminders: [r],
      searchable: r.target.kind !== 'category' || askable(r.target.categories).length > 0,
    });
  }
  return [...out.values()];
}

// ——— خط المشوار ———

export interface Line {
  coords: LatLon[];
  /** المسافة من البداية لكل نقطة */
  at: number[];
  length: number;
}

export function makeLine(coords: LatLon[]): Line {
  const at: number[] = [];
  let sum = 0;
  coords.forEach((p, i) => {
    if (i) sum += distanceM(coords[i - 1], p);
    at.push(sum);
  });
  return { coords, at, length: sum };
}

export interface OnLine {
  /** البعد عن الخط */
  offM: number;
  /** وين على الخط من البداية */
  alongM: number;
}

const M_PER_DEG = 111_320;

/** أقرب نقطة على الخط */
export function nearOnLine(line: Line, p: LatLon): OnLine {
  if (line.coords.length < 2) return { offM: line.coords[0] ? distanceM(line.coords[0], p) : Infinity, alongM: 0 };
  const kx = M_PER_DEG * Math.cos((p.lat * Math.PI) / 180);
  let best: OnLine = { offM: Infinity, alongM: 0 };
  for (let i = 1; i < line.coords.length; i++) {
    const a = line.coords[i - 1];
    const b = line.coords[i];
    // إحداثيات بالمتر حول المكان نفسه
    const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * M_PER_DEG;
    const dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * M_PER_DEG;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off < best.offM) best = { offM: off, alongM: line.at[i - 1] + t * (line.at[i] - line.at[i - 1]) };
  }
  return best;
}

/** نقاط على الخط كل `stepM` بالكثير، مع البداية والنهاية */
export function sampleLine(line: Line, stepM: number): (LatLon & { alongM: number })[] {
  const out: (LatLon & { alongM: number })[] = [];
  line.coords.forEach((b, i) => {
    if (i) {
      const a = line.coords[i - 1];
      const d = line.at[i] - line.at[i - 1];
      const n = Math.ceil(d / stepM);
      for (let k = 1; k < n; k++) {
        out.push({ lat: a.lat + ((b.lat - a.lat) * k) / n, lon: a.lon + ((b.lon - a.lon) * k) / n, alongM: line.at[i - 1] + (d * k) / n });
      }
    }
    // المسار من OSRM نقاطه متقاربة: نكتفي بنقطة كل `stepM`
    const last = out[out.length - 1];
    if (!last || line.at[i] - last.alongM >= stepM || i === line.coords.length - 1) out.push({ ...b, alongM: line.at[i] });
  });
  return out;
}

/** كم يبعد المحل عن الخط بالكثير عشان ما يأخرك أكثر من حدك (عكس `estimateDetourFallback`) */
export function maxOffM(maxDetourSec: number): number {
  const perMeter = estimateDetourFallback(1000).seconds - estimateDetourFallback(0).seconds;
  return Math.max(100, ((maxDetourSec - estimateDetourFallback(0).seconds) * 1000) / perMeter);
}

// ——— المحلات ———

export interface Option extends OnLine {
  place: Place;
  /** تقدير قبل ما نحسب المسار الفعلي */
  detourSec: number;
}

/** محلات نوع واحد على الخط، الأقل تأخير أول ثم الأقرب من البداية */
export function optionsFor(need: Need, places: Place[], line: Line, maxDetourSec: number): Option[] {
  const t = need.target;
  // محل محدد باسمه: هو نفسه، حتى لو بعيد عن الخط
  if (t.kind === 'place') {
    const p = t.place;
    return [option({ id: `sp:${p.id}`, name: p.name, lat: p.lat, lon: p.lon, branch: p.branch, categories: [], brands: [] }, line)];
  }
  return places
    .filter((p) => placeMatches(need.reminders[0], p))
    .map((p) => option(p, line))
    .filter((o) => o.detourSec <= maxDetourSec)
    .sort((a, b) => Math.round(a.detourSec / 60) - Math.round(b.detourSec / 60) || a.alongM - b.alongM);
}

function option(place: Place, line: Line): Option {
  const on = nearOnLine(line, place);
  return { place, ...on, detourSec: estimateDetourFallback(on.offM).seconds };
}

/** اختيارات المستخدم: نوع المحل ← المحل */
export type Picks = Record<string, Place>;

export interface Stop {
  place: Place;
  reminders: Reminder[];
}

/** المحلات المختارة بترتيبها على الطريق، والمحل اللي يكفي لنوعين نقطة وحدة */
export function stopsOf(picks: Picks, needs: Need[], line: Line): Stop[] {
  const byId = new Map<string, Stop>();
  for (const n of needs) {
    const place = picks[n.key];
    if (!place) continue;
    const have = byId.get(place.id);
    if (have) have.reminders.push(...n.reminders);
    else byId.set(place.id, { place, reminders: [...n.reminders] });
  }
  return [...byId.values()]
    .map((s) => ({ s, at: nearOnLine(line, s.place).alongM }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.s);
}

/** يختار محل لنوع، ويختاره كمان لكل نوع ثاني يلقاه فيه وما اخترت له. `null` لو وصلت حد نقاط التوقف */
export function pickPlace(picks: Picks, needs: Need[], key: string, place: Place): Picks | null {
  const next: Picks = { ...picks, [key]: place };
  for (const n of needs) if (!next[n.key] && n.target.kind !== 'place' && placeMatches(n.reminders[0], place)) next[n.key] = place;
  const live = needs.map((n) => next[n.key]?.id).filter(Boolean);
  return new Set(live).size > MAX_STOPS ? null : next;
}

// ——— وش نسأل عنه ———

export interface RouteTile {
  id: string;
  /** وين يبدأ على الخط */
  alongM: number;
  /** كم متر تقريبًا من الخط داخل المربع (٠: جنب الخط بس) */
  insideM: number;
}

const SAMPLE_M = 150;

/** المربعات اللي يمر فيها الخط أو تبعد عنه `marginM` بالكثير، بترتيب الطريق */
export function tilesAlong(line: Line, marginM: number): RouteTile[] {
  const out = new Map<string, RouteTile>();
  for (const s of sampleLine(line, SAMPLE_M)) {
    const [row, col] = tileOf(s.lat, s.lon).split(':').map(Number);
    const n = Math.ceil(marginM / 1400);
    for (let r = row - n; r <= row + n; r++) {
      for (let c = col - n; c <= col + n; c++) {
        const id = `${r}:${c}`;
        const inside = r === row && c === col;
        const have = out.get(id);
        if (have) { if (inside) have.insideM += SAMPLE_M; continue; }
        const b = tileBounds(id);
        const near = { lat: Math.min(Math.max(s.lat, b.south), b.north), lon: Math.min(Math.max(s.lon, b.west), b.east) };
        if (inside || distanceM(s, near) <= marginM) out.set(id, { id, alongM: s.alongM, insideM: inside ? SAMPLE_M : 0 });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.alongM - b.alongM);
}

/** `n` عناصر موزعة بالتساوي، والأولى منها موزعة كمان: لو وقف السيرفر بالنص (الحد) ما يكون كله من أول الطريق */
export function spread<T>(list: T[], n: number): T[] {
  if (n <= 0) return [];
  const even = list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]);
  return [...even.filter((_, i) => i % 2 === 0), ...even.filter((_, i) => i % 2 === 1)];
}

/** أقل من كذا داخل المربع: الخط يقطع زاويته بس، فما نصرف عليه طلب إلا لو ما بقى غيره */
const CORNER_M = 400;

/**
 * المربعات اللي نسأل Google عنها من الناقصة: اللي يمر فيها الطريق، موزعة عليه.
 * الفئات أكثر من وحدة: المربع ممكن يصرف طلبين (`extraCategory`)، فنحسبه باثنين عشان ما نتجاوز `budget`.
 */
export function tilesToAsk(missing: RouteTile[], categories: number, budget: number): string[] {
  if (!categories || budget <= 0) return [];
  // السيرفر يوقف عند ٨ لحاله، فلو الميزانية كاملة نرسل ٨ ويجيب اللي يقدر عليه
  const n = budget >= PLAN_REQUESTS ? PLAN_REQUESTS : Math.floor(budget / (categories > 1 ? 2 : 1));
  const on = missing.filter((t) => t.insideM >= CORNER_M);
  const pool = on.length ? on : missing.filter((t) => t.insideM > 0);
  return spread(pool, n).map((t) => t.id);
}

/** مناطق البراند (≈ ١٢ كم) اللي يمر فيها الخط، موزعة. كل نقطة تعطي المنطقة وربعها */
export function brandPoints(line: Line): LatLon[] {
  const seen = new Set<string>();
  const out: LatLon[] = [];
  for (const s of sampleLine(line, 500)) {
    const q = quarterOf(s.lat, s.lon);
    if (seen.has(q)) continue;
    seen.add(q);
    out.push({ lat: s.lat, lon: s.lon });
  }
  // أول نقطة لكل منطقة قبل باقي أرباعها، عشان الطلبات القليلة تغطي الطريق كله
  const areas = new Set<string>();
  const first: LatLon[] = [];
  const rest: LatLon[] = [];
  for (const p of out) {
    const a = areaOf(p.lat, p.lon);
    if (areas.has(a)) rest.push(p);
    else { areas.add(a); first.push(p); }
  }
  return [...first, ...rest];
}

// ——— رابط خرائط Google ———

const ll = (p: LatLon) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
const googleId = (id: string) => (id.startsWith('gp:') ? id.slice(3) : null);

/**
 * رابط خرائط Google بالمشوار كامل (https://developers.google.com/maps/documentation/urls/get-started). بدون `from` يبدأ من موقع
 * الجوال. رقم المكان عند Google يطلّع اسم المحل بدل الإحداثيات، ولازم يكون لكل نقاط التوقف أو لا ينرسل (الترتيب واحد لواحد).
 */
export function googleMapsUrl(to: LatLon & { id?: string }, stops: Stop[], from?: LatLon | null): string {
  const params: [string, string][] = [['api', '1']];
  if (from) params.push(['origin', ll(from)]);
  params.push(['destination', ll(to)]);
  const destId = to.id ? googleId(to.id) : null;
  if (destId) params.push(['destination_place_id', destId]);
  const list = stops.slice(0, MAX_STOPS);
  if (list.length) {
    params.push(['waypoints', list.map((s) => ll(s.place)).join('|')]);
    const ids = list.map((s) => googleId(s.place.id));
    if (ids.every(Boolean)) params.push(['waypoint_place_ids', ids.join('|')]);
  }
  params.push(['travelmode', 'driving']);
  return `https://www.google.com/maps/dir/?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
