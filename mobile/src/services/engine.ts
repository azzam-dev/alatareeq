import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import {
  formatDetour, formatDistance, itemsText, placeTitle, reasonText, spokenAlert, whyAlertText,
} from '../../../src/core/compose';
import { estimateDetourFallback, type DetourResult } from '../../../src/core/detour';
import {
  checkReminders, detourGate, IGNORE_GAP_MS, markAlerted, placeMatches, preGate, rankCandidates, releaseOnPass, REPLY_GAP_MS,
  sortReminders, STOP_NEAR_M, STOP_NEAR_MS,
  type Candidate, type GateContext,
} from '../../../src/core/gate';
import { distanceM, relativeTo, type LatLon, type Relative } from '../../../src/core/geo';
import { joinItems, reminderItems } from '../../../src/core/items';
import { BRAND_BY_ID } from '../../../src/core/lexicon';
import { KinematicsTracker, ModeTracker, type Sample } from '../../../src/core/motion';
import { hasPlaceSource } from '../../../src/core/placeTiles';
import type { CategoryId, EngineMode, Place, Reminder, Settings, SpecificPlace, SuppressReason, Trip } from '../../../src/core/types';
import { TRIALS, type TrialId } from '../mock/trials';
import { store, uid } from '../state/store';
import { announce, dismissNotification, dismissStaleNotifications, notify, openInGoogleMaps } from './device';
import { tilePlaces } from './places';
import { RoutePlayer } from './routePlayer';
import { isClosed, reportClosed } from './closedPlaces';
import { tripLog } from './tripLog';

/** pass = على طريقك */
export type AlertKind = 'pass';

export interface ActiveAlert {
  id: string;
  kind: AlertKind;
  label: string;
  title: string;
  distanceText?: string;
  sub: string;
  why?: string;
  place?: Place;
  reminderIds: string[];
  createdAt: number;
  /** ينتهي عنده التنبيه، بوقت المشوار */
  expiresAt?: number;
  notifId?: string;
}

export type CandStatus = 'pending' | 'alerted' | 'rejected' | 'blocked' | 'passed';

interface CandState {
  place: Place;
  status: CandStatus;
  rel: Relative;
  titles: string[];
  detour?: DetourResult;
  reason?: SuppressReason;
  alertId?: string;
  /** التذاكير اللي نبهنا عنها عند هالمحل، عشان لو وقفت عنده نعتبرك جبتها */
  alertedIds?: string[];
  /** اسم المحل اللي يخص السبب (نبهناك عنده، وقفت عنده) */
  reasonAt?: string;
  responded?: boolean;
  /** آخر حالة انسجلت في سجل المشوار */
  logged?: string;
}

export interface CandView {
  id: string;
  name: string;
  lat: number;
  lon: number;
  categories: CategoryId[];
  distance: number;
  /** الزاوية عن اتجاهك (٠ قدامك، ١٨٠ وراك) */
  angle: number;
  status: CandStatus;
  detourSeconds?: number;
  approximate?: boolean;
  reasonText?: string;
  titles: string[];
}

export type Source = 'none' | 'gps' | 'test';

export interface EngineStatus {
  source: Source;
  mode: EngineMode;
  speed: number;
  trip: Trip | null;
  candidates: CandView[];
  /** أماكن مطابقة لتذاكيرك في حدود ٤ كم */
  nearbyCount: number;
  /** للخريطة الحية (مؤقت للاختبار): آخر موقع واتجاه، والمحلات اللي تطابق تذاكيرك في حدود ٤ كم */
  position: { lat: number; lon: number; heading: number | null } | null;
  nearbyPlaces: Place[];
  gpsError: string | null;
  /** المراقبة شغالة وما وصل أول موقع */
  waitingFix: boolean;
  test: { progress: number; multiplier: number; trial: TrialId } | null;
  alerts: ActiveAlert[];
}

