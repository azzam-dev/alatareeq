import { formatDetour, formatDistance, placeTitle, reasonText } from '../../../src/core/compose';
import { distanceM } from '../../../src/core/geo';
import { CATEGORY_BY_ID } from '../../../src/core/lexicon';
import type { TilePlace } from '../../../src/core/placeTiles';
import { DEFAULT_SETTINGS, type CategoryId, type Settings, type SuppressReason } from '../../../src/core/types';
import { rightlyLabeled } from '../../../src/core/mislabeled';
import { savedName } from '../../../src/core/readableName';
import type { CandView, EngineStatus } from './engine';
import type { TripLog } from './tripLog';
import { fetchWithin } from './net';

/**
 * مؤقت للاختبار: يحسب «تفاصيل المشوار» من سجله، ومن السيرفر يعرف المحلات اللي في المربعات ووش كان مسجّل قبل المشوار
 * (`google_tiles.fetched_at`). ينشال مع `tripLog.ts`.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export interface TileRow {
  tile: string;
  category: CategoryId;
  fetched_at: string;
  places: TilePlace[];
}

async function api<T>(path: string): Promise<T | null> {
  if (!URL || !KEY) return null;
  try {
    const r = await fetchWithin(`${URL}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function fetchTileRows(keys: string[]): Promise<TileRow[]> {
  const tiles = [...new Set(keys.map((k) => k.split('|')[0]))];
  if (!tiles.length) return [];
  const list = encodeURIComponent(tiles.map((t) => `"${t}"`).join(','));
  const rows = await api<TileRow[]>(`google_tiles?select=tile,category,fetched_at,places&tile=in.(${list})`);
  return Array.isArray(rows) ? rows.filter((r) => Array.isArray(r?.places)) : [];
}

const EMOJI: Partial<Record<CategoryId, string>> = {
  pharmacy: '💊', grocery: '🛒', bookstore: '📚', fuel: '⛽', laundry: '👔', charging: '🔌', toys: '🧸', electronics: '💻', mobile: '📱',
  clothes: '👕', shoes: '👟', perfume: '🌸', jewelry: '💍', florist: '💐', gifts: '🎁', houseware: '🍽️', furniture: '🛋️', hardware: '🔧',
  sports: '⚽', pets: '🐾', bakery: '🥖', sweets: '🍬', cafe: '☕', restaurant: '🍴', atm: '🏧', bank: '🏦', clinic: '🩺', hospital: '🏥',
  optician: '👓', barber: '💈', beauty: '💅', carWash: '🚿', carParts: '⚙️', carRepair: '🛠️', post: '📮', tailor: '🧵', butcher: '🥩',
  mall: '🏬', gym: '🏋️', produce: '🥦', spices: '🌿', fish: '🐟', carpets: '🧶', curtains: '🪟', lighting: '💡', paint: '🎨', building: '🧱', garden: '🪴',
  kitchens: '🚰', cosmetics: '💄', bags: '👜', print: '🖨️', medicalSupplies: '🩹', tires: '🛞', carRental: '🚗', vet: '🐕',
};

const ANSWER: Record<string, string> = {
  go: 'رحت له («اذهب»)', done: 'تم', later: 'مو بهالمشوار', notHere: 'مو هذا المحل', ignored: 'ما رديت', open: 'فتحت الإشعار',
};

/** لون المحل على الخريطة: نبّهناك، ما نبّهناك، يناسب تذاكيرك وما دخل النطاق، ما يخصك */
export type PlaceMark = 'alerted' | 'skipped' | 'matched' | 'other' | 'pending';

export interface MapData {
  /** [عرض، طول، اتجاه، وقت] */
  path: [number, number, number | null, number][];
  tiles: { id: string; src: 'phone' | 'db' | 'new' | 'none' }[];
  places: { id: string; lat: number; lon: number; emoji: string; mark: PlaceMark; isNew: boolean | null; name: string; info: string }[];
  bells: { lat: number; lon: number; title: string }[];
  ringM: number;
  aheadDeg: number;
  live: boolean;
  /** الخريطة الحية: موقعك الحين، والخريطة تلحقه */
  now?: { lat: number; lon: number; heading: number | null };
}

export interface TripView {
  durationMs: number;
  distanceM: number;
  /** المربعات اللي انجابت جديدة من Google بهالمشوار (كل مربع طلب أو أكثر) */
  fresh: number;
  placesTotal: number;
  placesNew: number;
  placesMatched: number;
  alerts: { t: number; placeId: string; title: string; items: string; answer: string }[];
  skipped: { placeId: string; name: string; why: string }[];
  /** الموقع انقطع أكثر من ٢٠ ث */
  gaps: { t: number; ms: number }[];
  cut: boolean;
  map: MapData;
}

/** «نبّهناك» يغلب «ما نبّهناك» (لأن السبب ممكن يكون قبل ما يقرب)، وكلها تغلب «نقيّمه» */
const RANK: Record<string, number> = { alerted: 4, rejected: 3, blocked: 3, pending: 2, passed: 1 };

