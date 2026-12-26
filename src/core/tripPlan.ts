import { areaOf, quarterOf } from './brandAreas';
import { estimateDetourFallback } from './detour';
import { placeMatches } from './gate';
import { angleDiff, bearingDeg, distanceM, type LatLon } from './geo';
import { sameShops, sourcesOf } from './placeSource';
import { tileBounds, tileOf } from './placeTiles';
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

/** «خضار» و«بقالة» نفس المحل، فأغراضهم مع بعض. اللي ما له محل أبد يبقى بفئته */
function shopsOf(categories: CategoryId[]): CategoryId[] {
  const shops = sameShops(categories);
  return shops.length ? shops : [...categories];
}

function targetKey(t: Target): string {
  switch (t.kind) {
    case 'category': return `c:${shopsOf(t.categories).sort().join('+')}`;
    case 'brand': return `b:${t.brandId}`;
    case 'place': return `p:${t.place.id}`;
  }
}

/** الفئات اللي نقدر نسأل عنها («خضار» ← بقالة) */
export function askable(categories: CategoryId[]): CategoryId[] {
  return sourcesOf(categories);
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
      key, reminders: [r],
      target: r.target.kind === 'category' ? { ...r.target, categories: shopsOf(r.target.categories) } : r.target,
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
  /** الوقت من البداية بالثواني لكل نقطة: الطريق السريع غير شوارع الحي */
  times: number[];
  /** ديورات في الطريق نفسه بالمتر من البداية: لازم تسويها حتى بدون محلات (طلعة مول على الجهة الثانية) */
  uturns: number[];
}

/** `turns`: وين الديورات في `coords` */
export function makeLine(coords: LatLon[], times: number[] = coords.map(() => 0), turns: number[] = []): Line {
  const at: number[] = [];
  let sum = 0;
  coords.forEach((p, i) => {
    if (i) sum += distanceM(coords[i - 1], p);
    at.push(sum);
  });
  return { coords, at, length: sum, times, uturns: turns.map((i) => at[i] ?? 0) };
}

/** نقطة على الخط، واتجاه السير عندها، والوقت من البداية */
export function pointAt(line: Line, alongM: number): LatLon & { bearing: number; sec: number } {
  const d = Math.min(Math.max(alongM, 0), line.length);
  const last = line.coords.length - 1;
  let i = Math.min(1, last);
  for (let hi = last; i < hi;) {
    const mid = (i + hi) >> 1;
    if (line.at[mid] >= d) hi = mid; else i = mid + 1;
  }
  while (i < last && line.at[i] === line.at[i - 1]) i++; // نقطة مكررة
  const h = Math.max(0, i - 1);
  const a = line.coords[h];
  const b = line.coords[i];
  const seg = line.at[i] - line.at[h];
  const t = seg ? (d - line.at[h]) / seg : 0;
  return {
    lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t,
    bearing: seg ? bearingDeg(a, b) : 0, sec: line.times[h] + (line.times[i] - line.times[h]) * t,
  };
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
  /** تقدير هندسي قبل ما نحسب السواقة الفعلية */
  detourSec: number;
  /** جهتك من الطريق (السواقة على اليمين). الجهة الثانية غالبًا تحتاج ديورة */
  right: boolean;
  /** وراك من البداية، أو بعد الوجهة: لازم ترجع له */
  outside: boolean;
  /** عند لفّة في طريقك: ممكن بابه على الشارع الثاني، فاللي مثله بدون زاوية يطلع قبله */
  corner: boolean;
}

/** أقرب من كذا للخط ما يفرق وين جهته (دقة مكان المحل) */
const SIDE_M = 12;
/** المحل وراك بأكثر من كذا من البداية، أو بعد الوجهة: ما ينعرض */
const BEHIND_M = 20;
const PAST_M = 80;
/** لفّة أكثر من كذا درجة، وأقرب من كذا متر للمحل، تخلّيه «عند لفّة» */
const TURN_DEG = 45;
const CORNER_NEAR_M = 120;