const NEARBY_M = 4000;
const PLACES_RADIUS_M = 9000;
/** عمر التنبيه بوقت المشوار (في التجريبي يتسارع مع السرعة) */
const ALERT_TTL_MS = 90_000;
/** «أقرب بديل» بعد «المحل مقفل»: ندوّر في هالمسافة حولك، ويبقى أطول لأنك واقف تقرر */
const ALT_RADIUS_M = 5000;
const ALT_TTL_MS = 5 * 60_000;
/** أقل من كذا (م/ث) نعتبرك واقف */
const MOVING_MS = 3;
/** بلاغ «المحل مقفل» والجوال في هالمسافة من المحل: ينشال عند الكل */
const AT_PLACE_M = 150;
/** احتياط بالساعة الحقيقية لو وقف وقت المشوار (ما فيه تحديثات موقع) */
const STALE_REAL_MS = 15 * 60_000;
/** التنبيهات كلها خانة وحدة في مركز الإشعارات: الجديد يستبدل القديم */
const DRIVE_NOTIFICATION = 'alatareeq:drive';
/** بعدها بدون أي موقع نقول للمستخدم */
const FIX_WAIT_MS = 20_000;

class Engine {
  private status: EngineStatus = {
    source: 'none', mode: 'idle', speed: 0, trip: null, candidates: [], nearbyCount: 0, position: null, nearbyPlaces: [], gpsError: null, waitingFix: false, test: null, alerts: [],
  };
  private listeners = new Set<() => void>();
  private kin = new KinematicsTracker();
  private modes = new ModeTracker();
  private trip: Trip | null = null;
  private cands = new Map<string, CandState>();
  private cooldownUntil?: number;
  /** «مو هذا المحل»: فروع ما ننبه عليها لين ينتهي المشوار */
  private hiddenPlaces = new Set<string>();
  private watch: Location.LocationSubscription | null = null;
  private player: RoutePlayer | null = null;
  /** يزيد مع كل تغيير مصدر، عشان بدء قديم (ينتظر صلاحية) ما يكمل بعد إيقافه */
  private run = 0;
  private lastPos: LatLon | null = null;
  private lastT = 0;
  /** واقف جنب محل نبهناك عنه من متى (`watchStop`) */
  private stopNear: { placeId: string; since: number; done: boolean } | null = null;
  /** وقفت عند محل نبهناك عنه: أول ما تتحرك نسألك «جبت شي؟» (`askIfMoved`) */
  private askOnMove: { alertId: string; place: SpecificPlace; reminderIds: string[] } | null = null;
  private alerts: ActiveAlert[] = [];
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  /** آخر موقع معروف في المراقبة، لتقريب بحث البراند من المستخدم */
  get position(): LatLon | null {
    return this.lastPos;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getSnapshot = () => this.status;

  private emit(patch: Partial<EngineStatus> = {}) {
    this.status = { ...this.status, ...patch, alerts: [...this.alerts], trip: this.trip ? { ...this.trip } : null };
    this.listeners.forEach((l) => l());
  }

  /** مرة وحدة عند تشغيل التطبيق: ننهي التنبيهات اللي فات وقتها حتى لو وقف الموقع */
  init() {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => this.sweepAlerts(), 10_000);
    // إشعارات جلسة سابقة ما لها تنبيه شغال
    void dismissStaleNotifications([]);
    AppState.addEventListener('change', (st) => {
      if (this.trip) tripLog.event(Date.now(), st === 'active' ? 'foreground' : 'background');
      if (st !== 'active') return;
      this.sweepAlerts();
      void dismissStaleNotifications(this.alerts.map((a) => a.id));
    });
  }

  /** وقت المشوار: في التجريبي من العينات، وإلا الساعة */
  private engineNow(): number {
    return this.status.source === 'test' ? this.lastT : Date.now();
  }

  private sweepAlerts() {
    const now = Date.now();
    const engineNow = this.engineNow();
    for (const a of [...this.alerts]) {
      if (a.expiresAt === undefined) continue;
      if (engineNow >= a.expiresAt || now - a.createdAt >= STALE_REAL_MS) this.respond(a.id, 'ignored');
    }
  }

  /** في المشوار التجريبي نتجاهل ساعات الهدوء عشان تقدر تجربه بأي وقت */
  private settings(): Settings {
    const s = store.get().settings;
    return this.status.source === 'test' ? { ...s, quietEnabled: false } : s;
  }

  // ——— مصادر الموقع ———

