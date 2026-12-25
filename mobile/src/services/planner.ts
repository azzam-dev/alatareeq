import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { rankCategories } from '../../../src/core/categoryUsage';
import { distanceM, type LatLon } from '../../../src/core/geo';
import {
  aheadOnly, askable, brandPoints, checkPoints, ENOUGH_OPTIONS, googleMapsUrl, guessDrive, judgeDrive, leftOut, makeLine, maxOffM, needsOf,
  optionsFor, pickPlace, PLAN_REQUESTS, stopsOf, tilesAlong, tilesToAsk, toCheck, toOption, viaTurnsBack, type Ahead, type Drive, type Leg,
  type Line, type Need, type Option, type Picks, type RouteTile, type Stop,
} from '../../../src/core/tripPlan';
import type { CategoryId, Place } from '../../../src/core/types';
import { routeLegs, searchPlaces } from '../../../src/services/osm';
import { store } from '../state/store';
import { brandPlaces, searchByName, type BrandTarget } from './brandPlaces';
import { isClosed } from './closedPlaces';
import { engine } from './engine';
import { googlePaused } from './googleQuota';
import { tilePlaces } from './places';

/**
 * «رايح لوجهة»: الوجهة ← المسار (OSRM) ← محلات كل نوع قدامك على نفس الطريق (بدون ديورة، `judge`) ← المسار مع المختار ← رابط خرائط Google.
 * الحساب في `src/core/tripPlan.ts`. الأماكن المحفوظة أول (الجوال، ثم جدول السيرفر)، وGoogle للناقص بس وبحد `PLAN_REQUESTS`.
 */

export interface PlanPoint extends LatLon {
  name: string;
  /** رقم المكان (`gp:`) لو من Google */
  id?: string;
  sub?: string;
}

export interface NeedOptions {
  need: Need;
  /** اللي قدامك على نفس الطريق بس. محل محدد باسمه يطلع حتى لو يرجّعك (`drive.turnsBack`) */
  options: Ahead[];
  /** لقيناها حول الطريق وما عرضناها، لأنها ترجّعك أو تأخرك أكثر من حدك */
  out: Ahead[];
}

export interface Route {
  coords: LatLon[];
  distance: number;
  duration: number;
  /** خدمة المسار ما ردت: خطوط مستقيمة بين المحلات، بدون وقت */
  rough?: boolean;
  /** فيه لفّة بين المحلات ما كانت في الطريق أصلًا */
  turnsBack?: boolean;
}

export interface PlanState {
  /** `null` = من موقعي */
  from: PlanPoint | null;
  dest: PlanPoint | null;
  picks: Picks;
  /** بداية المسار الفعلية (موقع الجوال وقت الحساب، أو `from`) */
  origin: LatLon | null;
  /** المسار بدون محلات */
  base: Route | null;
  /** المسار مع المحلات المختارة */
  via: Route | null;
  needs: NeedOptions[];
  stops: Stop[];
  busy: 'route' | 'places' | null;
  error: string | null;
  /** ما عرفنا موقعه: يختار البداية بنفسه */
  needFrom: boolean;
  /** باقي مربعات أو مناطق على الطريق ما انسأل عنها Google */
  canAskMore: boolean;
  /** Google رفض (خلص حد اليوم) */
  quotaOut: boolean;
}

const EMPTY: PlanState = {
  from: null, dest: null, picks: {}, origin: null, base: null, via: null, needs: [], stops: [], busy: null, error: null, needFrom: false,
  canAskMore: false, quotaOut: false,
};
const KEY = 'alatareeq:plan:v1';
/** الخطة لمشوار اليوم: بعدها نبدأ من جديد */
const KEEP_MS = 12 * 3_600_000;
const POSITION_MS = 12_000;

let state: PlanState = EMPTY;
const listeners = new Set<() => void>();
/** يزيد مع كل وجهة أو بداية جديدة، ورد المسار القديم يتجاهل */
let run = 0;
let viaRun = 0;
let line: Line | null = null;
let baseLegs: Leg[] = [];
/** حكم السواقة لكل محل على الطريق الحالي */
let drives = new Map<string, Drive>();

function set(patch: Partial<PlanState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function save() {
  const { from, dest, picks } = state;
  if (!dest) AsyncStorage.removeItem(KEY).catch(() => undefined);
  else AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), from, dest, picks })).catch(() => undefined);
}

const loaded = (async () => {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as { at: number; from: PlanPoint | null; dest: PlanPoint; picks: Picks } | null;
    if (s?.dest && Date.now() - s.at < KEEP_MS) set({ from: s.from ?? null, dest: s.dest, picks: s.picks ?? {} });
  } catch { /* تخزين تالف: نبدأ فاضي */ }
})();