/** محلات نوع واحد حول الخط، قبل التأكد من السواقة. جهتك أول، ثم الأقرب للطريق */
export function optionsFor(need: Need, places: Place[], line: Line, maxDetourSec: number): Option[] {
  const t = need.target;
  // محل محدد باسمه: هو نفسه، حتى لو بعيد عن الخط
  if (t.kind === 'place') {
    const p = t.place;
    return [toOption({ id: `sp:${p.id}`, name: p.name, lat: p.lat, lon: p.lon, branch: p.branch, categories: [], brands: [] }, line)];
  }
  return places
    .filter((p) => placeMatches(need.reminders[0], p))
    .map((p) => toOption(p, line))
    .filter((o) => !o.outside && o.detourSec <= maxDetourSec)
    .sort((a, b) => Number(b.right) - Number(a.right) || Math.round(a.offM / 100) - Math.round(b.offM / 100) || a.alongM - b.alongM);
}

/** كم متر المحل قدام النقطة باتجاه معيّن (سالب = وراها) */
function aheadOf(from: LatLon, bearing: number, p: LatLon): number {
  return distanceM(from, p) * Math.cos(((bearingDeg(from, p) - bearing) * Math.PI) / 180);
}

export function toOption(place: Place, line: Line): Option {
  const on = nearOnLine(line, place);
  const at = pointAt(line, on.alongM);
  const turn = ((bearingDeg(at, place) - at.bearing) % 360 + 360) % 360;
  let outside = false;
  // اتجاه البداية والنهاية من أول وآخر ١٥٠ م: طلعة الموقف لحالها ممكن تكون عكس الطريق
  const near = Math.min(150, line.length);
  if (on.alongM < 1) outside = aheadOf(line.coords[0], bearingDeg(line.coords[0], pointAt(line, near)), place) < -BEHIND_M;
  else if (on.alongM > line.length - 1) {
    const end = line.coords[line.coords.length - 1];
    outside = aheadOf(end, bearingDeg(pointAt(line, line.length - near), end), place) > PAST_M;
  }
  // الاتجاه على ٢٠ م، عشان تعرّج صغير بالخط ما ينحسب لفّة
  const heading = (m: number) => bearingDeg(pointAt(line, m - 10), pointAt(line, m + 10));
  const here = heading(on.alongM);
  let corner = false;
  for (let d = -CORNER_NEAR_M; d <= CORNER_NEAR_M && !corner; d += 15) {
    const m = on.alongM + d;
    corner = m > 0 && m < line.length && angleDiff(heading(m), here) > TURN_DEG;
  }
  return { place, ...on, detourSec: estimateDetourFallback(on.offM).seconds, right: on.offM <= SIDE_M || turn < 180, outside, corner };
}

/** كم محل نتأكد من سواقته لكل نوع. الأول من جهتك، وربعها من الجهة الثانية (ممكن الشارع بدون جزيرة) */
export const CHECK_PER_NEED = 12;

/** اللي نتأكد منها من محلات نوع: موزعة على الطريق، مو كلها عند البداية. `done` اللي انحكم عليها قبل */
export function toCheck(all: Option[], done: ReadonlyMap<string, Drive> = new Map()): Option[] {
  const options = all.filter((o) => !done.has(o.place.id));
  const right = options.filter((o) => o.right);
  const left = options.filter((o) => !o.right);
  const lefts = Math.min(left.length, Math.max(CHECK_PER_NEED / 4, CHECK_PER_NEED - right.length));
  const along = (list: Option[], n: number) => {
    // الملاصق للطريق نصيبه الأول
    const close = list.filter((o) => o.offM <= 120).sort((a, b) => a.alongM - b.alongM);
    const got = spread(close, n);
    return [...got, ...list.filter((o) => o.offM > 120).slice(0, n - got.length)];
  };
  return [...along(right, CHECK_PER_NEED - lefts), ...along(left, lefts)];
}

// ——— «كله قدامي»: السواقة الفعلية للمحل ———