  /** يراقب موقعك الحقيقي والتطبيق مفتوح. يطلب الصلاحية لو ما انطلبت */
  async startGps() {
    this.stopSource();
    if (Platform.OS === 'web') { this.startWebGps(); return; }
    const run = this.run;
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (run !== this.run) return;
      if (perm.status !== 'granted') {
        this.emit({ source: 'none', gpsError: 'رفضت صلاحية الموقع. فعّلها من إعدادات الجوال عشان نقدر ننبهك.' });
        return;
      }
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 10 },
        (loc) => this.ingest({
          lat: loc.coords.latitude, lon: loc.coords.longitude, t: loc.timestamp,
          speed: loc.coords.speed, heading: loc.coords.heading, accuracy: loc.coords.accuracy,
        }),
      );
      if (run !== this.run) { sub.remove(); return; }
      this.watch = sub;
      this.watchingStarted(run);
    } catch {
      if (run === this.run) this.emit({ source: 'none', gpsError: 'ما قدرنا نحدد موقعك. تأكد إن خدمات الموقع شغالة.' });
    }
  }

  /**
   * نسخة المتصفح: `watchPositionAsync` في expo-location للويب يدوّر صاحب المراقبة برقم المتصفح بدل رقمه،
   * فما يوصل ولا موقع، ويوقف المراقبة مع أول موقع. عشان كذا نراقب بموقع المتصفح مباشرة.
   */
  private startWebGps() {
    const run = this.run;
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) {
      this.emit({ source: 'none', gpsError: 'المتصفح ما يدعم تحديد الموقع.' });
      return;
    }
    const id = geo.watchPosition(
      (pos) => {
        if (run !== this.run) return;
        const c = pos.coords;
        this.ingest({ lat: c.latitude, lon: c.longitude, t: pos.timestamp, speed: c.speed, heading: c.heading, accuracy: c.accuracy });
      },
      (err) => {
        if (run !== this.run || err.code !== err.PERMISSION_DENIED) return;
        this.stopSource();
        this.emit({ source: 'none', waitingFix: false, gpsError: 'رفضت صلاحية الموقع. فعّلها للموقع من إعدادات Safari عشان نقدر ننبهك.' });
      },
      { enableHighAccuracy: true, maximumAge: 0 },
    );
    this.watch = { remove: () => geo.clearWatch(id) };
    this.watchingStarted(run);
  }

  private watchingStarted(run: number) {
    this.emit({ source: 'gps', gpsError: null, waitingFix: true, test: null });
    // رسالة بس لو ما وصل موقع (مو انتهاء تنبيه)، وتنشال مع أول موقع
    setTimeout(() => {
      if (run === this.run && this.status.waitingFix) {
        this.emit({ gpsError: 'ما وصلنا موقعك للحين. تأكد إن خدمات الموقع شغالة وإن الصفحة مفتوحة قدامك.' });
      }
    }, FIX_WAIT_MS);
  }

  /** يرجع للموقع الحقيقي بس لو الصلاحية موجودة، بدون ما يطلبها */
  async resumeGps() {
    try {
      const p = await Location.getForegroundPermissionsAsync();
      if (p.status === 'granted') await this.startGps();
    } catch { /* تجاهل */ }
  }

  startTest(multiplier: number, trial: TrialId) {
    this.stopSource();
    if (this.modes.forceEnd() && this.trip) this.finishTrip();
    this.cands.clear();
    this.emit({ source: 'test', gpsError: null, waitingFix: false, test: { progress: 0, multiplier, trial }, candidates: [] });
    this.player = new RoutePlayer(TRIALS[trial].route, (s) => this.ingest(s), () => this.stopTest());
    this.player.start(multiplier);
  }

  setTestSpeed(m: number) {
    if (this.player) this.player.multiplier = m;
    if (this.status.test) this.emit({ test: { ...this.status.test, multiplier: m } });
  }

  stopTest() {
    this.stop();
    void this.resumeGps();
  }

  private stopSource() {
    // التنبيهات تخص المصدر اللي وقف
    for (const a of [...this.alerts]) this.respond(a.id, 'ignored');
    this.watch?.remove();
    this.watch = null;
    this.player?.stop();
    this.player = null;
    this.run++;
    this.kin.reset();
  }

  stop() {
    this.stopSource();
    if (this.modes.forceEnd() && this.trip) this.finishTrip();
    this.cands.clear();
    this.lastPos = null;
    this.emit({ source: 'none', mode: 'idle', waitingFix: false, candidates: [], test: null, speed: 0, nearbyCount: 0, position: null, nearbyPlaces: [] });
  }

  // ——— قلب المحرك ———

  private ingest(s: Sample) {
    const settings = this.settings();
    const reminders = store.get().reminders;
    const { speed, heading } = this.kin.push(s);
    const me = { lat: s.lat, lon: s.lon };
    // اللي تنتظر جواب «رحت له؟» بعد «اذهب» ما تنبه، وإلا يطلع تنبيه عن نفس المحل وأنت عنده.
    // سؤال «وقفت عند…» ما يوقفها: لو كانت إشارة ما نبي تفوتك
    const pg = store.get().pendingGo;
    const waiting = pg && !pg.stopped ? pg.reminderIds : [];
    const placeRems = reminders.filter((r) => r.status === 'active' && r.target && !waiting.includes(r.id));

    if (this.trip && this.lastPos) this.trip.distanceM += distanceM(this.lastPos, me);
    this.lastPos = me;
    this.lastT = s.t;

    const approaching = [...this.cands.values()].some((c) => c.status === 'pending');
    const step = this.modes.step({ t: s.t, speed, hasPlaceReminders: placeRems.length > 0, approaching, cooldownUntil: this.cooldownUntil });
    if (step.tripStarted) this.beginTrip(s.t, placeRems);
    if (step.tripEnded) this.finishTrip();
    if (this.trip) tripLog.point(s.t, s.lat, s.lon, speed, heading);
    if (this.trip) this.watchStop(me, speed, s.t);
    this.askIfMoved(speed);

    // وأنت تسوق (أو في المشوار التجريبي) نطلب مربعات الطريق اللي قدامك لأنواع تذاكيرك، وتوصل مع المواقع الجاية
    if (this.status.source !== 'none') tilePlaces.want(me, heading, categoriesOf(placeRems));
    const places = this.placesFor(placeRems, me);
    if (this.trip && heading !== null && speed >= 3) {
      this.checkPassBy(me, heading, speed, s.t, placeRems, places, settings);
    }
    this.sweepAlerts();
    if (tripLog.active) this.logCands(s.t, places);

    const nearby = places.filter((p) => distanceM(me, p) < NEARBY_M);
    this.emit({
      mode: step.mode,
      waitingFix: false,
      ...(this.status.source === 'gps' && this.status.gpsError ? { gpsError: null } : {}),
      speed,
      candidates: this.candViews(settings),
      nearbyCount: nearby.length,
      nearbyPlaces: nearby,
      position: { lat: s.lat, lon: s.lon, heading },
      test: this.player && this.status.test ? { ...this.status.test, progress: this.player.progress } : this.status.test,
    });
  }

  /** الأماكن اللي تطابق تذكير واحد على الأقل، مع الأماكن المحددة يدويًا */
  private placesFor(rems: Reminder[], me: LatLon): Place[] {
    const out: Place[] = [];
    for (const r of rems) {
      if (r.target?.kind === 'place') {
        const p = r.target.place;
        out.push({ id: `sp:${p.id}`, name: p.name, lat: p.lat, lon: p.lon, categories: [], brands: [] });
      }
    }
    for (const p of tilePlaces.near(me, PLACES_RADIUS_M)) {
      if (rems.some((r) => placeMatches(r, p))) out.push(p);
    }
    return out.filter((p) => !this.hiddenPlaces.has(p.id) && !isClosed(p));
  }

  /** سجل المشوار (للاختبار): المحلات المطابقة وكل تغيير في حالتها */
  private logCands(t: number, places: Place[]) {
    for (const p of places) tripLog.place(p, t);
    for (const c of this.cands.values()) {
      const key = `${c.status}|${c.reason ?? ''}`;
      if (c.logged === key) continue;
      c.logged = key;
      tripLog.cand(t, c.place.id, c.status, c.reason, c.rel.distance, c.rel.angle, c.detour?.seconds);
    }
  }

  private beginTrip(t: number, rems: Reminder[]) {
    this.trip = { id: uid(), startedAt: t, alerts: 0, notified: {}, askedPassed: [], distanceM: 0 };
    tripLog.start(this.trip.id, this.status.source === 'test' ? 'test' : 'gps', t, this.settings(), rems);
    this.cands.clear();
    this.hiddenPlaces.clear();
    this.cooldownUntil = undefined;
  }

  private finishTrip() {
    tripLog.finish(this.lastT);
    this.trip = null;
    this.cands.clear();
    this.hiddenPlaces.clear();
    this.cooldownUntil = undefined;
    this.stopNear = null;
  }

  /**
   * نبهناك عن محل ووقفت جنبه (`STOP_NEAR_M`) مدة `STOP_NEAR_MS`: يمكن دخلته ويمكن إشارة، فما نقرر. نحفظ السؤال (`askOnMove`)
   * وأول ما تتحرك يطلع «وقفت عند…، جبت شي؟». السؤال يعيش بعد نهاية المشوار، لأن الوقوف ٣ دقايق داخل المحل ينهيه.
   */
  private watchStop(me: LatLon, speed: number, t: number) {
    const near = speed < MOVING_MS
      ? [...this.cands.values()].find((c) => c.alertedIds?.length && c.alertId && distanceM(me, c.place) <= STOP_NEAR_M)
      : undefined;
    if (!near) { this.stopNear = null; return; }
    if (this.stopNear?.placeId !== near.place.id) { this.stopNear = { placeId: near.place.id, since: t, done: false }; return; }
    if (this.stopNear.done || t - this.stopNear.since < STOP_NEAR_MS) return;
    this.stopNear.done = true;
    const name = placeTitle(near.place);
    this.askOnMove = { alertId: near.alertId!, place: specificOf(near.place, name), reminderIds: [...near.alertedIds!] };
    tripLog.event(t, 'stopped', `وقفت عند ${name}، نسألك لما تتحرك`);
  }

  /** تحركت بعد ما وقفت عند محل نبهناك عنه: «جبت شي؟» (إلا لو فيه سؤال «رحت له؟» ينتظر) */
  private askIfMoved(speed: number) {
    if (!this.askOnMove || speed < MOVING_MS) return;
    const ask = this.askOnMove;
    this.askOnMove = null;
    if (store.get().pendingGo) return;
    const active = store.get().reminders.filter((r) => ask.reminderIds.includes(r.id) && r.status === 'active');
    if (!active.length) return;
    store.setPendingGo({ ...ask, reminderIds: active.map((r) => r.id), at: Date.now(), stopped: true });
  }

  // ——— التنبيه عند المرور ———

  private checkPassBy(me: LatLon, heading: number, speed: number, t: number, rems: Reminder[], places: Place[], settings: Settings) {
    const trip = this.trip!;
    const ctx: GateContext = { now: t, trip, settings };
    const ring = settings.outerRingM;
    const ready: Candidate[] = [];

    for (const place of places) {
      const matched = rems.filter((r) => placeMatches(r, place));
      if (!matched.length) continue;
      const rel = relativeTo(me, heading, place);
      let c = this.cands.get(place.id);
      if (!c) {
        if (rel.distance > ring) continue;
        c = { place, status: 'pending', rel, titles: [] };
        this.cands.set(place.id, c);
      }
      c.rel = rel;
      c.titles = matched.map((r) => r.title);

      if (c.status !== 'passed' && rel.angle > 100 && rel.distance > 60) {
        this.onPassed(c);
        continue;
      }
      if (rel.distance > ring * 1.6 && c.status === 'passed') { this.cands.delete(place.id); continue; }
      if (rel.distance > ring) continue;
      if (c.status === 'alerted' || c.status === 'rejected' || c.status === 'passed') continue;

      const chk = checkReminders(matched, ctx);
      if (!chk.eligible.length) { c.status = 'blocked'; c.reason = chk.excluded[0]?.reason; c.reasonAt = chk.excluded[0]?.at; continue; }
      const pre = preGate({ angle: rel.angle, along: rel.along, speedMs: speed }, ctx);
      c.reasonAt = undefined;
      if (pre) { c.status = 'blocked'; c.reason = pre; continue; }

      // بدون شبكة: تقدير هندسي من البعد الجانبي. المسار الحقيقي يجي مع ربط الخرائط
      c.detour ??= estimateDetourFallback(rel.cross);
      c.status = 'pending';
      c.reason = undefined;
      const dg = detourGate(c.detour.seconds, settings);
      if (dg) {
        c.status = 'rejected';
        c.reason = dg;
        continue;
      }
      ready.push({ place, reminders: chk.eligible, detourSeconds: c.detour.seconds, distance: rel.distance });
    }

    if (ready.length) this.firePass(rankCandidates(ready)[0], t, settings);
  }

  private firePass(best: Candidate, t: number, settings: Settings) {
    const trip = this.trip!;
    const c = this.cands.get(best.place.id)!;
    const rems = sortReminders(best.reminders);
    const alertId = uid();
    trip.alerts += 1;
    trip.lastAlertAt = t;
    // يقصر لو رديت عليه (`respond`)
    trip.nextAlertAt = t + IGNORE_GAP_MS;
    // مربوط بالمحل: لو تجاوزته بدون ما توقف ترجع الأغراض تنبه عند اللي بعده (`onPassed`)
    markAlerted(trip, rems.map((r) => r.id), { id: best.place.id, name: placeTitle(best.place) });
    // سؤال «وقفت عند…» عن نفس الأغراض ما جاوبته: التنبيه الجديد يغني عنه (فيه «تم»)
    const pg = store.get().pendingGo;
    if (pg?.stopped && pg.reminderIds.some((id) => rems.some((r) => r.id === id))) store.setPendingGo(null);
    this.cooldownUntil = t + 45_000;
    c.status = 'alerted';
    c.alertId = alertId;
    c.alertedIds = rems.map((r) => r.id);
    store.updateReminders(rems.map((r) => r.id), () => ({ lastNotifiedAt: Date.now() }));

    const why = whyAlertText({ angle: c.rel.angle, detourSeconds: best.detourSeconds, approximate: !!c.detour?.approximate, settings, alertNo: trip.alerts });
    const alert: ActiveAlert = {
      id: alertId, kind: 'pass', label: 'على طريقك', title: placeTitle(best.place),
      distanceText: formatDistance(best.distance),
      sub: `${formatDetour(best.detourSeconds)} · عندك: ${itemsText(rems)}`,
      why, place: best.place, reminderIds: rems.map((r) => r.id), createdAt: Date.now(),
    };
    tripLog.alert({
      t, id: alertId, placeId: best.place.id, title: alert.title, items: itemsText(rems),
      distance: Math.round(best.distance), detour: best.detourSeconds, why,
    });
    this.pushAlert(alert, spokenAlert(best.place, best.distance, best.detourSeconds, rems));
  }

  /**
   * المكان صار وراك أو على جنبك (مريته أو لفّيت): تنبيهه ما عاد له داعي.
   * ما نسأل «تجاوزت المكان؟»: الغرض يبقى وينبهك أول ما تمر فرع ثاني، بطريق الرجعة أو غيره.
   */
  private onPassed(c: CandState) {
    c.status = 'passed';
    // تجاوزت محل نبهناك عنه: أغراضه ترجع تنبه عند اللي بعده (إلا لو تجاوزت محلين لها). وقفت عنده؟ نسألك (`watchStop`)
    if (this.trip && c.alertId) {
      const back = releaseOnPass(this.trip, c.place.id);
      if (back.length) tripLog.event(this.lastT, 'released', `تجاوزت ${placeTitle(c.place)}، أغراضه ترجع تنبه`);
    }
    if (c.alertId && this.alerts.some((a) => a.id === c.alertId)) this.respond(c.alertId, 'ignored');
  }

  // ——— عرض التنبيهات والرد عليها ———

  private pushAlert(a: ActiveAlert, spoken: string | null, ttlMs = ALERT_TTL_MS) {
    // تنبيه جديد يستبدل القديم، فما يتكدس تحته تنبيه عن مكان فات
    for (const old of [...this.alerts]) this.respond(old.id, 'ignored');
    a.expiresAt = this.engineNow() + ttlMs;
    a.notifId = DRIVE_NOTIFICATION;
    this.alerts.push(a);
    announce(this.settings(), spoken);
    void notify({ alertId: a.id, identifier: a.notifId, title: `${a.label}: ${a.title}${a.distanceText ? ` · ${a.distanceText}` : ''}`, body: a.sub, category: a.kind });
    this.emit();
  }

  respond(alertId: string, action: string) {
    const a = this.alerts.find((x) => x.id === alertId);
    if (!a) return;
    tripLog.response(this.engineNow(), alertId, action);
    if (action === 'open') { this.emit(); return; } // ضغط الإشعار نفسه: التطبيق ينفتح والبطاقة باقية
    this.alerts = this.alerts.filter((x) => x.id !== alertId);
    if (a.notifId) void dismissNotification(a.notifId);
    const ids = a.reminderIds;
    const c = a.place ? this.cands.get(a.place.id) : undefined;
    const trip = this.trip;
    if (action !== 'ignored') {
      if (c) c.responded = true;
      // رديت فأنت منتبه: التالي يقدر يجي بعد شوي بدل ما ننتظر مدة التجاهل
      if (trip) trip.nextAlertAt = Math.min(trip.nextAlertAt ?? Infinity, this.engineNow() + REPLY_GAP_MS);
    }

    switch (action) {
      case 'go':
        if (a.place) {
          // قبل فتح الخرائط: في المتصفح ممكن تنقفل الصفحة، ولما يرجع للتطبيق نسأله «خلصت؟»
          store.setPendingGo({ alertId, place: specificOf(a.place, a.title), reminderIds: ids, at: Date.now() });
          openInGoogleMaps(a.place);
        }
        break;
      case 'done':
        // «تم» على تنبيه المرور غالبًا من مكان ثاني، فما نحفظ المكان
        store.updateReminders(ids, () => ({ status: 'done', doneAt: Date.now(), notFoundAt: undefined }));
        break;
      case 'later':
        // «مو بهالمشوار»: الأغراض ما تنبه بأي محل لين ينتهي المشوار
        store.updateReminders(ids, () => ({ snoozedTripId: this.trip?.id ?? 'none' }));
        break;
      case 'notHere':
      case 'closed':
        // «مو هذا المحل»: هالفرع ما ينبه بهالمشوار. «المحل مقفل»: ما ينبه أبد، وينشال عند الكل بعد ٣ تبليغات.
        // وفي الحالتين الأغراض تنبه عند غيره
        if (a.place) {
          this.hiddenPlaces.add(a.place.id);
          if (action === 'closed') reportClosed(a.place, this.atPlace(a.place));
        }
        if (trip) ids.forEach((id) => { delete trip.notified[id]; });
        // لو وقفت عنده بعدين ما نعتبرك جبت منه شي
        if (c) c.alertedIds = undefined;
        // وأنت تسوق المحل الجاي قدامك ينبه لحاله. واقف (وصلت ولقيته مسكّر): نعطيك أقرب بديل على طول
        if (action === 'closed' && a.place && this.status.speed < MOVING_MS) this.offerAlternative(ids, a.place);
        break;
    }
    this.emit();
  }

  /** الجوال عند المحل فعلًا (موقع حقيقي، مو المشوار التجريبي) */
  private atPlace(p: LatLon): boolean {
    return this.status.source === 'gps' && !!this.lastPos && distanceM(this.lastPos, p) <= AT_PLACE_M;
  }

  /**
   * بعد «المحل مقفل» وأنت واقف: أقرب محل ثاني للأغراض نفسها، بدون ما ننتظر لين تتحرك ويصير قدامك.
   * أماكن المنطقة غالبًا محفوظة من المشوار؛ ونطلب اللي حولك، ولو ما لقينا نحاول مرة بعد ما توصل.
   */
  private offerAlternative(reminderIds: string[], from: LatLon, retry = true) {
    const rems = store.get().reminders.filter((r) => reminderIds.includes(r.id) && r.status === 'active' && r.target);
    if (!rems.length || this.alerts.length || store.get().pendingGo) return;
    const me = this.lastPos ?? from;
    tilePlaces.want(me, null, categoriesOf(rems));
    const best = this.placesFor(rems, me)
      .map((place) => ({ place, d: distanceM(me, place) }))
      .filter((x) => x.d <= ALT_RADIUS_M)
      .sort((a, b) => a.d - b.d)[0];
    if (!best) {
      if (retry) setTimeout(() => this.offerAlternative(reminderIds, from, false), 6000);
      return;
    }
    const matched = sortReminders(rems.filter((r) => placeMatches(r, best.place)));
    const title = placeTitle(best.place);
    tripLog.event(this.engineNow(), 'alt', `أقرب بديل: ${title}`);
    this.pushAlert({
      id: uid(), kind: 'pass', label: 'أقرب بديل', title, distanceText: formatDistance(best.d),
      sub: `عندك: ${itemsText(matched)}`, place: best.place, reminderIds: matched.map((r) => r.id), createdAt: Date.now(),
    }, `أقرب بديل: ${title}`, ALT_TTL_MS);
  }

  /**
   * جواب «خلصت؟» بعد «اذهب». اللي تم يتسكّر ومعه المكان؛ واللي ما تم يرجع مثل ما كان بالضبط:
   * ما نستبعد المكان ولا البراند، لأن الغرض ممكن يكون في فرع ثاني أو حتى في نفس الفرع بعدين.
   * found: لكل تذكير، الأغراض اللي حصلها (بنفس نصوص `reminderItems`)
   * closed: لقى المحل مسكّر نهائيًا: ما ينبه عليه أبد، وما نكتب «ما حصلته فيه»
   */
  confirmGo(found: Record<string, string[]>, closed = false) {
    const p = store.get().pendingGo;
    if (!p) return;
    if (closed) {
      reportClosed(p.place, this.atPlace(p.place));
      tripLog.event(this.engineNow(), 'closed', `بلّغت إن ${p.place.name} مقفل`);
    }
    const now = Date.now();
    const active = store.get().reminders.filter((r) => p.reminderIds.includes(r.id) && r.status === 'active');
    const got: string[] = [];
    const left: string[] = [];
    const notDone: string[] = [];
    for (const r of active) {
      const items = reminderItems(r.title);
      const yes = items.filter((i) => found[r.id]?.includes(i));
      const no = items.filter((i) => !found[r.id]?.includes(i));
      got.push(...yes);
      left.push(...no);
      if (!no.length) {
        store.updateReminder(r.id, { status: 'done', doneAt: now, donePlace: p.place, notFoundAt: undefined });
        continue;
      }
      notDone.push(r.id);
      // «ما حصلته في بنده» معلومة بس، والتنبيه يبقى بأي فرع
      // سؤال «وقفت عند…» (`stopped`): يمكن كانت إشارة، فما نكتب إنك ما حصلته فيه
      const notFoundAt = closed || p.stopped ? undefined : { place: p.place, at: now };
      if (!yes.length) {
        store.updateReminder(r.id, { snoozedTripId: undefined, notFoundAt });
      } else {
        // حصل بعضها: اللي حصله تذكير منتهي لحاله، والتذكير يبقى بالباقي بس
        store.addReminder({
          ...r, id: uid(), title: joinItems(yes), status: 'done', doneAt: now, donePlace: p.place,
          notFoundAt: undefined,
        });
        store.updateReminder(r.id, { title: joinItems(no), snoozedTripId: undefined, notFoundAt });
      }
    }
    if (notDone.length) {
      const trip = this.trip;
      if (trip) notDone.forEach((id) => { delete trip.notified[id]; });
      const c = this.cands.get(p.place.id);
      // قلت ما حصلته فيه: الوقوف عنده ما يسكّت اللي باقي
      if (c) c.alertedIds = c.alertedIds?.filter((id) => !notDone.includes(id));
      if (c?.status === 'alerted') {
        c.status = 'pending';
        c.alertId = undefined;
        c.responded = false;
      }
    }
    if (active.length) store.setGoResult({ place: p.place, done: got, notDone: left, at: now });
    store.setPendingGo(null);
    // لقيته مسكّر وأنت عنده: أقرب بديل للي باقي
    if (closed && notDone.length) this.offerAlternative(notDone, p.place);
    this.emit();
  }

  private candViews(settings: Settings): CandView[] {
    return [...this.cands.values()]
      .filter((c) => c.status !== 'passed' || c.rel.distance < 500)
      .sort((a, b) => a.rel.distance - b.rel.distance)
      .slice(0, 12)
      .map((c) => ({
        id: c.place.id, name: placeTitle(c.place), lat: c.place.lat, lon: c.place.lon, categories: c.place.categories,
        distance: c.rel.distance, angle: c.rel.angle, status: c.status,
        detourSeconds: c.detour?.seconds, approximate: c.detour?.approximate, titles: c.titles,
        reasonText: c.reason ? reasonText(c.reason, { detourSeconds: c.detour?.seconds, angle: c.rel.angle, settings, at: c.reasonAt }) : undefined,
      }));
  }
}

function specificOf(p: Place, title: string): SpecificPlace {
  return { id: p.id, name: title, lat: p.lat, lon: p.lon, branch: p.branch };
}

/** أنواع المحلات اللي تحتاجها التذاكير: الفئات، وفئة البراند المعروف (النهدي ← صيدلية) */
function categoriesOf(rems: Reminder[]): CategoryId[] {
  const out = new Set<CategoryId>();
  for (const r of rems) {
    const t = r.target;
    if (t?.kind === 'category') t.categories.forEach((c) => out.add(c));
    else if (t?.kind === 'brand') {
      const c = BRAND_BY_ID[t.brandId]?.category;
      if (c) out.add(c);
    }
  }
  return [...out].filter(hasPlaceSource);
}

export const engine = new Engine();

export function useEngine(): EngineStatus {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot);
}
