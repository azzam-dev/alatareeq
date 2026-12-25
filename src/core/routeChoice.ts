import { placeMatches } from './gate';
import { angleDiff, bearingDeg, distanceM, type LatLon } from './geo';
import { MAX_STOPS, nearOnLine, pointAt, sampleLine, type Ahead, type Line, type Need, type OnLine, type Picks, type RoadSpan } from './tripPlan';

/**
 * «تختار بين كم طريق»: طلب صاحب المشروع (٢٥ ديسمبر ٢٠٢٦) يشوف الطرق للوجهة، وكل طريق وش محلاته ووقته، ويختار. الطرق من خدمة
 * المسار المجانية (OSRM)، ولو عطت طريق واحد نجرّب نقطة على يمينه ونقطة على يساره.
 */

export const MAX_CHOICES = 3;
/** طريق ثاني يشارك الأول أكثر من كذا: نفسه تقريبًا، ما يستاهل اختيار */
const SAME_SHARE = 0.8;
/** وأطول منه بأكثر من كذا بدون زحمة: ما ينعرض. مو أقل، لأن الزحمة ممكن تقلب الترتيب (وقت Google يبيّنه) */
const MAX_SLOWER = 1.45;
/** أقرب من كذا للخط الثاني: نفس الشارع (وشارع خدمته) */
const SAME_ROAD_M = 70;

const isOn = (line: Line, p: LatLon, bearing: number) => {
  const on = nearOnLine(line, p);
  return on.offM <= SAME_ROAD_M && angleDiff(pointAt(line, on.alongM).bearing, bearing) < 60;
};

/** مشوار بين مدن: خطوة أكبر، عشان الحساب ما يثقل على الجوال */
const stepOf = (line: Line) => Math.max(200, line.length / 250);

/** نقاط على الخط، وهل هي على واحد من الخطوط الثانية */
function marks(line: Line, others: Line[]): { alongM: number; shared: boolean }[] {
  return sampleLine(line, stepOf(line)).map(({ alongM }) => {
    const p = pointAt(line, alongM);
    return { alongM, shared: others.some((o) => isOn(o, p, p.bearing)) };
  });
}

/** كم من الخط (٠ إلى ١) يمشي على الخط الثاني */
export function sharedPart(line: Line, other: Line): number {
  const m = marks(line, [other]);
  return m.filter((x) => x.shared).length / m.length;
}

/** أطول قطعة ما يمر فيها أي طريق ثاني: [من، إلى] على الخط */
export function ownPart(line: Line, others: Line[]): [number, number] | null {
  let best: [number, number] | null = null;
  let from: number | null = null;
  let last = 0;
  for (const x of [...marks(line, others), { alongM: line.length, shared: true }]) {
    if (!x.shared) { from ??= x.alongM; last = x.alongM; continue; }
    if (from !== null && last > from && (!best || last - from > best[1] - best[0])) best = [from, last];
    from = null;
  }
  return best;
}

/** الطرق اللي تفرق عن بعض وما تطوّل واجد. الأول الأسرع دايم */
export function distinct<T extends { line: Line; duration: number }>(routes: T[]): T[] {
  const out: T[] = [];
  for (const r of routes) {
    if (out.length >= MAX_CHOICES) break;
    if (out.length && r.duration > out[0].duration * MAX_SLOWER) continue;
    if (out.some((o) => sharedPart(r.line, o.line) > SAME_SHARE)) continue;
    out.push(r);
  }
  return out;
}

/** نقاط على يمين ويسار نص الطريق، القريبة أول، نجرّب نمر منها لو الخدمة ما عطت إلا طريق واحد */
export function sidePoints(line: Line): LatLon[] {
  const a = line.coords[0];
  const b = line.coords[line.coords.length - 1];
  const chord = distanceM(a, b);
  if (chord < 3000) return []; // مشوار قصير: الالتفاف أطول من الفايدة
  const rad = (bearingDeg(a, b) * Math.PI) / 180;
  const mid = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
  return [0.15, -0.15, 0.25, -0.25].map((part) => {
    const off = Math.sign(part) * Math.min(6000, chord * Math.abs(part));
    return {
      lat: mid.lat - (off * Math.sin(rad)) / 111_320,
      lon: mid.lon + (off * Math.cos(rad)) / (111_320 * Math.cos((mid.lat * Math.PI) / 180)),
    };
  });
}

/** يمر من النقطة ماشي، مو يدخل حارة ويطلع منها: المسافة المباشرة حولها قريبة من مسافة السواقة. لفّة يمين عادية ≈ ٠٫٧ */
export function passesThrough(line: Line, alongM: number, aroundM = 600): boolean {
  const from = Math.max(0, alongM - aroundM);
  const to = Math.min(line.length, alongM + aroundM);
  return to > from && distanceM(pointAt(line, from), pointAt(line, to)) >= (to - from) * 0.5;
}

/**
 * نقطة مرور تثبّت الطريق المختار في خرائط Google. `null` لو ما يحتاج: ما فيه طريق ثاني، أو محل من محلاته في القطعة اللي تخصه.
 * تكون في مكان مستقيم، عشان ما تطيح على شارع جانبي.
 */