/** موقع الجوال: من المراقبة لو شغالة، وإلا نطلبه مرة */
async function currentPosition(): Promise<LatLon | null> {
  if (engine.getSnapshot().source === 'gps' && engine.position) return engine.position;
  if (Platform.OS === 'web') {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) return null;
    return new Promise((resolve) => {
      // المتصفح أحيانًا ما يرد أبد لو ما جاوب المستخدم على سؤال الصلاحية
      const timer = setTimeout(() => resolve(null), POSITION_MS + 3000);
      const done = (p: LatLon | null) => { clearTimeout(timer); resolve(p); };
      geo.getCurrentPosition(
        (p) => done({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => done(null),
        { enableHighAccuracy: true, timeout: POSITION_MS, maximumAge: 60_000 },
      );
    });
  }
  try {
    if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted') return null;
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: p.coords.latitude, lon: p.coords.longitude };
  } catch {
    return null;
  }
}

const maxDetourSec = () => store.get().settings.maxDetourMin * 60;

function categoriesOf(needs: Need[]): CategoryId[] {
  const out = new Set<CategoryId>();
  for (const n of needs) if (n.target.kind === 'category') askable(n.target.categories).forEach((c) => out.add(c));
  return rankCategories([...out], store.get().reminders);
}

const brandsOf = (needs: Need[]): BrandTarget[] => needs.flatMap((n) => (n.target.kind === 'brand' ? [n.target] : []));

/** يحسب الاختيارات من المحفوظ الحين، ويرجّع الناقص من المربعات */
function compute(tiles: RouteTile[]): { needs: Need[]; short: Need[] } {
  const needs = needsOf(store.get().reminders, Date.now());
  if (!line) return { needs, short: [] };
  const byId = new Map<string, Place>(tilePlaces.known(tiles.map((t) => t.id), categoriesOf(needs)).places.map((p) => [p.id, p]));
  for (const p of brandPlaces.all()) {
    const have = byId.get(p.id);
    byId.set(p.id, have ? { ...have, brands: [...new Set([...have.brands, ...p.brands])] } : p);
  }
  const places = [...byId.values()].filter((p) => !isClosed(p));
  around = needs.map((need) => ({ need, options: need.searchable ? optionsFor(need, places, line!, maxDetourSec()) : [] }));
  return { needs, short: show() };
}

/** محلات حول الطريق لكل نوع، قبل حكم السواقة */
let around: { need: Need; options: Option[] }[] = [];

/** يعرض اللي قدامك بس، ويرجّع الأنواع اللي ما كفّى لها */
function show(): Need[] {
  if (!line) return [];
  const list = around.map(({ need, options }): NeedOptions => (need.target.kind === 'place'
    ? { need, options: options.flatMap((o) => { const drive = drives.get(o.place.id); return drive ? [{ ...o, drive }] : []; }), out: [] }
    : { need, options: aheadOnly(options, drives, maxDetourSec()), out: leftOut(options, drives, maxDetourSec()) }));
  // محل اخترته قبل (خطة محفوظة، أو بداية ثانية) وصار يرجّعك: ينشال من المشوار
  const picks = { ...state.picks };
  for (const { need, options } of list) {
    const p = picks[need.key];
    if (p && drives.has(p.id) && !options.some((o) => o.place.id === p.id)) delete picks[need.key];
  }
  set({ needs: list, picks, stops: stopsOf(picks, list.map((n) => n.need), line) });
  return list.filter((o) => o.need.searchable && o.need.target.kind !== 'place' && o.options.length < ENOUGH_OPTIONS).map((o) => o.need);
}

/** كم محل في السؤال الواحد لخدمة المسار (٣ نقاط لكل محل) */
const CHECK_CHUNK = 16;
/** كم مرة نرجع نفحص محلات زيادة لنوع ما طلع له اختيارات تكفي */
const CHECK_ROUNDS = 3;

/** يتأكد من سواقة المحلات اللي ما انحكم عليها، ويعرض اللي قدامك بعد كل دفعة. يرجّع الأنواع الناقصة */
async function judge(): Promise<Need[]> {
  const id = run;
  let short = await judgeRound(around);
  for (let i = 1; i < CHECK_ROUNDS && id === run; i++) {
    const again = around.filter(({ need, options }) => short.includes(need) && toCheck(options, drives).length > 0);
    if (!again.length) break;
    short = await judgeRound(again);
  }
  return id === run ? short : [];
}