/**
 * قاعدة صاحب المشروع (٢٥ ديسمبر ٢٠٢٦): كل محل يكون قدامك، بدون ديورة ولا رجعة ولا محل وراك، واللي ما يزيد الوقت واجد ينعرض
 * («دانكن على الطريق ليه ما انحط؟»). البعد عن الخط لحاله ما يكفي: محل على بعد ٣٠ م في الجهة الثانية من طريق فيه جزيرة يحتاج
 * ديورتين. فنسأل خدمة المسار: من نقطة قبله على طريقك ← المحل ← نقطة بعده على طريقك، ونقارن الوقت بالطريق نفسه. الحد هو
 * «كم دقيقة تتأخر عشان تمر؟» من الإعدادات (٣ دقايق). الزاوية وشارع الخدمة والدخلة الصغيرة ما تنشال إلا لو أخرتك.
 */
const WINDOW_M = 2000;
/** كم متر عكس اتجاهك جنب طريقك نعتبرها رجعة. أقل منها لفّة حول المحل نفسه */
const MAX_BACK_M = 250;
/** جنب طريقك: يشمل الجهة الثانية وشارع الخدمة والشارع اللي وراه */
const NEAR_ROAD_M = 200;

export interface RoadSpan {
  name: string;
  meters: number;
}

export interface Leg {
  /** أسماء الشوارع بالترتيب */
  roads?: RoadSpan[];
  distance: number;
  duration: number;
  /** فيها ديورة */
  uturn: boolean;
  /** وين الديورات في `coords`. بدونه: وحدة لو `uturn` */
  turns?: number[];
  coords: LatLon[];
  /** الوقت من أول الجزء لكل نقطة */
  times: number[];
}

export interface ViaPoint extends LatLon {
  /** نلزم المسار يمر باتجاهك هنا */
  bearing?: number;
}

export interface Drive {
  extraSec: number;
  extraM: number;
  /** ديورة أو رجعة */
  turnsBack: boolean;
}

function windowOf(line: Line, o: OnLine): [number, number] {
  return [Math.max(0, o.alongM - WINDOW_M), Math.min(line.length, o.alongM + WINDOW_M)];
}

/** نقاط السؤال لمحل: قبله، هو، بعده */
export function checkPoints(line: Line, o: Option): [ViaPoint, ViaPoint, ViaPoint] {
  const [a, b] = windowOf(line, o);
  return [pointAt(line, a), { lat: o.place.lat, lon: o.place.lon }, pointAt(line, b)];
}

/** أمتار ماشيها عكس اتجاه الطريق وهو جنبه */
export function backwardM(line: Line, path: LatLon[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) {
    const d = distanceM(path[i - 1], path[i]);
    if (d < 1) continue;
    const on = nearOnLine(line, { lat: (path[i - 1].lat + path[i].lat) / 2, lon: (path[i - 1].lon + path[i].lon) / 2 });
    if (on.offM <= NEAR_ROAD_M && angleDiff(bearingDeg(path[i - 1], path[i]), pointAt(line, on.alongM).bearing) > 120) sum += d;
  }
  return sum;
}

/** جزء من الخط، عشان المقارنة ما تمر على مشوار طويل كامل */
function cut(line: Line, from: number, to: number): Line {
  const a = pointAt(line, from);
  const b = pointAt(line, to);
  return makeLine([a, ...line.coords.filter((_, i) => line.at[i] > from && line.at[i] < to), b].map((p) => ({ lat: p.lat, lon: p.lon })));
}

const uturnsIn = (legs: Leg[]) => legs.reduce((n, l) => n + (l.uturn ? Math.max(1, l.turns?.length ?? 1) : 0), 0);

/** حكم السواقة: `legs` من قبل المحل له، ومنه للي بعده. الديورة اللي في طريقك أصلًا ما تنحسب على المحل */
export function judgeDrive(line: Line, o: Option, legs: [Leg, Leg]): Drive {
  const [a, b] = windowOf(line, o);
  const [l1, l2] = legs;
  const extraM = Math.max(0, l1.distance + l2.distance - (b - a));
  const extraSec = Math.max(0, Math.round(l1.duration + l2.duration - (pointAt(line, b).sec - pointAt(line, a).sec)));
  const part = cut(line, a, b);
  const own = line.uturns.filter((m) => m >= a - 1 && m <= b).length;
  const back = o.outside || uturnsIn(legs) > own
    || backwardM(part, l1.coords) + backwardM(part, l2.coords) - (own ? backwardM(part, part.coords) : 0) > MAX_BACK_M;
  return { extraSec, extraM, turnsBack: back };
}