export function shapePoint(line: Line, others: Line[], stops: LatLon[]): (LatLon & { alongM: number; heading: number }) | null {
  const own = others.length ? ownPart(line, others) : null;
  if (!own || own[1] - own[0] < 500) return null;
  if (stops.some((s) => { const { alongM, offM } = nearOnLine(line, s); return offM < 400 && alongM >= own[0] && alongM <= own[1]; })) return null;
  const mid = (own[0] + own[1]) / 2;
  let best = mid;
  let bend = Infinity;
  for (let d = -0.35; d <= 0.35; d += 0.05) {
    const m = mid + d * (own[1] - own[0]);
    const b = Math.max(...[-300, -150, 150, 300].map((x) => angleDiff(pointAt(line, m + x).bearing, pointAt(line, m).bearing))) + Math.abs(d) * 10;
    if (b < bend) { bend = b; best = m; }
  }
  const p = pointAt(line, best);
  return { lat: p.lat, lon: p.lon, alongM: best, heading: Math.round(p.bearing) % 360 };
}

// ——— اسم الطريق ———

const cleanRoad = (name: string) => name.replace(/\s*(ال)?فرعي$/, '').trim();
/** نفس الشارع مكتوب بطريقتين في الخريطة: «طريق الإمام سعود بن عبد العزيز» و«الإمام سعود بن عبدالعزيز» */
const roadKey = (name: string) => name.replace(/^(طريق|شارع)\s+/, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, '');

/** أهم شارعين في الطريق بترتيبها. اللي ما يمر فيه طريق ثاني له الأولوية، عشان الاسم يفرّق بينهم */
export function mainRoads(line: Line, spans: RoadSpan[], others: Line[] = []): string[] {
  const sum = new Map<string, { name: string; top: number; score: number; m: number; at: number }>();
  let at = 0;
  for (const s of spans) {
    const name = cleanRoad(s.name);
    const from = at;
    at += s.meters;
    if (!name) continue;
    let own = 0;
    const n = Math.min(10, Math.max(1, Math.round(s.meters / 400)));
    for (let i = 0; i < n && others.length; i++) {
      const p = pointAt(line, from + ((i + 0.5) * s.meters) / n);
      if (!others.some((o) => isOn(o, p, p.bearing))) own += s.meters / n;
    }
    const have = sum.get(roadKey(name)) ?? { name, top: 0, score: 0, m: 0, at: from };
    sum.set(roadKey(name), { name: s.meters > have.top ? name : have.name, top: Math.max(s.meters, have.top), score: have.score + s.meters + own * 2, m: have.m + s.meters, at: have.at });
  }
  return [...sum]
    .filter(([, x]) => x.m >= Math.min(1500, line.length * 0.12))
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 2)
    .sort((a, b) => a[1].at - b[1].at)
    .map(([, x]) => x.name);
}

// ——— محلات الطريق ———

/** ٢ كم قبل المحل وبعده (`windowOf`) على نفس الشارع في الطريقين: حكم السواقة واحد، فما نسأل عنه مرتين */
export function sameAround(a: Line, onA: OnLine, b: Line, onB: OnLine, windowM = 2000): boolean {
  if (Math.abs(onA.offM - onB.offM) > 5) return false;
  for (let d = -windowM; d <= windowM; d += 250) {
    const x = onA.alongM + d;
    const y = onB.alongM + d;
    const inA = x >= 0 && x <= a.length;
    if (inA !== (y >= 0 && y <= b.length)) return false;
    if (inA && distanceM(pointAt(a, x), pointAt(b, y)) > 30) return false;
  }
  return true;
}

/** وقوف زيادة = وقت، غير وقت السواقة: محل واحد لغرضين أحسن من محلين */
const STOP_COST_SEC = 120;

/** أحسن محل لكل غرض على الطريق: الأقل وقت، والمحل اللي يكفي لأكثر من غرض قبل غيره. `banned` محلات ما ركبت مع بعض */
export function autoPick(list: { need: Need; options: Ahead[] }[], banned: ReadonlySet<string> = new Set()): Picks {
  const picks: Picks = {};
  const open = new Set(list.filter((x) => x.need.target.kind !== 'place' || x.options.some((o) => !o.drive.turnsBack)));
  const used = new Set<string>();
  while (open.size && used.size < MAX_STOPS) {
    let best: { o: Ahead; keys: string[]; cost: number } | null = null;
    for (const x of open) {
      for (const o of x.options) {
        if (o.drive.turnsBack || banned.has(o.place.id)) continue;
        const keys = [...open].filter((y) => y === x || y.options.some((z) => z.place.id === o.place.id && placeMatches(y.need.reminders[0], z.place))).map((y) => y.need.key);
        const cost = (o.drive.extraSec + STOP_COST_SEC) / keys.length + (o.corner ? 15 : 0);
        if (!best || cost < best.cost) best = { o, keys, cost };
      }
    }
    if (!best) break;
    used.add(best.o.place.id);
    for (const k of best.keys) picks[k] = best.o.place;
    for (const x of [...open]) if (best.keys.includes(x.need.key)) open.delete(x);
  }
  return picks;
}
