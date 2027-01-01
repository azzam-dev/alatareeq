import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import {
  alertLimit, delayMin, isFar, noteReply, settleIfOver, type Reply,
} from '../../../src/core/alertLearning';
import {
  driveAlert, formatDistance, itemsText, placeTitle, reasonText, whyAlertText,
} from '../../../src/core/compose';
import { estimateDetourFallback, steadyInside, type DetourResult, type DetourWatch } from '../../../src/core/detour';
import {
  checkReminders, countAlert, detourGate, freeSpot, IGNORE_GAP_MS, markAlerted, moveSpot, onAnswered, onGoPassed, onTurnedAway, onWrongPlace, placeMatches, preGate, rankCandidates, releaseOnPass,
  REPLY_GAP_MS, sortReminders, STOP_NEAR_M, STOP_NEAR_MS, turnedBefore, tripAt, turnGate, wantOther,
  type Candidate, type GateContext,
} from '../../../src/core/gate';
import { asksUrgent, isLocked, URGENT_DETOUR_MIN, URGENT_RING, urgentAlert } from '../../../src/core/family';
import { rankCategories } from '../../../src/core/categoryUsage';
import { distanceM, relativeTo, type LatLon, type Relative } from '../../../src/core/geo';
import { GO_BRIEF_MS, newGoWatch, watchGo, type GoWatch } from '../../../src/core/goWatch';
import { joinItems, reminderItems } from '../../../src/core/items';
import { FixFilter, KinematicsTracker, ModeTracker, TRIP_END_MS, type Sample } from '../../../src/core/motion';
import { sourcesOf } from '../../../src/core/placeSource';
import type { AlertSpot, CategoryId, EngineMode, Place, Reminder, Settings, SpecificPlace, SuppressReason, Trip } from '../../../src/core/types';
import { store, uid, type PendingGo } from '../state/store';
import type { RoutePlayer } from '../testing/routePlayer';
import { testDrive, tripLog } from '../testing/tools';
import type { TrialId } from '../testing/trials';
import { announce, dismissNotification, dismissStaleNotifications, notify, openInGoogleMaps } from './device';
import { addErrand, family, familyOnly, updateErrands } from './family';
import { brandPlaces } from './brandPlaces';
import { tilePlaces } from './places';
import { dots, readableName } from '../../../src/core/readableName';
import { isClosed, reportClosed } from './closedPlaces';
import { driveTick, LOCKED_ALERTS, watchDrive } from './driveLocation';
import { keepScreenOn } from './webDrive';

/** pass = على طريقك */
export type AlertKind = 'pass';

export interface ActiveAlert {
  id: string;
  kind: AlertKind;
  /** «أقرب بديل» و«للعائلة». تنبيه الطريق العادي بدون عنوان */
  label?: string;
  /** أغراض مستعجلة من العائلة: شكل البطاقة غير، وما ينحسب من حد المشوار ولا نتعلم من رده */
  urgent?: string[];
  title: string;
  distanceText?: string;
  sub: string;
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
  /** يدخل حدك ويطلع منه مع لفّات الطريق (`steadyInside`) */
  watch: DetourWatch;
  reason?: SuppressReason;
  alertId?: string;
  /** التذاكير اللي نبهنا عنها عند هالمحل، عشان لو وقفت عنده نسألك عنها */
  alertedIds?: string[];
  /** بُعد المحل عن خط سيرك وقت التنبيه، وأقرب مسافة وصلتها بعده (`turnedBefore`) */
  alertCross?: number;
  closest?: number;
  /** مكان التنبيه (`countAlert`): محلات جنب بعض وما رد عليها تنحسب واحد */
  spot?: AlertSpot;
  /** تنبيه مستعجل: ما انحسب، فما يرجع منه شي */
  free?: boolean;
  /** اسم المحل مثل ما طلع في التنبيه */
  alertTitle?: string;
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
/** بلاغ «المحل مقفل» والجوال في هالمسافة من المحل: نقول للدعم إنه كان عنده */
const AT_PLACE_M = 150;
/** احتياط بالساعة الحقيقية لو وقف وقت المشوار (ما فيه تحديثات موقع) */
const STALE_REAL_MS = 15 * 60_000;
/** التنبيهات كلها خانة وحدة في مركز الإشعارات: الجديد يستبدل القديم */
const DRIVE_NOTIFICATION = 'alatareeq:drive';
/** الشاشة تبقى شغالة وأنت تسوق، وهالمدة بعد آخر حركة (إشارة أو وقفة، أو توك فتحت التطبيق) */
const AWAKE_MS = 10 * 60_000;
const SWEEP_MS = 10_000;
/** «اذهب» أقدم من كذا وما تابعناه من أوله */
const GO_UNSEEN_MS = 3 * 60_000;
/** ما وصل موقع هالمدة: نعتبرك واقف */
const SILENT_MS = 20_000;
/** بعدها بدون أي موقع نقول للمستخدم */
const FIX_WAIT_MS = 20_000;

const COARSE_TEXT = 'موقعك تقريبي، فما نقدر ننبهك. فعّل «الموقع الدقيق» من إعدادات الجوال.';

/** فرق أكبر منه مو تأخير موقع، الساعة نفسها تغيّرت */
const CLOCK_BACK_MS = 60_000;

class Engine {
  private status: EngineStatus = {
    source: 'none', mode: 'idle', speed: 0, trip: null, candidates: [], nearbyCount: 0, position: null, nearbyPlaces: [], gpsError: null, waitingFix: false, test: null, alerts: [],
  };
  private listeners = new Set<() => void>();
  private fixes = new FixFilter();
  /** آخر موقع وصل كان تقريبي («الموقع الدقيق» مقفل) */
  private coarse = false;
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
  /** آخر حركة، أو بداية المراقبة (للشاشة) */
  private activeAt = 0;
  /** واقف جنب محل نبهناك عنه من متى (`watchStop`) */
  private stopNear: { placeId: string; since: number; done: boolean } | null = null;
  /** كل «اذهب» ينتظر جوابه، وين وصل له (`trackGo`) */
  private goWatch = new Map<string, GoWatch>();
  /** تجاوز محلاتها بدون ما يوقف: أغراضها رجعت تنبه، والسؤال يطلع بس لو رجع للمحل ووقف */
  private passedGo: { ask: PendingGo; brief: boolean }[] = [];
  /** كم مرة مرّ `sweepTimer` بدون موقع جديد (الجوال واقف أو GPS ضايع). مو بالساعة: المؤقت يوقف والتطبيق بالخلفية */
  private silentTicks = 0;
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
    this.sweepTimer = setInterval(() => { this.sweepAlerts(); this.syncScreen(); this.checkSilence(); driveTick(); }, SWEEP_MS);
    // إشعارات جلسة سابقة ما لها تنبيه شغال
    void dismissStaleNotifications([]);
    // انحذف الغرض أو خلص من «مذكرة»، أو اختار «رايح لوجهة»: تنبيهه ما عاد له داعي
    store.subscribe(() => { this.syncAlerts(); this.restIfIdle(); });
    AppState.addEventListener('change', (st) => {
      if (this.trip) tripLog.event(Date.now(), st === 'active' ? 'foreground' : 'background');
      if (st === 'background') this.restIfIdle();
      if (st !== 'active') return;
      if (this.resting) { this.resting = false; void this.resumeGps(); }
      this.sweepAlerts();
      void dismissStaleNotifications(this.alerts.map((a) => a.id));
    });
  }