async function judgeRound(list: typeof around): Promise<Need[]> {
  const id = run;
  const l = line;
  if (!l) return [];
  const todo = new Map<string, Option>();
  for (const { need, options } of list) {
    // المختار نحكم عليه حتى لو صار وراك (خطة محفوظة وتحركت من مكانك)
    const pick = state.picks[need.key];
    for (const o of [...toCheck(options, drives), ...(pick ? [toOption(pick, l)] : [])]) if (!drives.has(o.place.id)) todo.set(o.place.id, o);
  }
  // بترتيب الطريق: السؤال الواحد يمشي قدام وما يرجع
  const ordered = [...todo.values()].sort((a, b) => a.alongM - b.alongM);
  for (let i = 0; i < ordered.length; i += CHECK_CHUNK) {
    const part = ordered.slice(i, i + CHECK_CHUNK);
    let legs: Leg[] | null = null;
    try {
      legs = await routeLegs(part.flatMap((o) => checkPoints(l, o)));
    } catch { /* الخدمة ما ردت: نحكم من جهة المحل وقربه */ }
    if (id !== run) return [];
    part.forEach((o, k) => drives.set(o.place.id, legs ? judgeDrive(l, o, [legs[k * 3], legs[k * 3 + 1]]) : guessDrive(o)));
    show();
  }
  return show();
}

const tilesOfLine = (l: Line) => tilesAlong(l, maxOffM(maxDetourSec()));

/**
 * محلات الطريق. `google`: `none` المحفوظ بس (فتحنا خطة قديمة)، و`short` نسأل عن الأنواع اللي ما كفّى لها المحفوظ، و`all` المستخدم طلب الزيادة
 */
async function search(google: 'none' | 'short' | 'all') {
  const id = run;
  if (!line) return;
  const tiles = tilesOfLine(line);
  const ids = tiles.map((t) => t.id);
  set({ busy: 'places' });
  let { needs } = compute(tiles);
  const cats = categoriesOf(needs);
  if (cats.length) await tilePlaces.loadSaved(ids, cats);
  if (id !== run || !line) return;
  ({ needs } = compute(tiles));
  const short = await judge();
  if (id !== run || !line) return;

  const points = brandPoints(line);
  // البراند ناقص لو فيه منطقة على الطريق ما سألنا عنها، حتى لو طلع له كم فرع: ممكن اللي على طريقك هو اللي ناقص
  const partial = (n: Need) => n.target.kind === 'brand' && brandPlaces.missingAlong(points, [n.target]).length > 0;
  const wanted = google === 'all' ? needs.filter((n) => n.searchable) : google === 'short' ? needs.filter((n) => short.includes(n) || partial(n)) : [];
  if (wanted.length && !googlePaused()) {
    const wantCats = categoriesOf(wanted);
    const brands = brandsOf(wanted);
    // لو معها فئات: النصف للبراندات (المنطقة ثم أرباعها اللي على الطريق لو وصلت حد الـ٢٠)، والباقي لمربعات الطريق
    const forBrands = wantCats.length ? PLAN_REQUESTS / 2 : PLAN_REQUESTS;
    const used = await brandPlaces.askAlong(points, brands, forBrands);
    if (id !== run) return;
    const { missing } = tilePlaces.known(ids, wantCats);
    const ask = tilesToAsk(tiles.filter((t) => missing.has(t.id)), wantCats.length, PLAN_REQUESTS - used);
    if (ask.length) await tilePlaces.askFor(ask, wantCats);
    if (id !== run) return;
    ({ needs } = compute(tiles));
    await judge();
    if (id !== run) return;
  }
  const left = tilePlaces.known(ids, categoriesOf(needs)).missing;
  set({
    busy: null,
    quotaOut: googlePaused(),
    canAskMore: tiles.some((t) => t.insideM > 0 && left.has(t.id)) || brandPlaces.missingAlong(points, brandsOf(needs)).length > 0,
  });
}

async function start(google: 'none' | 'short') {
  await loaded;
  const id = ++run;
  const { dest, from } = state;
  line = null;
  around = [];
  drives = new Map();
  set({ base: null, via: null, needs: [], stops: [], error: null, needFrom: false, canAskMore: false, quotaOut: false, busy: dest ? 'route' : null });
  if (!dest) return;
  const origin = from ?? (await currentPosition());
  if (id !== run) return;
  if (!origin) {
    set({ busy: null, needFrom: true, error: 'ما قدرنا نعرف موقعك. اختر نقطة البداية، أو فعّل الموقع وحاول مرة ثانية.' });
    return;
  }
  if (distanceM(origin, dest) < 100) {
    set({ busy: null, origin, error: 'الوجهة عند نقطة البداية نفسها. اختر وجهة ثانية.' });
    return;
  }
  try {
    const legs = await routeLegs([origin, dest]);
    if (id !== run) return;
    const base = joinLegs(legs);
    baseLegs = legs;
    line = makeLine(legs[0].coords, legs[0].times);
    set({ origin, base });
  } catch {
    if (id === run) set({ busy: null, origin, error: 'ما قدرنا نجيب الطريق. تأكد من النت وحاول مرة ثانية.' });
    return;
  }
  await search(google);
  if (id !== run) return;
  save(); // محل صار يرجّعك انشال من المشوار
  await updateVia();
}