export function summarize(log: TripLog, rows: TileRow[], live: boolean): TripView {
  const start = log.startedAt;
  const end = log.endedAt ?? log.points.at(-1)?.[0] ?? start;
  const settings = { ...DEFAULT_SETTINGS, ...log.settings };
  const isNewRow = (r: TileRow) => new Date(r.fetched_at).getTime() >= start - 60_000;

  // المربعات: من الجوال، أو من السيرفر (قبل المشوار = قاعدة البيانات، أثناءه = جديد من Google)
  const keys = Object.keys(log.tiles);
  const cats = new Set(keys.map((k) => k.split('|')[1]));
  const byKey = new Map(rows.map((r) => [`${r.tile}|${r.category}`, r]));
  const srcOf = (k: string) => {
    const r = byKey.get(k);
    return log.tiles[k] === 'phone' ? 'phone' : !r ? 'none' : isNewRow(r) ? 'new' : 'db';
  };
  const tileIds = [...new Set(keys.map((k) => k.split('|')[0]))];
  const tiles = tileIds.map((id) => {
    const s = keys.filter((k) => k.startsWith(`${id}|`)).map(srcOf);
    const src = s.includes('new') ? 'new' : s.includes('db') ? 'db' : s.includes('phone') ? 'phone' : 'none';
    return { id, src } as MapData['tiles'][number];
  });

  // حالة كل محل من سجل القرارات
  const state = new Map<string, { st: string; reason: string | null; angle: number; detour: number | null }>();
  for (const [, id, st, reason, , angle, detour] of log.cands) {
    const cur = state.get(id);
    if (!cur || (RANK[st] ?? 0) >= (RANK[cur.st] ?? 0)) state.set(id, { st, reason: reason ?? cur?.reason ?? null, angle, detour });
  }
  const alerted = new Set(log.alerts.map((a) => a.placeId));
  const whyOf = (id: string) => {
    const s = state.get(id);
    if (!s?.reason) return 'ما وصلنا له';
    return reasonText(s.reason as SuppressReason, { detourSeconds: s.detour ?? undefined, angle: s.angle, settings });
  };
  const markOf = (id: string, matched: boolean): PlaceMark => {
    if (alerted.has(id)) return 'alerted';
    const st = state.get(id)?.st;
    if (st === 'rejected' || st === 'blocked') return 'skipped';
    return matched ? 'matched' : 'other';
  };

  // المحلات: كل اللي في المربعات لأنواع المشوار، والمطابقة لتذاكيرك من السجل
  const places = new Map<string, { id: string; name: string; lat: number; lon: number; categories: CategoryId[]; isNew: boolean | null }>();
  for (const r of rows) {
    if (!cats.has(r.category)) continue;
    for (const p of rightlyLabeled(r.places ?? [])) {
      const have = places.get(p.id);
      if (have) {
        if (!have.categories.includes(p.category)) have.categories.push(p.category);
        continue;
      }
      places.set(p.id, { id: p.id, name: p.name, lat: p.lat, lon: p.lon, categories: [p.category], isNew: isNewRow(r) });
    }
  }
  for (const [id, p] of Object.entries(log.places)) {
    if (!places.has(id)) places.set(id, { id, name: p.name, lat: p.lat, lon: p.lon, categories: p.categories, isNew: null });
  }
  const nameOf = (p: { name: string; categories: CategoryId[] }) => savedName(p.name, CATEGORY_BY_ID[p.categories[0]]?.label);

  const mapPlaces = [...places.values()].map((p) => {
    const matched = p.id in log.places;
    const mark = markOf(p.id, matched);
    const kinds = p.categories.map((c) => CATEGORY_BY_ID[c]?.label ?? c).join('، ');
    const status = mark === 'alerted' ? 'نبّهناك' : mark === 'skipped' ? `ما نبّهناك: ${whyOf(p.id)}` : matched ? 'يناسب تذاكيرك وما دخل النطاق' : '';
    const when = p.isNew === null ? '' : p.isNew ? 'جديد بهالمشوار' : 'مسجّل قبل المشوار';
    return {
      id: p.id, lat: p.lat, lon: p.lon, emoji: EMOJI[p.categories[0]] ?? '📍', mark, isNew: p.isNew, name: nameOf(p),
      info: [kinds, status, when].filter(Boolean).join('\n'),
    };
  });

  const path = log.points.map((p): MapData['path'][number] => [p[1], p[2], p[4], p[0]]);
  let dist = 0;
  const gaps: TripView['gaps'] = [];
  for (let i = 1; i < log.points.length; i++) {
    const a = log.points[i - 1];
    const b = log.points[i];
    dist += distanceM({ lat: a[1], lon: a[2] }, { lat: b[1], lon: b[2] });
    if (b[0] - a[0] > 20_000) gaps.push({ t: a[0], ms: b[0] - a[0] });
  }
  const pointAt = (t: number) => log.points.reduce((best, p) => (Math.abs(p[0] - t) < Math.abs(best[0] - t) ? p : best), log.points[0]);

  const matchedIds = Object.keys(log.places);
  return {
    durationMs: end - start,
    distanceM: dist,
    fresh: tiles.filter((t) => t.src === 'new').length,
    placesTotal: places.size,
    placesNew: [...places.values()].filter((p) => p.isNew).length,
    placesMatched: matchedIds.length,
    alerts: log.alerts.map((a) => {
      const r = log.responses.find((x) => x.alertId === a.id);
      return { t: a.t, placeId: a.placeId, title: savedName(a.title), items: a.items, answer: r ? ANSWER[r.action] ?? r.action : 'ما رديت' };
    }),
    // «سبق ونبهناك عنه» معروف من التنبيهات فوق، فما نكرره لكل فرع
    skipped: matchedIds.filter((id) => markOf(id, true) === 'skipped' && state.get(id)?.reason !== 'notified')
      .map((id) => ({ placeId: id, name: nameOf(places.get(id)!), why: whyOf(id) })),
    gaps,
    cut: log.events.some((e) => e.kind === 'cut'),
    map: {
      path, tiles, places: mapPlaces, ringM: settings.outerRingM, aheadDeg: settings.aheadAngleDeg, live,
      bells: log.points.length ? log.alerts.map((a) => { const p = pointAt(a.t); return { lat: p[1], lon: p[2], title: savedName(a.title) }; }) : [],
    },
  };
}