  /** وقّفنا الموقع والتطبيق بالخلفية لأن ما فيه شي ينبه عنه. يرجع لما ينفتح */
  private resting = false;

  /** بالخلفية بدون غرض ينتظر محل، أو «رايح لوجهة»: ما له داعي نعرف وينك ولا ناكل البطارية */
  private restIfIdle() {
    if (!LOCKED_ALERTS || this.status.source !== 'gps' || AppState.currentState !== 'background') return;
    if (store.get().tripMode === 'alerts' && store.all().some((r) => r.status === 'active' && r.target && !isLocked(r))) return;
    this.resting = true;
    this.stop();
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

  /** في Expo Go الموقع ما يوصل وأنت واقف (`distanceInterval`)، فبدون هذا تبقى «تسوق» وأسئلة نهاية المشوار ما تطلع */
  private checkSilence() {
    if (this.status.source !== 'gps') return;
    this.silentTicks++;
    if (this.trip && this.silentTicks * SWEEP_MS >= TRIP_END_MS) {
      this.modes.forceEnd();
      this.finishTrip();
      this.emit({ speed: 0, mode: 'stationary', candidates: [] });
    } else if (this.silentTicks * SWEEP_MS >= SILENT_MS && this.status.speed > 0) this.emit({ speed: 0 });
  }

  /** التنبيه الظاهر يبقى للأغراض اللي باقية بس */
  private syncAlerts() {
    if (!this.alerts.length) return;
    const { tripMode } = store.get();
    // غرض للعائلة قفله غيره والتنبيه ظاهر: ما عاد له داعي
    const reminders = store.all().filter((r) => !isLocked(r));
    const planning = tripMode === 'plan' && this.status.source !== 'test';
    for (const a of [...this.alerts]) {
      const left = reminders.filter((r) => a.reminderIds.includes(r.id) && r.status === 'active');
      if (planning || !left.length || a.urgent?.some((id) => !left.some((r) => r.id === id))) { this.respond(a.id, 'ignored'); continue; }
      if (left.length === a.reminderIds.length) continue;
      this.alerts = this.alerts.map((x) => (x.id === a.id ? { ...x, reminderIds: left.map((r) => r.id), sub: itemsText(sortReminders(left)) } : x));
      this.emit();
    }
  }

  private syncScreen() {
    keepScreenOn(this.status.source !== 'none' && Date.now() - this.activeAt < AWAKE_MS);
  }

  /**
   * الإعدادات ومعها اللي تعلمناه من ردوده: أقصى تأخير، وحد هالمشوار (`alertLimit`).
   * في المشوار التجريبي نتجاهل ساعات الهدوء عشان تقدر تجربه بأي وقت
   */
  private settings(): Settings {
    const { settings, alertLearning } = store.get();
    const s = { ...settings, maxDetourMin: delayMin(alertLearning), maxAlertsPerTrip: this.trip?.limit ?? settings.maxAlertsPerTrip };
    return this.status.source === 'test' ? { ...s, quietEnabled: false } : s;
  }

  // ——— مصادر الموقع ———

  /** يراقب موقعك الحقيقي، وعلى iPhone والشاشة مقفلة بعد (`driveLocation.ts`). يطلب الصلاحية لو ما انطلبت */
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
      const sub = await watchDrive((s) => { if (run === this.run) this.ingest(s); });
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
    this.refused = false;
    this.watchReturn();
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
        // قفل الموقع وهو يسوق: المشوار ينتهي، وأسئلته تطلع بدل ما تبقى معلقة
        this.stop();
        this.refused = true;
        this.emit({ gpsError: 'رفضت صلاحية الموقع. فعّلها للموقع من إعدادات Safari عشان نقدر ننبهك.' });
      },
      { enableHighAccuracy: true, maximumAge: 0 },
    );
    this.watch = { remove: () => geo.clearWatch(id) };
    this.watchingStarted(run);
  }

  private refused = false;
  private returnWatched = false;
  /** سمح بالموقع من إعدادات المتصفح ورجع للصفحة: نكمل لحالنا بدل ما ينتظر يحدّثها */
  private watchReturn() {
    if (this.returnWatched || typeof document === 'undefined') return;
    this.returnWatched = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !this.refused) return;
      navigator.permissions?.query({ name: 'geolocation' })
        .then((p) => { if (p.state === 'granted' && this.refused && this.status.source === 'none') this.startWebGps(); })
        .catch(() => undefined);
    });
  }

  private watchingStarted(run: number) {
    this.emit({ source: 'gps', gpsError: null, waitingFix: true, test: null });
    this.activeAt = Date.now();
    this.syncScreen();
    // رسالة بس لو ما وصل موقع (مو انتهاء تنبيه)، وتنشال مع أول موقع
    setTimeout(() => {
      if (run === this.run && this.status.waitingFix) {
        this.emit({ gpsError: this.coarse ? COARSE_TEXT : `ما وصلنا موقعك للحين. تأكد إن خدمات الموقع شغالة${Platform.OS === 'web' ? ' وإن الصفحة مفتوحة قدامك' : ''}.` });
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

  /** نسخة التجربة بس: الأساسية ما فيها `testDrive` */
  startTest(multiplier: number, trial: TrialId) {
    const player = testDrive(trial, (s) => this.ingest(s), () => this.stopTest());
    if (!player) return;
    this.stopSource();
    if (this.modes.forceEnd() && this.trip) this.finishTrip();
    this.cands.clear();
    this.emit({ source: 'test', gpsError: null, waitingFix: false, test: { progress: 0, multiplier, trial }, candidates: [] });
    this.player = player;
    player.start(multiplier);
    this.activeAt = Date.now();
    this.syncScreen();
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
    this.fixes.reset();
    this.coarse = false;
  }

  /** «احذف كل بياناتي»: المشوار الشغال ما ينحفظ ولا يرتفع، والأسئلة اللي تنتظر تنمسح */
  forget() {
    this.passedGo = [];
    this.goWatch.clear();
    tripLog.clear();
    for (const a of this.alerts.splice(0)) if (a.notifId) void dismissNotification(a.notifId);
    this.stop();
  }

  stop() {
    this.stopSource();
    if (this.modes.forceEnd() && this.trip) this.finishTrip();
    this.cands.clear();
    this.lastPos = null;
    keepScreenOn(false);
    this.emit({ source: 'none', mode: 'idle', waitingFix: false, candidates: [], test: null, speed: 0, nearbyCount: 0, position: null, nearbyPlaces: [] });
  }

  // ——— قلب المحرك ———

  private ingest(s: Sample) {
    const fix = this.fixes.check(s);
    this.coarse = fix === 'coarse';
    if (fix === 'coarse' || fix === 'bad') return;
    if (fix === 'moved') this.kin.reset();
    // ساعة الجوال رجعت لورا: كل حساباتنا بوقت «ما جا»، فكان يبقى ساكت لين توصله. نبدأ مشوار جديد
    if (this.lastPos && s.t < this.lastT - CLOCK_BACK_MS) {
      if (this.modes.forceEnd() && this.trip) this.finishTrip();
      this.kin.reset();
      this.cands.clear();
      this.cooldownUntil = undefined;
    }
    const reminders = store.all();
    const { speed, heading } = this.kin.push(s);
    const me = { lat: s.lat, lon: s.lon };
    this.trackGo(me, heading, speed, s.t);
    // اللي تنتظر جواب «رحت له؟» بعد «اذهب» ما تنبه، وإلا يطلع تنبيه عن نفس المحل وأنت عنده.
    // سؤال «وقفت عند…» ما يوقفها: لو كانت إشارة ما نبي تفوتك
    const pg = store.get().pendingGo;
    const waiting = [...(pg ? [pg] : []), ...store.get().asks].filter((a) => !a.stopped).flatMap((a) => a.reminderIds);
    // «رايح لوجهة»: المستخدم اختار محلاته بنفسه، فما ننبه ولا نصرف طلبات (المشوار التجريبي ينبه دايم)
    const planning = store.get().tripMode === 'plan' && this.status.source !== 'test';
    const placeRems = planning ? [] : reminders.filter((r) => r.status === 'active' && r.target && !waiting.includes(r.id) && !isLocked(r));

    if (this.trip && this.lastPos) this.trip.distanceM += distanceM(this.lastPos, me);
    this.lastPos = me;
    this.lastT = s.t;
    this.silentTicks = 0;

    const approaching = [...this.cands.values()].some((c) => c.status === 'pending');
    const step = this.modes.step({ t: s.t, speed, hasPlaceReminders: placeRems.length > 0, approaching, cooldownUntil: this.cooldownUntil });
    if (step.tripStarted) this.beginTrip(s.t, placeRems);
    if (step.tripEnded) this.finishTrip();
    if (this.trip) tripLog.point(s.t, s.lat, s.lon, speed, heading);
    if (speed >= MOVING_MS) {
      this.activeAt = Date.now();
      this.syncScreen();
    }
    if (this.trip) {
      moveSpot(this.trip, me, s.t);
      this.watchStop(me, speed, s.t);
    }
    this.nextAsk();

    // وأنت تسوق (أو في المشوار التجريبي) نطلب مربعات الطريق اللي قدامك لأنواع تذاكيرك، وتوصل مع المواقع الجاية
    if (this.status.source !== 'none') wantPlaces(me, heading, placeRems);
    const places = this.placesFor(placeRems, me);
    if (this.trip) this.setLimit(placeRems, s.t);
    const settings = this.settings();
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
    for (const p of nearby(me, PLACES_RADIUS_M)) {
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

  private setLimit(rems: Reminder[], t: number) {
    const trip = this.trip!;
    trip.limit = alertLimit(store.get().alertLearning, rems.filter(hasPlaces), { now: t, trip, settings: this.settings() });
  }

  /** نبهناه أو رد: نتعلم من المشاوير الحقيقية بس (التجريبي يستخدم اللي تعلمناه وما يعلّم) */
  private learnFrom(reply: Reply, d: { place?: Place; ids: string[]; detourSeconds: number }) {
    if (this.status.source !== 'gps') return;
    const reminders = store.all().filter((r) => d.ids.includes(r.id));
    store.setAlertLearning((l) => noteReply(l, reply, { place: d.place, reminders, far: isFar(l, d.detourSeconds), now: this.engineNow() }));
  }

  private beginTrip(t: number, rems: Reminder[]) {
    // الطلعة اللي قبل خلصت: نحسب ردودها قبل ما نبدأ
    if (this.status.source === 'gps') store.setAlertLearning((l) => settleIfOver(l, store.all(), t));
    this.trip = { id: uid(), startedAt: t, alerts: 0, notified: {}, askedPassed: [], distanceM: 0 };
    this.setLimit(rems, t);
    tripLog.start(this.trip.id, this.status.source === 'test' ? 'test' : 'gps', t, this.settings(), rems.map(unnamed));
    this.cands.clear();
    this.hiddenPlaces.clear();
    this.cooldownUntil = undefined;
  }

  private finishTrip() {
    // وقف لحظة عند المحل ثم كمّل: يمكن أخذ شي، فنسأله الحين
    for (const p of this.passedGo) if (p.brief) this.askAgain(p.ask);
    this.passedGo = [];
    this.nextAsk();
    tripLog.finish(this.lastT);
    this.trip = null;
    this.cands.clear();
    this.hiddenPlaces.clear();
    this.cooldownUntil = undefined;
    this.stopNear = null;
  }

  /**
   * نبهناك عن محل ووقفت جنبه (`STOP_NEAR_M`) مدة `STOP_NEAR_MS`: يمكن دخلته ويمكن إشارة، فما نقرر. نحفظ السؤال
   * «وقفت عنده، جبت شي؟» ويطلع لما يخلص المشوار (`askReady`)، مو وأنت تسوق.
   */
  private watchStop(me: LatLon, speed: number, t: number) {
    const near = speed < MOVING_MS
      ? [...this.cands.values()].find((c) => c.alertedIds?.length && c.alertId && distanceM(me, c.place) <= STOP_NEAR_M)
      : undefined;
    if (!near) { this.stopNear = null; return; }
    if (this.stopNear?.placeId !== near.place.id) { this.stopNear = { placeId: near.place.id, since: t, done: false }; return; }
    if (this.stopNear.done || t - this.stopNear.since < STOP_NEAR_MS) return;
    this.stopNear.done = true;
    const name = near.alertTitle ?? placeTitle(near.place);
    tripLog.event(t, 'stopped', `وقفت عند ${name}، نسألك لما يخلص المشوار`);
    // عندنا سؤال عن نفس الأغراض (ضغط «اذهب» لهالمحل): يكفي واحد
    const pg = store.get().pendingGo;
    if ([...(pg ? [pg] : []), ...store.get().asks].some((a) => a.reminderIds.some((id) => near.alertedIds!.includes(id)))) return;
    store.setAsks([...store.get().asks, { alertId: near.alertId!, place: specificOf(near.place, name), reminderIds: [...near.alertedIds!], at: Date.now(), stopped: true }]);
  }

  /**
   * ضغط «اذهب» وكمّل طريقه بدون ما يوقف عند المحل: أغراضه ترجع تنبه عند اللي بعده، والسؤال ما يطلع لأنه ما دخله.
   * لو لفّ ورجع للمحل ووقف يرجع السؤال. ولو وقف عنده يبقى كل شي مثل ما كان: ساكت لين يجاوب.
   */
  private trackGo(me: LatLon, heading: number | null, speed: number, t: number) {
    const { pendingGo, asks } = store.get();
    const open = [...(pendingGo ? [pendingGo] : []), ...asks].filter((a) => !a.stopped);
    for (const a of open) {
      if (a.stayed) continue;
      let w = this.goWatch.get(a.alertId);
      if (!w) {
        // سؤال محفوظ من قبل والصفحة تحملت من جديد: ما ندري وقف ولا لا، فنسأله
        if (Date.now() - a.at > GO_UNSEEN_MS) { this.setAsk(a, { ...a, stayed: true }); continue; }
        this.goWatch.set(a.alertId, w = newGoWatch());
      }
      const state = watchGo(w, me, heading, speed, t, a.place);
      if (state === 'stayed') this.setAsk(a, { ...a, stayed: true });
      if (state !== 'passed') continue;
      this.setAsk(a, null);
      // من هنا نعدّ وقوفه من جديد: يمكن يلف ويرجع له
      this.passedGo.push({ ask: a, brief: w.still >= GO_BRIEF_MS });
      w.still = 0;
      if (this.trip) onGoPassed(this.trip, a.reminderIds);
      family.release(familyOnly(a.reminderIds));
      tripLog.event(t, 'gone', `تجاوزت ${a.place.name} بدون ما توقف، أغراضه ترجع تنبه`);
    }
    for (const { ask } of [...this.passedGo]) {
      if (open.includes(ask) || watchGo(this.goWatch.get(ask.alertId)!, me, heading, speed, t, ask.place) !== 'stayed') continue;
      this.dropPassed((x) => x === ask);
      this.askAgain(ask);
    }
    const live = [...open, ...this.passedGo.map((p) => p.ask)].map((a) => a.alertId);
    for (const id of this.goWatch.keys()) if (!live.includes(id)) this.goWatch.delete(id);
  }

  /** يرجّع سؤال «حصلت؟» لمحل تجاوزه، للأغراض اللي باقية وما لها سؤال ثاني */
  private askAgain(a: PendingGo) {
    const { pendingGo, asks } = store.get();
    const reminders = store.all();
    const taken = [...(pendingGo ? [pendingGo] : []), ...asks].flatMap((x) => x.reminderIds);
    const ids = a.reminderIds.filter((id) => !taken.includes(id) && reminders.some((r) => r.id === id && r.status === 'active'));
    if (ids.length) store.setAsks([...asks, { ...a, reminderIds: ids, stayed: true }]);
  }

  private dropPassed(match: (a: PendingGo) => boolean) {
    this.passedGo = this.passedGo.filter((p) => !match(p.ask));
  }

  private setAsk(old: PendingGo, next: PendingGo | null) {
    const { pendingGo, asks } = store.get();
    if (pendingGo?.alertId === old.alertId) store.setPendingGo(next);
    else store.setAsks(asks.flatMap((a) => (a.alertId !== old.alertId ? [a] : next ? [next] : [])));
  }

  /** السؤال الجاي بعد ما ينجاوب اللي قبله. الواجهة تعرضه بـ `askReady` */
  private nextAsk() {
    while (!store.get().pendingGo && store.get().asks.length) {
      const [ask, ...rest] = store.get().asks;
      store.setAsks(rest);
      const active = store.all().filter((r) => ask.reminderIds.includes(r.id) && r.status === 'active');
      if (active.length) store.setPendingGo({ ...ask, reminderIds: active.map((r) => r.id) });
    }
  }

  private dropStopAsks(match: (a: PendingGo) => boolean) {
    const { asks } = store.get();
    const kept = asks.filter((a) => !a.stopped || !match(a));
    if (kept.length !== asks.length) store.setAsks(kept);
    const pg = store.get().pendingGo;
    if (pg?.stopped && match(pg)) store.setPendingGo(null);
  }

  // ——— التنبيه عند المرور ———

  private checkPassBy(me: LatLon, heading: number, speed: number, t: number, rems: Reminder[], places: Place[], settings: Settings) {
    const trip = this.trip!;
    const ring = settings.outerRingM;
    const ready: Candidate[] = [];
    /** فيها غرض مستعجل من العائلة: قبل غيرها */
    const rushed: Candidate[] = [];
    const canAlert = rems.filter(hasPlaces);
    const fam = store.get().family;
    const real = Date.now();
    const isRush = (r: Reminder) => asksUrgent(fam, r, real);

    for (const place of places) {
      const matched = rems.filter((r) => placeMatches(r, place));
      if (!matched.length) continue;
      const rel = relativeTo(me, heading, place);
      const reach = matched.some(isRush) ? ring * URGENT_RING : ring;
      let c = this.cands.get(place.id);
      if (!c) {
        if (rel.distance > reach) continue;
        c = { place, status: 'pending', rel, titles: [], watch: { out: false } };
        this.cands.set(place.id, c);
      }
      c.rel = rel;
      c.titles = matched.map((r) => r.title);
      if (c.status === 'alerted') c.closest = Math.min(c.closest ?? Infinity, rel.distance);

      if (c.status !== 'passed' && rel.angle > 100 && rel.distance > 60) {
        this.onPassed(c);
        continue;
      }
      if (rel.distance > ring * 1.6 && c.status === 'passed') { this.cands.delete(place.id); continue; }
      if (rel.distance > reach) continue;
      if (c.status === 'alerted' || (c.status === 'passed' && c.alertId)) continue;
      // «تجاوزته» وهو بعيد يعني الطريق لفّ عنه، وممكن يلف له: يرجع لو صار قدامك وثبت. لين يثبت يبقى على حالته
      const away = c.status === 'passed';
      if (away) c.watch.out = true;

      const block = (status: CandStatus, reason?: SuppressReason, at?: string) => {
        if (away) return;
        c.status = status;
        c.reason = reason;
        c.reasonAt = at;
      };

      const at = tripAt(trip, place);
      const chk = checkReminders(matched, { now: t, trip: at, settings });
      const rush = chk.eligible.some(isRush);
      if (!rush && rel.distance > ring) continue;
      // المستعجل: لفة أطول، وما يمسكه حد المشوار. الهدوء والوقت بين تنبيهين والقرب مثل غيره
      const ctx: GateContext = rush
        ? { now: t, trip: { ...at, alerts: 0, turned: 0 }, settings: { ...settings, maxDetourMin: Math.max(settings.maxDetourMin, URGENT_DETOUR_MIN) } }
        : { now: t, trip: at, settings };
      if (!chk.eligible.length) { block('blocked', chk.excluded[0]?.reason, chk.excluded[0]?.at); continue; }
      // بدون شبكة: تقدير هندسي من البعد الجانبي. المسار الحقيقي يجي مع ربط الخرائط
      const detour = estimateDetourFallback(rel.cross);
      const dg = detourGate(detour.seconds, ctx.settings);
      const ahead = rel.angle <= settings.aheadAngleDeg;
      const inside = steadyInside(c.watch, !dg && (!c.watch.out || ahead), t);
      const pre = preGate({ angle: rel.angle, along: rel.along, speedMs: speed }, ctx) ?? (rush ? null : turnGate(chk.eligible, canAlert, ctx));
      if (pre) { block('blocked', pre); continue; }
      if (!inside) { c.detour = detour; block('rejected', 'detour'); continue; }

      c.detour = detour;
      c.status = 'pending';
      c.reason = undefined;
      c.reasonAt = undefined;
      (rush ? rushed : ready).push({ place, reminders: chk.eligible, detourSeconds: detour.seconds, distance: rel.distance });
    }

    const [best] = rankCandidates(rushed.length ? rushed : ready);
    // يمكن أحد من العائلة سبقه قبل ثواني
    if (!best || (best.reminders.some((r) => r.family) && !family.ready())) return;
    this.firePass(best, me, t, settings, best.reminders.filter(isRush));
  }

  private firePass(best: Candidate, me: LatLon, t: number, settings: Settings, rush: Reminder[]) {
    const trip = this.trip!;
    const c = this.cands.get(best.place.id)!;
    const rems = sortReminders(best.reminders);
    const text = rush.length
      ? urgentAlert(best.place, best.distance, best.detourSeconds, sortReminders(rush), rems.filter((r) => !rush.includes(r)))
      : driveAlert(best.place, best.distance, best.detourSeconds, rems);
    const alertId = uid();
    c.free = rush.length > 0;
    c.spot = c.free ? freeSpot(me, best.place, t) : countAlert(trip, me, best.place, t);
    if (c.free) family.asked(rush.map((r) => r.id));
    trip.lastAlertAt = t;
    // يقصر لو رديت عليه (`respond`)
    trip.nextAlertAt = t + IGNORE_GAP_MS;
    // مربوط بالمحل: لو تجاوزته بدون ما توقف ترجع الأغراض تنبه عند اللي بعده (`onPassed`)
    markAlerted(trip, rems.map((r) => r.id), { id: best.place.id, name: placeTitle(best.place) });
    // سؤال «وقفت عند…» عن نفس الأغراض: التنبيه الجديد يغني عنه
    this.dropStopAsks((a) => a.reminderIds.some((id) => rems.some((r) => r.id === id)));
    this.cooldownUntil = t + 45_000;
    c.status = 'alerted';
    c.alertId = alertId;
    c.alertedIds = rems.map((r) => r.id);
    c.alertTitle = c.free ? placeTitle(best.place) : text.title;
    c.alertCross = c.rel.cross;
    c.closest = c.rel.distance;
    if (!c.free) this.learnFrom('alerted', { place: best.place, ids: c.alertedIds, detourSeconds: best.detourSeconds });
    updateErrands(rems.map((r) => r.id), () => ({ lastNotifiedAt: Date.now() }));

    const why = whyAlertText({ angle: c.rel.angle, detourSeconds: best.detourSeconds, approximate: !!c.detour?.approximate, settings, alertNo: trip.alerts });
    const alert: ActiveAlert = {
      id: alertId, kind: 'pass', ...(c.free ? { urgent: rush.map((r) => r.id) } : rems.every((r) => r.family) ? { label: 'للعائلة' } : {}), title: text.title, distanceText: formatDistance(best.distance), sub: text.sub, place: best.place, reminderIds: rems.map((r) => r.id), createdAt: Date.now(),
    };
    tripLog.alert({
      t, id: alertId, placeId: best.place.id, title: c.alertTitle, items: itemsText(rems.map(unnamed)),
      distance: Math.round(best.distance), detour: best.detourSeconds, why,
    });
    this.pushAlert(alert, text.spoken);
  }

  /**
   * المكان صار وراك أو على جنبك (مريته أو لفّيت): تنبيهه ما عاد له داعي.
   * ما نسأل «تجاوزت المكان؟»: الغرض يبقى وينبهك أول ما تمر فرع ثاني، بطريق الرجعة أو غيره.
   */
  private onPassed(c: CandState) {
    c.status = 'passed';
    // تجاوزت محل نبهناك عنه: أغراضه ترجع تنبه عند اللي بعده (إلا لو تجاوزت محلين لها). وقفت عنده؟ نسألك (`watchStop`)
    if (this.trip && c.alertId) {
      // لفّيت قبل ما توصله وما رديت: ما ينحسب من حد المشوار. قبل `releaseOnPass` عشان الغرض يرجع ينبه
      if (!c.responded && !c.free && turnedBefore(c.alertCross ?? 0, c.closest ?? 0) && onTurnedAway(this.trip, c.alertedIds ?? [], c.spot)) {
        tripLog.event(this.lastT, 'turned', `لفّيت قبل ${placeTitle(c.place)}، تنبيهه ما ينحسب`);
      }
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
    void notify({ alertId: a.id, identifier: a.notifId, title: `${a.label ? `${a.label}: ` : ''}${dots(a.title, a.distanceText)}`, body: a.sub, category: a.kind });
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

    // رد عليه، فما ينحسب من حد المشوار («مو هذا المحل» و«مقفل» في `onWrongPlace`). «أقرب بديل» ما انحسب أصلًا
    if (trip && c?.alertId === alertId && ['go', 'done', 'later'].includes(action)) onAnswered(trip, ids, c.spot);

    // رديت على المحل نفسه: ما نسألك عنه بعدين
    if (action !== 'ignored') this.dropStopAsks((x) => x.alertId === alertId);
    if (isReply(action) && !a.urgent) this.learnFrom(action, { place: a.place, ids, detourSeconds: c?.detour?.seconds ?? 0 });

    switch (action) {
      case 'go':
        if (a.place) {
          // قبل فتح الخرائط: في المتصفح ممكن تنقفل الصفحة، ولما يرجع للتطبيق نسأله «خلصت؟»
          const old = store.get().pendingGo;
          if (old && old.alertId !== alertId) store.setAsks([old, ...store.get().asks]);
          // يروح لمحل ثاني لنفس الأغراض: سؤال اللي تجاوزه ما عاد له داعي
          this.dropPassed((x) => x.reminderIds.some((id) => ids.includes(id)));
          store.setPendingGo({ alertId, place: specificOf(a.place, a.urgent ? placeTitle(a.place) : a.title), reminderIds: ids, at: Date.now() });
          // ينقفل باسمه عند أهله
          family.hold(familyOnly(ids));
          store.flush();
          openInGoogleMaps(a.place);
        }
        break;
      case 'done':
        // «تم» على تنبيه المرور غالبًا من مكان ثاني، فما نحفظ المكان
        updateErrands(ids, () => ({ status: 'done', doneAt: Date.now(), notFoundAt: undefined }));
        break;
      case 'later':
        // «مو بهالمشوار»: الأغراض ما تنبه بأي محل لين ينتهي المشوار
        updateErrands(ids, () => ({ snoozedTripId: this.trip?.id ?? 'none' }));
        family.turnedDown(ids);
        break;
      case 'notHere':
      case 'closed':
        family.turnedDown(ids);
        // «مو هذا المحل» و«المحل مقفل»: هالفرع ما ينبه بهالمشوار. والبلاغ يروح للدعم، والمحل يبقى لين يرد (`closedPlaces.ts`).
        // وفي الحالتين الأغراض تنبه عند غيره
        if (a.place) {
          this.hiddenPlaces.add(a.place.id);
          if (action === 'closed') reportClosed(a.place, this.atPlace(a.place), a.title);
        }
        // «أقرب بديل» ما انحسب من حد المشوار، فما يرجع منه شي
        if (trip && c?.alertId === alertId) onWrongPlace(trip, ids, action === 'closed', this.engineNow(), c.spot);
        else if (trip) ids.forEach((id) => { delete trip.notified[id]; });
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
    const rems = store.all().filter((r) => reminderIds.includes(r.id) && r.status === 'active' && r.target && !isLocked(r));
    const pg = store.get().pendingGo;
    if (!rems.length || this.alerts.length || (pg && !pg.stopped)) return;
    const me = this.lastPos ?? from;
    wantPlaces(me, null, rems);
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
      sub: itemsText(matched), place: best.place, reminderIds: matched.map((r) => r.id), createdAt: Date.now(),
    }, `أقرب بديل: ${title}`, ALT_TTL_MS);
  }

  /**
   * جواب «خلصت؟» بعد «اذهب». اللي تم يتسكّر ومعه المكان؛ واللي ما تم يرجع مثل ما كان بالضبط:
   * ما نستبعد المكان ولا البراند، لأن الغرض ممكن يكون في فرع ثاني أو حتى في نفس الفرع بعدين.
   * found: لكل تذكير، الأغراض اللي حصلها (بنفس نصوص `reminderItems`)
   * closed: لقى المحل مسكّر نهائيًا: بلاغ للدعم (ومعه `note`)، وما ينبه عليه بهالمشوار، وما نكتب «ما حصلته فيه»
   */
  confirmGo(found: Record<string, string[]>, closed = false, note?: string) {
    const p = store.get().pendingGo;
    if (!p) return;
    if (closed) {
      reportClosed({ ...p.place, name: p.place.original ?? p.place.name }, this.atPlace(p.place), p.place.name, note);
      tripLog.event(this.engineNow(), 'closed', `بلّغت إن ${p.place.name} مقفل`);
    }
    const now = Date.now();
    const active = store.all().filter((r) => p.reminderIds.includes(r.id) && r.status === 'active');
    const notDone: string[] = [];
    for (const r of active) {
      const items = reminderItems(r.title);
      const yes = items.filter((i) => found[r.id]?.includes(i));
      const no = items.filter((i) => !found[r.id]?.includes(i));
      if (!no.length) {
        updateErrands([r.id], () => ({ status: 'done', doneAt: now, donePlace: p.place, notFoundAt: undefined }));
        continue;
      }
      notDone.push(r.id);
      // «ما حصلته في بنده» معلومة بس، والتنبيه يبقى بأي فرع
      // سؤال «وقفت عند…» (`stopped`): يمكن كانت إشارة، فما نكتب إنك ما حصلته فيه
      const notFoundAt = closed || p.stopped ? undefined : { place: p.place, at: now };
      if (!yes.length) {
        updateErrands([r.id], () => ({ snoozedTripId: undefined, notFoundAt }));
      } else {
        // حصل بعضها: اللي حصله تذكير منتهي لحاله، والتذكير يبقى بالباقي بس
        addErrand({
          ...r, id: uid(), title: joinItems(yes), status: 'done', doneAt: now, donePlace: p.place,
          notFoundAt: undefined,
        });
        updateErrands([r.id], () => ({ title: joinItems(no), snoozedTripId: undefined, notFoundAt }));
      }
    }
    if (notDone.length) {
      // ما حصله: ينفك لأهله
      if (!p.stopped) family.release(familyOnly(notDone));
      const trip = this.trip;
      if (trip) wantOther(trip, notDone);
      // توه عنده وما حصله: ما ننبهه عن نفس المحل بهالمشوار، يبي اللي بعده
      if (!p.stopped) this.hiddenPlaces.add(p.place.id);
      const c = this.cands.get(p.place.id);
      // قلت ما حصلته فيه: الوقوف عنده ما يسكّت اللي باقي
      if (c) c.alertedIds = c.alertedIds?.filter((id) => !notDone.includes(id));
      if (c?.status === 'alerted' && p.stopped) {
        c.status = 'pending';
        c.alertId = undefined;
        c.responded = false;
      }
    }
    store.setPendingGo(null);
    this.nextAsk();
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

/** الردود اللي نتعلم منها. «طنّش» ما له رد: التنبيه نفسه انحفظ (`alerted`) */
function isReply(action: string): action is Reply {
  return ['go', 'notHere', 'later', 'done', 'closed'].includes(action);
}

/** المعروض اسمه المقروء، والأصلي يبقى معه لو تغيّر */
function specificOf(p: Place, title: string): SpecificPlace {
  const hidden = !!p.name && readableName(p.name) !== p.name.trim();
  return { id: p.id, name: title, lat: p.lat, lon: p.lon, branch: p.branch, ...(hidden ? { original: p.name } : {}) };
}

/** الأماكن الناقصة حول طريقك: الفئات بطلب واحد لكل مربع (الأكثر استخدامًا أول)، وكل براند باسمه لحاله */
function wantPlaces(me: LatLon, heading: number | null, rems: Reminder[]) {
  tilePlaces.want(me, heading, rankCategories(categoriesOf(rems), store.all()));
  brandPlaces.want(me, heading, rems);
}

/** أماكن الفئات وفروع البراندات، والمحل اللي في الاثنين («بنده» بقالة وبراند) مرة وحدة */
function nearby(me: LatLon, radiusM: number): Place[] {
  const byId = new Map(tilePlaces.near(me, radiusM).map((p) => [p.id, p]));
  for (const p of brandPlaces.near(me, radiusM)) {
    const have = byId.get(p.id);
    byId.set(p.id, have ? { ...have, brands: [...new Set([...have.brands, ...p.brands])] } : p);
  }
  return [...byId.values()];
}

/** سجل المشوار (للاختبار) يرتفع لصاحب المشروع: وش كتبوا أهله ما يدخل فيه */
const unnamed = (r: Reminder): Reminder => (r.family ? { ...r, title: 'غرض للعائلة' } : r);

/** ممكن يطلع لها محل. الفئة اللي ما لها محلات (نظارات، سجاد…) ما تنبه، فما نحجز لها دور من التنبيهات */
function hasPlaces(r: Reminder): boolean {
  return r.target?.kind !== 'category' || sourcesOf(r.target.categories).length > 0;
}

/** الفئات اللي نطلبها للتذاكير («خضار» ← بقالة). البراند ما يطلب فئته: أغلب فروع جرير عند Google «إلكترونيات» مو «مكتبة» */
function categoriesOf(rems: Reminder[]): CategoryId[] {
  return sourcesOf(rems.flatMap((r) => (r.target?.kind === 'category' ? r.target.categories : [])));
}

/**
 * أسئلة «رحت له؟» و«جبت شي؟» ما تطلع وأنت تسوق (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): بعد ما يخلص المشوار، أو وأنت واقف عند
 * المحل اللي ضغطت له «اذهب».
 */
export function askReady(st: EngineStatus, p: PendingGo): boolean {
  if (isMoving(st) || (st.waitingFix && !st.gpsError)) return false;
  if (!st.trip) return true;
  return !p.stopped && !!st.position && distanceM(st.position, p.place) <= AT_PLACE_M;
}

export function isMoving(st: EngineStatus): boolean {
  return st.speed >= MOVING_MS;
}

export const engine = new Engine();

/**
 * اللي تحتاجه الشاشة من المحرك بس. المحرك يتحدث مع كل موقع (كل ثانية وهو يسوق)، فلو أخذت حالته كاملة انرسمت الشاشة كلها كل ثانية.
 * `select` يرجّع قيمة عادية أو نفس الكائن، مو كائن جديد (مثل `useStore`).
 */
export function useEngine<T>(select: (st: EngineStatus) => T): T {
  return useSyncExternalStore(engine.subscribe, () => select(engine.getSnapshot()));
}

/** كل شي ومع كل موقع: لأدوات الاختبار بس */
export const useEngineLive = (): EngineStatus => useEngine((st) => st);
