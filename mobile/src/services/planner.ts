import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { planDelayMin } from '../../../src/core/alertLearning';
import { rankCategories } from '../../../src/core/categoryUsage';
import { distanceM, type LatLon } from '../../../src/core/geo';
import { hasTraffic, type RoutePoint, type RouteTime } from '../../../src/core/googleRoutes';
import {
  autoPick, distinct, MAX_CHOICES, mainRoads, passesThrough, sameAround, shapePoint, sidePoints,
} from '../../../src/core/routeChoice';
import {
  aheadOnly, askable, brandPoints, checkPoints, googleId, googleMapsUrl, guessDrive, judgeDrive, leftOut, makeLine, MAX_STOPS, maxOffM,
  nearOnLine, needsOf, optionsFor, pickPlace, PLAN_REQUESTS, stopsOf, tilesAlong, tilesToAsk, toCheck, toOption, viaTurnsBack, type Ahead,
  type Drive, type Leg, type Line, type Need, type Option, type Picks, type RouteTile, type Stop, type ViaPoint,
} from '../../../src/core/tripPlan';
import { isLocked } from '../../../src/core/family';
import type { CategoryId, Place } from '../../../src/core/types';
import { hoodName, readableName, savedName } from '../../../src/core/readableName';
import { routeLegs, routeOptions, routeThrough, searchPlaces } from '../../../src/services/osm';
import { store } from '../state/store';
import { brandPlaces, searchByName, type BrandTarget } from './brandPlaces';
import { isClosed } from './closedPlaces';
import { engine } from './engine';
import { googlePaused } from './googleQuota';
import { tilePlaces } from './places';
import { askRouteTimes, type TimesError } from './routeTimes';

/**
 * «رايح لوجهة»: الوجهة ← الطرق لها (OSRM، ٣ بالكثير) ← محلات كل نوع قدامك على كل طريق (بدون ديورة، `judge`) ← أحسن محل لكل غرض
 * (`autoPick`) ← وقت كل طريق من Google مع الزحمة، مرة وحدة ← المستخدم يختار طريق ويعدّل محلاته ← رابط خرائط Google.
 * الحساب في `src/core/tripPlan.ts` و`routeChoice.ts`. الأماكن المحفوظة أول (الجوال، ثم جدول السيرفر)، وGoogle للناقص بس وبحد
 * `PLAN_REQUESTS` للطرق كلها، وطلب Routes واحد لكل طريق معروض وواحد للمباشر.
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

/** طريق من اللي يختار بينها، بمحلاته */
export interface RouteChoice {
  /** أهم شوارعه */
  roads: string[];
  base: Route;
  via: Route | null;
  stops: Stop[];
  /** كم ثانية يزيد كل محل لحاله، بدون زحمة */
  extra: Record<string, number>;
  /** أغراض ما لقينا لها محل قدامك على هالطريق */
  missed: Need[];
  /** لها محلات بس ما اخترت */
  open: Need[];
  /** وقت Google مع محلاته. `stale`: تغيرت المحلات بعده */
  time: RouteTime | null;
  stale: boolean;
  /** في رابطه نقطة مرور زيادة، عشان خرائط Google تمشي عليه */
  pass: boolean;
}

export interface RouteTimes {
  busy: boolean;
  /** للوجهة على طول بدون محلات */
  direct: RouteTime | null;
  /** الزحمة داخلة في الوقت فعلًا */
  traffic: boolean;
  at: number;
  error: TimesError | null;
}

/** آخر مشوار: يطلع اقتراح لما يفتح الشاشة، وما يرجع لحاله (طلب صاحب المشروع ٢٦ ديسمبر ٢٠٢٦) */
export interface LastPlan {
  at: number;
  from: PlanPoint | null;
  dest: PlanPoint;
  picks: Picks;
  active: number;
}