/** بدون خدمة المسار: نقبل اللي على جهتك وملاصق للطريق بس */
export function guessDrive(o: Option): Drive {
  return { extraSec: o.detourSec, extraM: o.offM * 2, turnsBack: o.outside || !o.right || o.offM > 120 };
}

/** المسار مع المحلات كلها فيه ديورة أو رجعة ما كانت في طريقك أصلًا؟ (كل محل لحاله سليم، بس ممكن اللفّة بينهم) */
export function viaTurnsBack(line: Line, base: Leg[], via: Leg[]): boolean {
  if (uturnsIn(via) > uturnsIn(base)) return true;
  const path = via.flatMap((l) => l.coords);
  // مشوار بين مدن: الحساب ثقيل، ونكتفي بحكم كل محل لحاله
  return path.length * line.coords.length < 4_000_000 && backwardM(line, path) - (line.uturns.length ? backwardM(line, line.coords) : 0) > MAX_BACK_M * 2;
}

export interface Ahead extends Option {
  drive: Drive;
}

/** اللي قدامك وما يأخرك أكثر من حدك: الأقل وقت أول (بالدقيقة)، واللي عند لفّة بعد غيره، ثم الأقرب من البداية */
export function aheadOnly(options: Option[], drives: ReadonlyMap<string, Drive>, maxDetourSec: number): Ahead[] {
  return options
    .flatMap((o) => { const drive = drives.get(o.place.id); return drive && !drive.turnsBack && drive.extraSec <= maxDetourSec ? [{ ...o, drive }] : []; })
    .sort((a, b) => Math.round(a.drive.extraSec / 60) - Math.round(b.drive.extraSec / 60) || Number(a.corner) - Number(b.corner) || a.alongM - b.alongM);
}

/** اللي لقيناه وما عرضناه وليش، الأقل وقت أول: «ليه ما انحط؟» */
export function leftOut(options: Option[], drives: ReadonlyMap<string, Drive>, maxDetourSec: number): Ahead[] {
  return options
    .flatMap((o) => { const drive = drives.get(o.place.id); return drive && (drive.turnsBack || drive.extraSec > maxDetourSec) ? [{ ...o, drive }] : []; })
    .sort((a, b) => a.drive.extraSec - b.drive.extraSec);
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
export const googleId = (id: string) => (id.startsWith('gp:') ? id.slice(3) : null);

/**
 * رابط خرائط Google بالمشوار كامل (https://developers.google.com/maps/documentation/urls/get-started). بدون `from` يبدأ من موقع
 * الجوال. رقم المكان عند Google يطلّع اسم المحل بدل الإحداثيات، ولازم يكون لكل نقاط التوقف أو لا ينرسل (الترتيب واحد لواحد).
 * `shape`: نقطة مرور قبل المحل رقم `before`، عشان Google يمشي على الطريق المختار (الرابط ما فيه طريقة ثانية).
 */
export function googleMapsUrl(to: LatLon & { id?: string }, stops: Stop[], from?: LatLon | null, shape?: (LatLon & { before: number }) | null): string {
  const params: [string, string][] = [['api', '1']];
  if (from) params.push(['origin', ll(from)]);
  params.push(['destination', ll(to)]);
  const destId = to.id ? googleId(to.id) : null;
  if (destId) params.push(['destination_place_id', destId]);
  const list = stops.slice(0, MAX_STOPS);
  const pass = shape && list.length < MAX_STOPS ? shape : null;
  const points: (LatLon & { id?: string })[] = list.map((s) => s.place);
  if (pass) points.splice(pass.before, 0, pass);
  if (points.length) {
    params.push(['waypoints', points.map(ll).join('|')]);
    const ids = points.map((p) => googleId(p.id ?? ''));
    if (ids.every(Boolean)) params.push(['waypoint_place_ids', ids.join('|')]);
  }
  params.push(['travelmode', 'driving']);
  return `https://www.google.com/maps/dir/?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