function joinLegs(legs: Leg[]): Route {
  return {
    coords: legs.flatMap((l) => l.coords),
    distance: legs.reduce((s, l) => s + l.distance, 0),
    duration: legs.reduce((s, l) => s + l.duration, 0),
  };
}

/** المسار من جديد بعد أي تغيير في المحلات */
async function updateVia() {
  const id = ++viaRun;
  const plan = run;
  const { origin, dest, stops } = state;
  if (!origin || !dest || !stops.length) { set({ via: null }); return; }
  const points = [origin, ...stops.map((s) => s.place), dest];
  set({ via: null });
  let via: Route;
  try {
    const legs = await routeLegs(points.map((p) => ({ lat: p.lat, lon: p.lon })));
    via = { ...joinLegs(legs), turnsBack: !!line && viaTurnsBack(line, baseLegs, legs) };
  } catch {
    // الرابط لخرائط Google يشتغل بدونه، فنرسم خط تقريبي بس
    via = { coords: points.map((p) => ({ lat: p.lat, lon: p.lon })), distance: 0, duration: 0, rough: true };
  }
  if (id === viaRun && plan === run) set({ via });
}

function setPicks(picks: Picks) {
  if (!line) return;
  set({ picks, stops: stopsOf(picks, needsOf(store.get().reminders, Date.now()), line), error: null });
  save();
  void updateVia();
}

/** بحث عن وجهة: الأحياء والشوارع والمعالم من خرائط OpenStreetMap مجانًا */
export async function findPlace(text: string): Promise<PlanPoint[] | null> {
  try {
    const list = await searchPlaces(text, state.origin ?? engine.position);
    return list.map((r) => ({ name: r.name, sub: r.sub, lat: r.lat, lon: r.lon }));
  } catch {
    return null;
  }
}

/** بحث في Google: المحلات والمطاعم. يصرف طلب واحد من حد اليوم */
export async function findOnGoogle(text: string): Promise<PlanPoint[] | null> {
  const list = await searchByName(text, state.origin ?? engine.position);
  return list && list.slice(0, 8).map((p) => ({ id: p.id, name: p.name, sub: p.branch, lat: p.lat, lon: p.lon }));
}

let needsKey = '';
const keyOfNeeds = () => needsOf(store.get().reminders, Date.now()).map((n) => `${n.key}:${n.reminders.length}`).join('|');

export const planner = {
  getSnapshot: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },

  setDest(dest: PlanPoint) {
    set({ dest, picks: {} });
    save();
    needsKey = keyOfNeeds();
    void start('short');
  },
  setFrom(from: PlanPoint | null) {
    set({ from, picks: {} });
    save();
    needsKey = keyOfNeeds();
    void start('short');
  },
  retry() {
    void start('short');
  },
  /** الشاشة انفتحت أو تغيرت التذاكير: نحسب اللي ناقص بس */
  async refresh() {
    await loaded;
    if (!state.dest || state.busy) return;
    const key = keyOfNeeds();
    if (!state.base) {
      // خطة محفوظة من قبل: نرجّعها من المحفوظ بدون طلبات Google
      if (!state.error) { needsKey = key; await start('none'); }
      return;
    }
    if (key === needsKey) return;
    const kinds = (k: string) => new Set(k.split('|').map((x) => x.slice(0, x.lastIndexOf(':'))));
    const before = kinds(needsKey);
    const added = [...kinds(key)].some((k) => k && !before.has(k));
    needsKey = key;
    await search(added ? 'short' : 'none');
    void updateVia();
  },
  /** «دوّر في باقي الطريق» */
  more() {
    if (!state.busy) void search('all');
  },
  /** يختار محل، أو يشيله لو كان مختار */
  toggle(needKey: string, place: Place) {
    if (state.picks[needKey]?.id === place.id) {
      const picks = { ...state.picks };
      delete picks[needKey];
      setPicks(picks);
      return;
    }
    const picks = pickPlace(state.picks, state.needs.map((n) => n.need), needKey, place);
    if (picks) setPicks(picks);
    else set({ error: 'خرائط Google تاخذ 9 محلات بالكثير بالمشوار. شيل واحد أول.' });
  },
  /** رابط المشوار كامل */
  url(): string | null {
    const { dest, stops, from } = state;
    return dest ? googleMapsUrl(dest, stops, from) : null;
  },
  clear() {
    run++;
    line = null;
    needsKey = '';
    set({ ...EMPTY });
    save();
  },
};

export function usePlan(): PlanState {
  return useSyncExternalStore(planner.subscribe, planner.getSnapshot);
}