export interface PlanState {
  last: LastPlan | null;
  /** الطرق، الأسرع بدون زحمة أول. الحقول `base` و`via` و`needs` و`stops` و`picks` للطريق المختار (`active`) */
  routes: RouteChoice[];
  active: number;
  times: RouteTimes;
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

const NO_TIMES: RouteTimes = { busy: false, direct: null, traffic: false, at: 0, error: null };
const EMPTY: PlanState = {
  last: null,
  routes: [], active: 0, times: NO_TIMES,
  from: null, dest: null, picks: {}, origin: null, base: null, via: null, needs: [], stops: [], busy: null, error: null, needFrom: false,
  canAskMore: false, quotaOut: false,
};
const KEY = 'alatareeq:plan:v1';
/** آخر مشوار لو ضغطه خلال هالمدة يرجع كامل بمحلاته وبدايته، وبعدها ترجع الوجهة بس */
const KEEP_MS = 12 * 3_600_000;
const POSITION_MS = 12_000;

let state: PlanState = EMPTY;
const listeners = new Set<() => void>();
/** يزيد مع كل وجهة أو بداية جديدة، ورد المسار القديم يتجاهل */
let run = 0;

/** طريق من الطرق المعروضة، وكل اللي نحسبه عليه */
interface Track {
  line: Line;
  legs: Leg[];
  base: Route;
  roads: string[];
  /** حكم السواقة لكل محل على هالطريق */
  drives: Map<string, Drive>;
  /** محلات حول الطريق لكل نوع، قبل حكم السواقة */
  around: { need: Need; options: Option[] }[];
  needs: NeedOptions[];
  picks: Picks;
  /** المستخدم اختار أو عدّل المحلات بنفسه: ما نبدّلها */
  mine: boolean;
  /** محلات تسوي لفّة مع باقي المحلات، فما نقترحها */
  banned: Set<string>;
  stops: Stop[];
  via: Route | null;
  viaLegs: Leg[];
  viaRun: number;
  shape: ReturnType<typeof shapePoint>;
  time: RouteTime | null;
  /** وش كانت النقاط لما جبنا الوقت */
  timedFor: string;
}

let tracks: Track[] = [];
/** المستخدم اختار الطريق بنفسه، أو عدّل محلاته: ما نبدّله لما يوصل وقت Google */
let chosen = false;
/** وقت الطريق المباشر، ومتى */
let direct: { time: RouteTime; at: number } | null = null;

function set(patch: Partial<PlanState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** حالة الشاشة من الطرق */
function sync(patch: Partial<PlanState> = {}) {
  const active = Math.min(patch.active ?? state.active, Math.max(0, tracks.length - 1));
  const t = tracks[active];
  set({
    ...patch,
    active,
    routes: tracks.map((x) => ({
      roads: x.roads, base: x.base, via: x.via, stops: x.stops,
      extra: Object.fromEntries(x.needs.flatMap((n) => n.options.map((o) => [o.place.id, o.drive.extraSec]))),
      missed: x.needs.filter((n) => !x.picks[n.need.key] && !n.options.length).map((n) => n.need),
      open: x.needs.filter((n) => !x.picks[n.need.key] && n.options.length > 0).map((n) => n.need),
      time: x.time, stale: !!x.time && x.timedFor !== JSON.stringify(pointsOf(x)), pass: !!x.shape,
    })),
    ...(t ? { base: t.base, via: t.via, needs: t.needs, picks: t.picks, stops: t.stops } : { base: null, via: null, needs: [], stops: [] }),
  });
}

const lastOf = ({ from, dest, picks, active }: PlanState): LastPlan | null => (dest ? { at: Date.now(), from, dest, picks, active } : null);

function save() {
  const last = lastOf(state);
  // بدون وجهة (غيّر البداية بس): آخر مشوار يبقى محفوظ
  if (last) AsyncStorage.setItem(KEY, JSON.stringify(last)).catch(() => undefined);
}

const loaded = (async () => {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as (Partial<LastPlan> & { dest: PlanPoint }) | null;
    if (s?.dest) set({ last: { at: s.at ?? 0, from: s.from ?? null, dest: s.dest, picks: s.picks ?? {}, active: s.active ?? 0 } });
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

/** موقعه لبحث محل باسمه: اللي نعرفه، وإلا نسأل الجوال ٤ ثواني بالكثير. على «رايح لوجهة» المراقبة موقفة فما عندنا موقع جاهز */
export async function whereAmI(): Promise<LatLon | null> {
  if (engine.position) return engine.position;
  return Promise.race([currentPosition().catch(() => null), new Promise<null>((r) => { setTimeout(() => r(null), 4000); })]);
}

/** اللي تعلمناه من ردوده وهو يسوق يزيد الحد هنا وما ينقصه: ما نخفي محل وهو يختار بنفسه */
const maxDetourSec = () => planDelayMin(store.get().alertLearning) * 60;

function categoriesOf(needs: Need[]): CategoryId[] {
  const out = new Set<CategoryId>();
  for (const n of needs) if (n.target.kind === 'category') askable(n.target.categories).forEach((c) => out.add(c));
  return rankCategories([...out], store.all());
}

const brandsOf = (needs: Need[]): BrandTarget[] => needs.flatMap((n) => (n.target.kind === 'brand' ? [n.target] : []));

/** أغراضه وأغراض العائلة، إلا اللي فيه من يجيبها */
const errands = () => store.all().filter((r) => !isLocked(r));

/** يحسب الاختيارات من المحفوظ الحين لكل الطرق */
function compute(): Need[] {
  const needs = needsOf(errands(), Date.now());
  const cats = categoriesOf(needs);
  for (const t of tracks) {
    const byId = new Map<string, Place>(tilePlaces.known(tilesOfLine(t.line).map((x) => x.id), cats).places.map((p) => [p.id, p]));
    for (const p of brandPlaces.all()) {
      const have = byId.get(p.id);
      byId.set(p.id, have ? { ...have, brands: [...new Set([...have.brands, ...p.brands])] } : p);
    }
    const places = [...byId.values()].filter((p) => !isClosed(p));
    t.around = needs.map((need) => ({ need, options: need.searchable ? optionsFor(need, places, t.line, maxDetourSec()) : [] }));
    arrange(t);
  }
  sync();
  return needs;
}

/** كم محل يكفي على الطريق قبل ما نسأل Google عن زيادة: براند باسمه فرع واحد، والنوع العام اثنين. الباقي بزر «دوّر في باقي الطريق» */
const enoughFor = (n: Need) => (n.target.kind === 'brand' ? 1 : 2);

/** يحط لكل نوع اللي قدامك بس، ويرجّع الأنواع اللي ما كفّى لها */
function arrange(t: Track): Need[] {
  t.needs = t.around.map(({ need, options }): NeedOptions => (need.target.kind === 'place'
    ? { need, options: options.flatMap((o) => { const drive = t.drives.get(o.place.id); return drive ? [{ ...o, drive }] : []; }), out: [] }
    : { need, options: aheadOnly(options, t.drives, maxDetourSec()), out: leftOut(options, t.drives, maxDetourSec()) }));
  // محل اخترته قبل (خطة محفوظة، أو بداية ثانية) وصار يرجّعك: ينشال من المشوار
  const picks = { ...t.picks };
  for (const { need, options } of t.needs) {
    const p = picks[need.key];
    if (p && t.drives.has(p.id) && !options.some((o) => o.place.id === p.id)) delete picks[need.key];
  }
  setTrackPicks(t, picks);
  return t.needs.filter((o) => o.need.searchable && o.need.target.kind !== 'place' && o.options.length < enoughFor(o.need)).map((o) => o.need);
}

function setTrackPicks(t: Track, picks: Picks) {
  t.picks = picks;
  t.stops = stopsOf(picks, t.around.map((n) => n.need), t.line);
  t.shape = t.stops.length < MAX_STOPS ? shapePoint(t.line, tracks.filter((x) => x !== t).map((x) => x.line), t.stops.map((s) => s.place)) : null;
}

/** كم محل في السؤال الواحد لخدمة المسار (٣ نقاط لكل محل) */
const CHECK_CHUNK = 16;
/** كم مرة نرجع نفحص محلات زيادة لنوع ما طلع له اختيارات تكفي: الطريق الأول، والباقي */
const CHECK_ROUNDS = [3, 2];

/** يتأكد من سواقة المحلات اللي ما انحكم عليها، ويعرض اللي قدامك بعد كل دفعة. يرجّع الأنواع الناقصة */
async function judge(t: Track): Promise<Need[]> {
  const id = run;
  let short = await judgeRound(t, t.around);
  for (let i = 1; i < CHECK_ROUNDS[t === tracks[0] ? 0 : 1] && id === run; i++) {
    const again = t.around.filter(({ need, options }) => short.includes(need) && toCheck(options, t.drives).length > 0);
    if (!again.length) break;
    short = await judgeRound(t, again);
  }
  return id === run ? short : [];
}

/** محل على شارع مشترك بين طريقين: حكمه واحد، فما نسأل خدمة المسار مرتين */
function sharedDrive(t: Track, o: Option): Drive | undefined {
  for (const x of tracks) {
    const have = x !== t && x.drives.get(o.place.id);
    if (have && sameAround(x.line, nearOnLine(x.line, o.place), t.line, o)) return have;
  }
  return undefined;
}

async function judgeRound(t: Track, list: Track['around']): Promise<Need[]> {
  const id = run;
  const todo = new Map<string, Option>();
  for (const { need, options } of list) {
    // المختار نحكم عليه حتى لو صار وراك (خطة محفوظة وتحركت من مكانك)
    const pick = t.picks[need.key];
    for (const o of [...toCheck(options, t.drives), ...(pick ? [toOption(pick, t.line)] : [])]) {
      if (t.drives.has(o.place.id)) continue;
      const same = sharedDrive(t, o);
      if (same) t.drives.set(o.place.id, same);
      else todo.set(o.place.id, o);
    }
  }
  // بترتيب الطريق: السؤال الواحد يمشي قدام وما يرجع
  const ordered = [...todo.values()].sort((a, b) => a.alongM - b.alongM);
  for (let i = 0; i < ordered.length; i += CHECK_CHUNK) {
    const part = ordered.slice(i, i + CHECK_CHUNK);
    let legs: Leg[] | null = null;
    try {
      legs = await routeLegs(part.flatMap((o) => checkPoints(t.line, o)));
    } catch { /* الخدمة ما ردت: نحكم من جهة المحل وقربه */ }
    if (id !== run) return [];
    part.forEach((o, k) => t.drives.set(o.place.id, legs ? judgeDrive(t.line, o, [legs[k * 3], legs[k * 3 + 1]]) : guessDrive(o)));
    arrange(t);
    sync();
  }
  const short = arrange(t);
  sync();
  return short;
}

const tilesOfLine = (l: Line) => tilesAlong(l, maxOffM(maxDetourSec()));

/** مربعات كم طريق بدون تكرار */
function tilesOf(list: Track[]): RouteTile[] {
  const out = new Map<string, RouteTile>();
  for (const t of list) for (const x of tilesOfLine(t.line)) {
    const have = out.get(x.id);
    if (!have) out.set(x.id, { ...x });
    else have.insideM = Math.max(have.insideM, x.insideM);
  }
  return [...out.values()];
}

/** نقاط البراند على كل الطرق، بالدور بينها */
function pointsOfBrands(list: Track[]): LatLon[] {
  const each = list.map((t) => brandPoints(t.line));
  const out: LatLon[] = [];
  for (let i = 0; each.some((p) => i < p.length); i++) for (const p of each) if (p[i]) out.push(p[i]);
  return out;
}

/**
 * محلات الطرق. `google`: `none` المحفوظ بس (فتحنا خطة قديمة)، و`short` نسأل عن الأنواع اللي ما كفّى لها المحفوظ، و`all` المستخدم طلب
 * الزيادة. الحد (`PLAN_REQUESTS`) للطرق كلها مع بعض
 */
async function search(google: 'none' | 'short' | 'all') {
  const id = run;
  if (!tracks.length) return;
  const ids = tilesOf(tracks).map((t) => t.id);
  set({ busy: 'places' });
  let needs = compute();
  const cats = categoriesOf(needs);
  if (cats.length) await tilePlaces.loadSaved(ids, cats);
  if (id !== run) return;
  needs = compute();
  const short = new Map<Track, Set<string>>();
  for (const t of tracks) {
    short.set(t, new Set((await judge(t)).map((n) => n.key)));
    if (id !== run) return;
  }

  const lacks = (n: Need) => tracks.some((t) => short.get(t)!.has(n.key));
  const wanted = google === 'all' ? needs.filter((n) => n.searchable) : google === 'short' ? needs.filter(lacks) : [];
  if (wanted.length && !googlePaused()) {
    const wantCats = categoriesOf(wanted);
    const brands = brandsOf(wanted);
    // الطرق اللي ينقصها شي بس
    const forNeeds = (list: Need[]) => (google === 'all' ? tracks : tracks.filter((t) => list.some((n) => short.get(t)!.has(n.key))));
    const brandTracks = forNeeds(wanted.filter((n) => n.target.kind === 'brand'));
    const catTracks = forNeeds(wanted.filter((n) => n.target.kind === 'category'));
    // لقينا فرع ملاصق للطريق وعلى جهتك في كل طريق: يكفي، والباقي بزر «دوّر في باقي الطريق»
    const enough = (b: BrandTarget) => {
      if (google === 'all') return false;
      compute();
      return brandTracks.every((t) => t.around.some(({ need, options }) => need.target.kind === 'brand' && need.target.brandId === b.brandId
        && options.some((o) => o.right && !o.corner && o.offM <= 60)));
    };
    // لو معها فئات: النصف للبراندات (المنطقة ثم أرباعها اللي على الطريق لو وصلت حد الـ٢٠)، والباقي لمربعات الطريق
    const used = await brandPlaces.askAlong(pointsOfBrands(brandTracks), brands, wantCats.length ? PLAN_REQUESTS / 2 : PLAN_REQUESTS, enough);
    if (id !== run) return;
    const { missing } = tilePlaces.known(ids, wantCats);
    const ask = tilesToAsk(tilesOf(catTracks).filter((t) => missing.has(t.id)), wantCats.length, PLAN_REQUESTS - used);
    if (ask.length) await tilePlaces.askFor(ask, wantCats);
    if (id !== run) return;
    needs = compute();
    for (const t of tracks) {
      await judge(t);
      if (id !== run) return;
    }
  }
  const left = tilePlaces.known(ids, categoriesOf(needs)).missing;
  sync({
    quotaOut: googlePaused(),
    canAskMore: tilesOf(tracks).some((t) => t.insideM > 0 && left.has(t.id))
      || brandPlaces.missingAlong(pointsOfBrands(tracks), brandsOf(needs)).length > 0,
  });
}

/** بعد البحث: أحسن محل لكل غرض على كل طريق (إلا اللي عدّله المستخدم)، ومساره كامل */
async function settle() {
  const id = run;
  for (const t of tracks) {
    if (!t.mine) setTrackPicks(t, autoPick(t.needs, t.banned));
    sync();
    // كل محل لحاله سليم، بس ممكن اللفّة بينهم: نشيل المتسبب ونجرّب غيره
    for (let i = 0; i < 3; i++) {
      await updateVia(t);
      if (id !== run) return;
      const bad = !t.mine && t.via?.turnsBack ? culprit(t) : null;
      if (!bad || i === 2) break;
      t.banned.add(bad);
      setTrackPicks(t, autoPick(t.needs, t.banned));
    }
  }
}

/** المحل اللي سبب اللفّة: حول الجزء اللي فيه الديورة، والأكثر تأخير منهم */
function culprit(t: Track): string | null {
  const near = t.viaLegs.flatMap((l, i) => (l.uturn ? [t.stops[i - 1], t.stops[i]] : [])).filter(Boolean);
  const list = near.length ? near : t.stops;
  const cost = (s: Stop) => t.drives.get(s.place.id)?.extraSec ?? 0;
  return [...list].sort((a, b) => cost(b) - cost(a))[0]?.place.id ?? null;
}

function newTrack(legs: Leg[]): Track {
  const whole = legs.length === 1 ? legs[0] : mergeLegs(legs);
  return {
    line: makeLine(whole.coords, whole.times, whole.turns), legs: [whole], base: joinLegs([whole]), roads: [], drives: new Map(), around: [], needs: [], picks: {},
    mine: false, banned: new Set(), stops: [], via: null, viaLegs: [], viaRun: 0, shape: null, time: null, timedFor: '',
  };
}

function mergeLegs(legs: Leg[]): Leg {
  let before = 0;
  const times: number[] = [];
  const turns: number[] = [];
  for (const l of legs) {
    for (const i of l.turns ?? []) turns.push(times.length + i);
    for (const x of l.times) times.push(before + x);
    before += l.duration;
  }
  const j = joinLegs(legs);
  return { ...j, times, turns, uturn: turns.length > 0, roads: legs.flatMap((l) => l.roads ?? []) };
}

/** الطرق المختلفة للوجهة، الأسرع أول */
async function findTracks(origin: LatLon, dest: LatLon): Promise<Track[]> {
  const list = (await routeOptions(origin, dest)).map((l) => ({ ...newTrack([l]), duration: l.duration }));
  let out = distinct(list);
  if (out.length === 1) {
    // الخدمة ما عطت إلا طريق: نجرّب عن يمينه ويساره (مجانًا)
    for (const p of sidePoints(out[0].line)) {
      if (out.length >= MAX_CHOICES) break;
      try {
        const legs = await routeThrough(origin, p, dest);
        const t = { ...newTrack(legs), duration: legs.reduce((s, l) => s + l.duration, 0) };
        // ديورة عند البداية نفسها في كل الطرق (طلعة مول) عادي، والزايدة لا
        if (t.line.uturns.length <= out[0].line.uturns.length && passesThrough(t.line, makeLine(legs[0].coords).length)) out = distinct([...out, t]);
      } catch { /* طريق واحد يكفي */ }
    }
  }
  const lines = out.map((t) => t.line);
  out.forEach((t) => { t.roads = mainRoads(t.line, t.legs[0].roads ?? [], lines.filter((l) => l !== t.line)); });
  return out;
}

async function start(google: 'none' | 'short') {
  await loaded;
  const id = ++run;
  const { dest, from, picks, active } = state;
  tracks = [];
  direct = null;
  set({
    routes: [], times: NO_TIMES, base: null, via: null, needs: [], stops: [], error: null, needFrom: false, canAskMore: false, quotaOut: false,
    busy: dest ? 'route' : null,
  });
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
    const found = await findTracks(origin, dest);
    if (id !== run) return;
    tracks = found;
  } catch {
    if (id === run) set({ busy: null, origin, error: 'ما قدرنا نجيب الطريق. تأكد من النت وحاول مرة ثانية.' });
    return;
  }
  // خطة محفوظة: محلاته اللي اختارها على الطريق اللي اختاره
  chosen = google === 'none';
  const mine = tracks[Math.min(active, tracks.length - 1)];
  if (Object.keys(picks).length) { mine.picks = picks; mine.mine = true; }
  sync({ origin, active });
  await search(google);
  if (id !== run) return;
  // كل محلاته المحفوظة صارت ترجّعه: نقترح من جديد
  if (mine.mine && !Object.keys(mine.picks).length) mine.mine = false;
  await settle();
  if (id !== run) return;
  sync({ busy: null });
  save();
  // خطة قديمة مفتوحة: الوقت بضغطة زر، عشان الفتح لحاله ما يصرف
  if (google !== 'none') await fetchTimes();
}

function joinLegs(legs: Leg[]): Route {
  return {
    coords: legs.flatMap((l) => l.coords),
    distance: legs.reduce((s, l) => s + l.distance, 0),
    duration: legs.reduce((s, l) => s + l.duration, 0),
  };
}

/** المسار من جديد بعد أي تغيير في المحلات */
async function updateVia(t: Track) {
  const id = ++t.viaRun;
  const plan = run;
  const { origin, dest } = state;
  t.via = null;
  t.viaLegs = [];
  sync();
  if (!origin || !dest || !t.stops.length) return;
  const points: ViaPoint[] = [origin, ...t.stops.map((s) => s.place), dest].map((p) => ({ lat: p.lat, lon: p.lon }));
  // نقطة التثبيت تنحسب في المسار كمان، عشان الخط اللي نرسمه هو الطريق اللي اختاره
  if (t.shape) points.splice(1 + passAt(t), 0, { lat: t.shape.lat, lon: t.shape.lon, bearing: t.shape.heading });
  let via: Route;
  let legs: Leg[] = [];
  try {
    legs = await routeLegs(points);
    via = { ...joinLegs(legs), turnsBack: viaTurnsBack(t.line, t.legs, legs) };
  } catch {
    // الرابط لخرائط Google يشتغل بدونه، فنرسم خط تقريبي بس
    via = { coords: points, distance: 0, duration: 0, rough: true };
  }
  if (id !== t.viaRun || plan !== run) return;
  t.via = via;
  t.viaLegs = t.shape ? [] : legs;
  sync();
}

/** كم محل قبل نقطة التثبيت */
const passAt = (t: Track) => t.stops.filter((s) => nearOnLine(t.line, s.place).alongM < t.shape!.alongM).length;

// ——— الوقت من Google ———

/** نقاط الطريق كما تنفتح في خرائط Google، فالوقت لنفس المشوار */
function pointsOf(t: Track): RoutePoint[] {
  const { origin, dest } = state;
  const point = (p: LatLon & { id?: string }): RoutePoint => {
    const id = p.id && googleId(p.id);
    return { lat: p.lat, lon: p.lon, ...(id ? { id } : {}) };
  };
  const list = [{ lat: origin!.lat, lon: origin!.lon }, ...t.stops.map((s) => point(s.place)), point(dest!)];
  if (t.shape) list.splice(1 + passAt(t), 0, { lat: t.shape.lat, lon: t.shape.lon, pass: true, heading: t.shape.heading } as RoutePoint);
  return list;
}

/** الوقت أقدم من كذا: الزحمة تغيرت، ونجيبه من جديد لو ضغط الزر */
const OLD_MS = 5 * 60_000;

/** وقت الطرق المعروضة: طلب واحد لكل طريق تغير أو قدم وقته، وواحد للمباشر */
async function fetchTimes() {
  const id = run;
  if (!tracks.length || state.times.busy) return;
  const old = Date.now() - state.times.at > OLD_MS;
  const todo = tracks.map((t) => ({ t, points: pointsOf(t), key: JSON.stringify(pointsOf(t)) })).filter((x) => old || !x.t.time || x.t.timedFor !== x.key);
  // طريق بدون محلات ولا تثبيت = المباشر نفسه
  const plain = tracks.length === 1 && !tracks[0].stops.length;
  const needDirect = !plain && (!direct || Date.now() - direct.at > OLD_MS);
  const ends = pointsOf(tracks[0]);
  const ask = [...todo.map((x) => x.points), ...(needDirect ? [[ends[0], ends[ends.length - 1]]] : [])];
  if (!ask.length) return;
  set({ times: { ...state.times, busy: true, error: null } });
  const got = await askRouteTimes(ask);
  if (id !== run) return;
  if (typeof got === 'string') {
    set({ times: { ...state.times, busy: false, error: got } });
    return;
  }
  const now = Date.now();
  todo.forEach((x, i) => { x.t.time = got[i]; x.t.timedFor = got[i] ? x.key : ''; });
  const straight = needDirect ? got[todo.length] : null;
  if (straight) direct = { time: straight, at: now };
  // ما اختار للحين: نبدأ بالأسرع مع الزحمة
  const secs = tracks.map((t) => t.time?.sec ?? Infinity);
  const best = chosen || !secs.every(Number.isFinite) ? state.active : secs.indexOf(Math.min(...secs));
  sync({
    active: best,
    times: {
      busy: false, direct: plain ? tracks[0].time : direct?.time ?? null, at: now,
      traffic: hasTraffic([...tracks.map((t) => t.time), direct?.time ?? null]), error: got.every(Boolean) ? null : 'net',
    },
  });
  save();
}

function setPicks(picks: Picks) {
  const t = tracks[state.active];
  if (!t) return;
  t.mine = true;
  chosen = true;
  setTrackPicks(t, picks);
  sync({ error: null });
  save();
  void updateVia(t);
}

/** نفس البحث حول نفس المكان ما يصرف مرتين */
const searched = new Map<string, PlanPoint[]>();

/** حي أو شارع: OpenStreetMap يعرفها، ودالة Google ترجّع المحلات الشغالة بس */
const AREA = /^(حي|شارع|طريق|مدينة|محافظة|street|road)\s/i;

/** بحث داخل خريطة الاختيار، والأقرب لوسطها أول. المحلات من Google (طلب واحد)، والأحياء والشوارع من OpenStreetMap مجانًا */
export async function searchPoint(text: string, near: LatLon): Promise<PlanPoint[] | null> {
  const key = `${text}|${near.lat.toFixed(1)}|${near.lon.toFixed(1)}`;
  const have = searched.get(key);
  if (have) return have;
  const osm = async () => {
    // الأحياء مسجلة بدون كلمة «حي»: «النرجس»
    const hood = /^حي\s+/.test(text);
    const found = await searchPlaces(text.replace(/^حي\s+/, ''), near, true).catch(() => null);
    const areas = hood ? found?.filter((r) => r.area) : null;
    return (areas?.length ? areas : found)?.map((r) => ({ name: r.name, sub: r.sub, lat: r.lat, lon: r.lon })) ?? null;
  };
  const google = async () => (await searchByName(text, near))?.slice(0, 8).map((p) => ({ id: p.id, name: readableName(text) ? savedName(p.name, text) : p.name, sub: hoodName(p.branch), lat: p.lat, lon: p.lon })) ?? null;
  const [first, second] = AREA.test(text) ? [osm, google] : [google, osm];
  const a = await first();
  const all = a?.length ? a : (await second()) ?? a;
  // نفس الاسم في مدينة بعيدة ما يبعّد الخريطة لو فيه واحد قريب
  const close = all?.filter((p) => distanceM(p, near) < 80000);
  const list = close?.length ? close : all;
  if (list?.length) searched.set(key, list);
  return list;
}

let needsKey = '';
const keyOfNeeds = () => needsOf(errands(), Date.now()).map((n) => `${n.key}:${n.reminders.length}`).join('|');

/** يوقف أي حساب شغال وينسى الطرق */
function reset() {
  run++;
  tracks = [];
  direct = null;
  needsKey = '';
}

export const planner = {
  getSnapshot: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },

  setDest(dest: PlanPoint) {
    set({ dest, picks: {}, active: 0 });
    save();
    needsKey = keyOfNeeds();
    void start('short');
  },
  setFrom(from: PlanPoint | null) {
    set({ from, picks: {}, active: 0 });
    save();
    needsKey = keyOfNeeds();
    void start('short');
  },
  retry() {
    void start('short');
  },
  /** ضغط «آخر وجهة»: مشوار اليوم يرجع كامل من المحفوظ بدون طلبات Google، والأقدم وجهته بس كأنه اختارها الحين */
  resume() {
    const { last } = state;
    if (!last) return;
    if (Date.now() - last.at > KEEP_MS) { planner.setDest(last.dest); return; }
    set({ from: last.from, dest: last.dest, picks: last.picks, active: last.active });
    save();
    needsKey = keyOfNeeds();
    void start('none');
  },
  /** طلع من الشاشة: المرة الجاية تبدأ فاضية، واللي كان يصير «آخر وجهة» */
  leave() {
    const last = lastOf(state) ?? state.last;
    reset();
    set({ ...EMPTY, last });
  },
  /** تغيرت التذاكير والشاشة مفتوحة: نحسب اللي ناقص بس */
  async refresh() {
    await loaded;
    if (!state.dest || state.busy || !state.base) return;
    const key = keyOfNeeds();
    if (key === needsKey) return;
    const kinds = (k: string) => new Set(k.split('|').map((x) => x.slice(0, x.lastIndexOf(':'))));
    const before = kinds(needsKey);
    const added = [...kinds(key)].some((k) => k && !before.has(k));
    needsKey = key;
    const id = run;
    await search(added ? 'short' : 'none');
    if (id !== run) return;
    await settle();
    if (id !== run) return;
    sync({ busy: null });
    save();
  },
  /** «دوّر في باقي الطريق» */
  more() {
    if (state.busy) return;
    const id = run;
    void search('all').then(() => (id === run ? settle() : undefined)).then(() => { if (id === run) { sync({ busy: null }); save(); } });
  },
  /** يختار طريق من المعروضة، بدون أي طلب */
  choose(i: number) {
    if (!tracks[i] || i === state.active) return;
    chosen = true;
    sync({ active: i, error: null });
    save();
  },
  /** «حدّث الوقت من Google»: بعد تعديل المحلات، أو خطة محفوظة */
  times() {
    if (!state.busy) void fetchTimes();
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
    const { dest, stops, from, active } = state;
    const t = tracks[active];
    return dest ? googleMapsUrl(dest, stops, from, t?.shape ? { ...t.shape, before: passAt(t) } : null) : null;
  },
  /** حذف كل البيانات: حتى آخر وجهة */
  clear() {
    reset();
    set({ ...EMPTY });
    AsyncStorage.removeItem(KEY).catch(() => undefined);
  },
};

export function usePlan(): PlanState {
  return useSyncExternalStore(planner.subscribe, planner.getSnapshot);
}