// ——— الخريطة الحية: نفس حساب المحرك وأنت تسوق ———

export function emojiOf(categories: CategoryId[]): string {
  return EMOJI[categories[0]] ?? '📍';
}

function kindsOf(categories: CategoryId[]): string {
  return categories.map((c) => CATEGORY_BY_ID[c]?.label ?? c).join('، ');
}

/** وش يقول المحرك عن المحل الحين (للقائمة تحت الخريطة ولتفاصيل المحل) */
export function candText(c: CandView, alerted: boolean): string {
  if (alerted || c.status === 'alerted') return 'نبّهك';
  if (c.status === 'passed') return 'تجاوزته';
  if (c.status === 'rejected' || c.status === 'blocked') return `ما ينبهك: ${c.reasonText ?? 'ما يناسب'}`;
  return c.detourSeconds === undefined ? 'يحسبه' : `يحسبه · التحويلة ${formatDetour(c.detourSeconds).replace('+', '')}${c.approximate ? ' تقريبًا' : ''}`;
}

/**
 * يركّب حالة المحرك الحين على خريطة المشوار (أو خريطة فاضية لو ما فيه سجل): لون كل محل حسب حالته الحين، مو أسوأ حالة
 * مرت عليه. المحرك نفسه ما يتغير؛ هذي قراءة بس.
 */
export function liveMap(base: MapData | null, st: EngineStatus, settings: Settings, alertedIds: Set<string>): MapData {
  const me = st.position;
  const places = new Map<string, MapData['places'][number]>();
  // من السجل: اللي يخصك وبعيد يرجع رمادي (لونه القديم مو حالته الحين)
  for (const p of base?.places ?? []) {
    const mark: PlaceMark = alertedIds.has(p.id) ? 'alerted' : p.mark === 'other' ? 'other' : 'matched';
    places.set(p.id, { ...p, mark, info: p.info.split('\n')[0] + (mark === 'alerted' ? '\nنبّهك' : '') });
  }
  for (const p of st.nearbyPlaces) {
    const d = me ? distanceM(me, p) : 0;
    const mark: PlaceMark = alertedIds.has(p.id) ? 'alerted' : 'matched';
    places.set(p.id, {
      id: p.id, lat: p.lat, lon: p.lon, emoji: emojiOf(p.categories), mark, isNew: places.get(p.id)?.isNew ?? null,
      name: placeTitle(p),
      info: [
        kindsOf(p.categories),
        mark === 'alerted' ? 'نبّهك' : `يناسب تذاكيرك · ${formatDistance(d)}`,
        mark === 'alerted' ? '' : `يبدأ يحسبه لما يصير قدامك وأقرب من ${formatDistance(settings.outerRingM)}`,
      ].filter(Boolean).join('\n'),
    });
  }
  for (const c of st.candidates) {
    const alerted = alertedIds.has(c.id) || c.status === 'alerted';
    const mark: PlaceMark = alerted ? 'alerted' : c.status === 'pending' ? 'pending'
      : c.status === 'rejected' || c.status === 'blocked' ? 'skipped' : 'matched';
    places.set(c.id, {
      id: c.id, lat: c.lat, lon: c.lon, emoji: emojiOf(c.categories), mark, isNew: places.get(c.id)?.isNew ?? null, name: c.name,
      info: [kindsOf(c.categories), `${formatDistance(c.distance)} · ${candText(c, alerted)}`, c.titles.length ? `عندك: ${c.titles.join('، ')}` : '']
        .filter(Boolean).join('\n'),
    });
  }
  return {
    path: base?.path ?? [],
    tiles: base?.tiles ?? [],
    bells: base?.bells ?? [],
    places: [...places.values()],
    ringM: settings.outerRingM,
    aheadDeg: settings.aheadAngleDeg,
    live: true,
    now: me ?? undefined,
  };
}
