import { distanceM } from './geo';
import { sameShops, sellsCategory } from './placeSource';
import type { AlertSpot, CategoryId, Place, Reminder, Settings, SuppressReason, Trip } from './types';

/**
 * هل المكان يحقق هدف التذكير؟
 * hidden: أماكن قال عنها المستخدم «مو مناسب»؛ تنستبعد إلا لو التذكير باسمها الصريح أو موقعها.
 */
export function placeMatches(r: Reminder, place: Place, hidden?: ReadonlySet<string>): boolean {
  const t = r.target;
  if (!t) return false;
  switch (t.kind) {
    case 'category': return !hidden?.has(place.id) && t.categories.some((c) => sellsCategory(place, c));
    case 'brand': return place.brands.includes(t.brandId) && (t.brandId.startsWith('name:') || !hidden?.has(place.id));
    case 'place': return place.id === t.place.id || distanceM(place, t.place) < 40;
  }
}

export function inQuietHours(s: Settings, now: Date): boolean {
  if (!s.quietEnabled) return false;
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + (m || 0);
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = toMin(s.quietStart);
  const b = toMin(s.quietEnd);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}

export interface GateContext {
  now: number;
  trip: Trip;
  settings: Settings;
}

export interface ReminderCheck {
  eligible: Reminder[];
  /** سبب استبعاد كل تذكير ما انقبل، و`at` اسم المحل اللي يخص السبب (نبهناك عنده، وقفت عنده) */
  excluded: { reminder: Reminder; reason: SuppressReason; at?: string }[];
}

/** شروط على مستوى التذكير نفسه */
export function checkReminders(reminders: Reminder[], ctx: GateContext): ReminderCheck {
  const eligible: Reminder[] = [];
  const excluded: ReminderCheck['excluded'] = [];
  const { trip, now } = ctx;
  for (const r of reminders) {
    if (r.status !== 'active') continue;
    const placeId = trip.notified[r.id];
    if (r.snoozedTripId === trip.id) excluded.push({ reminder: r, reason: 'snoozed' });
    else if (placeId) excluded.push({ reminder: r, reason: 'notified', at: trip.placeNames?.[placeId] });
    else if (trip.gaveUp?.includes(r.id)) excluded.push({ reminder: r, reason: 'passedTwice' });
    else if ((trip.restUntil?.[r.id] ?? 0) > now) excluded.push({ reminder: r, reason: 'refused' });
    else if (r.notBefore && r.notBefore > now) excluded.push({ reminder: r, reason: 'notBefore' });
    else eligible.push(r);
  }
  return { eligible, excluded };
}

// ——— الجوال: التنبيه عن الغرض مربوط بالمحل، مو بالمشوار كله ———

/** نفس الغرض ينبه بالكثير مرتين بالمشوار: تجاوزت محلين له بدون ما توقف = ما تبيه بهالمشوار */
export const MAX_ITEM_ALERTS = 2;
/**
 * وقفت في هالمسافة من المحل اللي نبهناك عنه هالمدة: يمكن دخلته ويمكن إشارة، فما نقرر. أول ما تتحرك نسألك «جبت شي؟»،
 * واللي ما تعلّم عليه يبقى ينبه
 */
export const STOP_NEAR_M = 100;
export const STOP_NEAR_MS = 90_000;

// ——— محلات جنب بعض وما رد عليها ———

type Point = { lat: number; lon: number };

/**
 * نفس المكان: ما بعد عن آخر تنبيه، أو المحل جنب أول محل، بهالمسافة. من مشاويره المسجلة: بين تنبيهين (٤٥ ث) يمشي ٧٠٠ م بالسير العادي،
 * و٣٨٠ م أو أقل بالبطيء، وحول كل محل بـ٥٠٠ م حوالي ٨ محلات ثانية.
 */
export const SPOT_M = 500;
/** قطع هالمسافة بأكثر من كذا (أبطأ من ١٥ كم/س): باقي بنفس الزحمة مهما طالت */
export const JAM_MS = 2 * 60_000;

/** مع كل موقع: طلع من مكان التنبيهات، ولا باقي بزحمته؟ */
export function moveSpot(trip: Trip, me: Point, t: number): void {
  const s = trip.spot;
  if (!s || s.left || distanceM(s.me, me) <= SPOT_M) return;
  if (t - s.at <= JAM_MS) s.left = true;
  else { s.me = me; s.at = t; }
}

/**
 * المشوار مثل ما ينحسب لمحل `place`. وهو بالمكان نفسه كل تنبيه ينحسب مثل ما هو، فالزحمة ما يزيد إزعاجها. طلع منه: اللي ما رد عليها
 * هناك تنحسب واحد، من حد المشوار وعلى كل غرض. السبب (صاحب المشروع ٣١ ديسمبر ٢٠٢٦): «ممكن تكون الإشعارات ورا بعض، بطريق زحمة
 * والأغراض جنب بعض… وانت طنشتها»، والحد يخلص بشارع واحد.
 */
export function tripAt(trip: Trip, place: Point): Trip {
  const s = trip.spot;
  if (!s?.left || distanceM(s.place, place) <= SPOT_M) return trip;
  const itemAlerts = { ...trip.itemAlerts };
  for (const [id, n] of Object.entries(s.items)) if (n > 1) itemAlerts[id] = Math.max(1, (itemAlerts[id] ?? 0) - (n - 1));
  return {
    ...trip,
    alerts: Math.max(0, trip.alerts - Math.max(0, s.alerts - 1)),
    itemAlerts,
    gaveUp: trip.gaveUp?.filter((id) => !(s.items[id] > 1) || itemAlerts[id] >= MAX_ITEM_ALERTS),
    spot: undefined,
  };
}

/** تنبيه جديد: ينضاف لمكانه، أو يبدأ مكان جديد. يرجع المكان، عشان لو رد عليه يطلع منه (`uncount`) */
export function countAlert(trip: Trip, me: Point, place: Point, t: number): AlertSpot {
  Object.assign(trip, tripAt(trip, place));
  const s = (trip.spot ??= { me, at: t, place: { lat: place.lat, lon: place.lon }, alerts: 0, items: {} });
  Object.assign(s, { me, at: t, left: false });
  trip.alerts += 1;
  s.alerts += 1;
  return s;
}

/** تنبيه مستعجل من العائلة: ما ينحسب من حد المشوار، فمكانه لحاله والرد عليه ما يرجّع شي (`uncount`) */
export const freeSpot = (me: Point, place: Point, t: number): AlertSpot => ({ me, at: t, place: { lat: place.lat, lon: place.lon }, alerts: Infinity, items: {} });

/** تنبيه ما عاد ينحسب من حد المشوار. مكان طلع منه انحسب واحد، فما يرجع شي إلا مع آخر تنبيه فيه */
function uncount(trip: Trip, spot: AlertSpot | undefined): void {
  if (spot) spot.alerts = Math.max(0, spot.alerts - 1);
  if (!spot || spot === trip.spot || !spot.alerts) trip.alerts = Math.max(0, trip.alerts - 1);
  if (spot && spot === trip.spot && !spot.alerts) trip.spot = undefined;
}

/** نبهناك عن هالتذاكير عند هالمحل */
export function markAlerted(trip: Trip, reminderIds: string[], place: { id: string; name: string }): void {
  trip.itemAlerts ??= {};
  trip.placeNames ??= {};
  trip.placeNames[place.id] = place.name;
  for (const id of reminderIds) {
    trip.notified[id] = place.id;
    trip.itemAlerts[id] = (trip.itemAlerts[id] ?? 0) + 1;
    if (trip.spot) trip.spot.items[id] = (trip.spot.items[id] ?? 0) + 1;
  }
  trip.wantsOther = trip.wantsOther?.filter((id) => !reminderIds.includes(id));
}

/**
 * رديت على التنبيه بأي زر: ما كان إزعاج، فما ينحسب من حد المشوار. الحد للي ما رديت عليها.
 * السبب (سواقة ٣١ ديسمبر ٢٠٢٦): بقالة وصيدليتين راح لهم كلهم، وتوأم القهوة الرابع، والفرع الثاني سكت لأن الحد خلص.
 */
export function onAnswered(trip: Trip, reminderIds: string[], spot?: AlertSpot): void {
  uncount(trip, spot);
  if (spot) for (const id of reminderIds) delete spot.items[id];
}

/** رفضت كم محل لنفس الغرض: أول رفض ينبه للي بعده على طول. من الثاني نريّحك دقيقتين، ثم أربع… وما نسكت عنه */
export const REFUSED_REST_MS = 2 * 60_000;

/**
 * رد «مو هذا المحل» أو «المحل مقفل»: ما ينحسب من حد المشوار ولا على الغرض، وأغراضه تنبه عند اللي بعده مهما رفضت
 * (صاحب المشروع ٣١ ديسمبر ٢٠٢٦: رفض فرع يعني نبهني عن الثاني، ببراند أو بدونه. كنا نسكت بعد رفضين).
 */
export function onWrongPlace(trip: Trip, reminderIds: string[], closed: boolean, now: number, spot?: AlertSpot): void {
  onAnswered(trip, reminderIds, spot);
  wantOther(trip, reminderIds);
  if (closed) return;
  trip.refused ??= {};
  trip.restUntil ??= {};
  for (const id of reminderIds) {
    const n = (trip.refused[id] = (trip.refused[id] ?? 0) + 1);
    if (n > 1) trip.restUntil[id] = now + (n - 1) * REFUSED_REST_MS;
  }
}

/** يبي الغرض من غير هالمحل: رفضه، أو وصل له وما حصله. المحل الجاي ينبه وما ينحسب تكرار (`turnGate`) */
export function wantOther(trip: Trip, reminderIds: string[]): void {
  const list = (trip.wantsOther ??= []);
  for (const id of reminderIds) {
    delete trip.notified[id];
    if (trip.itemAlerts?.[id]) trip.itemAlerts[id] -= 1;
    if (!list.includes(id)) list.push(id);
  }
  trip.gaveUp = trip.gaveUp?.filter((id) => !reminderIds.includes(id));
}

/** أكثر شي تنبيهات ما رديت عليها بمشوار واحد، مهما تعلمنا (`alertLimit`) ومهما لفّيت قبل محلات (`onTurnedAway`) */
export const MAX_ALERTS = 6;
/** كم مرة نرجّع لك التنبيه بالمشوار لأنك لفّيت قبل المحل. ومرة وحدة لكل غرض، فما ينبه عن نفسه أكثر من ثلاث */
export const MAX_TURNED = 2;
/** أقرب نقطة وصلتها أبعد من بُعد المحل عن طريقك بهالمسافة = ما وصلته، لفّيت قبله */
const TURNED_M = 150;

/**
 * لفّيت قبل ما توصل المحل، أو مريت من عنده؟ `cross`: بُعده عن خط سيرك وقت التنبيه، فلو كملت على طريقك كان هذا أقرب شي.
 * `closest`: أقرب مسافة وصلتها فعلًا بعد التنبيه.
 */
export function turnedBefore(cross: number, closest: number): boolean {
  return closest >= Math.abs(cross) + TURNED_M;
}

/**
 * لفّيت قبل المحل: طريقك ما كان عليه أصلًا، فالتنبيه ما ينحسب من حد المشوار ولا على الغرض.
 * السبب (مشوار ٢٨ ديسمبر ٢٠٢٦): تنبيه عن صيدلية لفّيت قبلها أخذ الدور، وسكتنا بعدها عن أربع صيدليات على الطريق.
 */
export function onTurnedAway(trip: Trip, reminderIds: string[], spot?: AlertSpot): boolean {
  const used = (trip.turnedItems ??= []);
  const ids = reminderIds.filter((id) => !used.includes(id));
  if (!ids.length || (trip.turned ?? 0) >= MAX_TURNED) return false;
  trip.turned = (trip.turned ?? 0) + 1;
  // غرض نبه أكثر من مرة بمكان طلع منه انحسب مرة وحدة، فما يرجع إلا مع آخر وحدة
  const left = spot && spot !== trip.spot;
  uncount(trip, spot);
  used.push(...ids);
  for (const id of ids) {
    if (spot?.items[id]) spot.items[id] -= 1;
    if (trip.itemAlerts?.[id] && !(left && spot.items[id])) trip.itemAlerts[id] -= 1;
  }
  return true;
}

/** كم تنبيه باقي بهالمشوار */
function alertsLeft({ trip, settings }: GateContext): number {
  return Math.min(settings.maxAlertsPerTrip, MAX_ALERTS - (trip.turned ?? 0)) - trip.alerts;
}

/**
 * ضغط «اذهب» وتجاوز المحل بدون ما يوقف: يبي الغرض، فالمحل الجاي ينبه عنه وما ينحسب تكرار (`turnGate`). مرتين لنفس الغرض (`MAX_ITEM_ALERTS`) = نسكت عنه لين ينتهي المشوار.
 */
export function onGoPassed(trip: Trip, reminderIds: string[]): void {
  for (const id of reminderIds) {
    delete trip.notified[id];
    const list = (trip.itemAlerts?.[id] ?? 0) >= MAX_ITEM_ALERTS ? (trip.gaveUp ??= []) : (trip.wantsOther ??= []);
    if (!list.includes(id)) list.push(id);
  }
}

/** كم تنبيه تحتاج هالتذاكير بالقليل: واحد لكل نوع محل. الغرض اللي ينفع لفئتين ما ياخذ دور لو وحدة منهم لها دور */
export function turnsNeeded(rems: Reminder[]): number {
  const single = new Set<CategoryId>();
  const keys = new Set<string>();
  // «خضار» و«بقالة» نفس المحل: دور واحد
  const shops: CategoryId[][] = [];
  for (const { target: t } of rems) {
    if (t?.kind === 'brand') keys.add(`b:${t.brandId}`);
    else if (t?.kind === 'place') keys.add(`p:${t.place.id}`);
    else if (t?.kind === 'category') shops.push(sameShops(t.categories));
  }
  for (const s of shops) if (s.length === 1) single.add(s[0]);
  for (const s of shops) if (s.length > 1 && !s.some((c) => single.has(c))) keys.add([...s].sort().join('+'));
  return keys.size + single.size;
}

/**
 * الدور لكل نوع محل: ما نعيد تنبيه ما رديت عليه لنفس الأغراض إلا لو بقى من حد المشوار تنبيه لكل نوع ما نبهناك عنه.
 * السبب (مشوار ٢٤ ديسمبر ٢٠٢٦): المحطة ثم البقالة مرتين أخذوا الثلاثة، والبنادول ما جاه دور وقدامه ١٥ صيدلية.
 * `eligible`: تذاكير المحل اللي تقدر تنبه. `all`: كل التذاكير اللي ممكن يطلع لها محل بهالمشوار.
 */
export function turnGate(eligible: Reminder[], all: Reminder[], ctx: GateContext): SuppressReason | null {
  const { trip } = ctx;
  if (eligible.some((r) => needsTurn(trip, r))) return null;
  return alertsLeft(ctx) <= pendingTurns(all, ctx) ? 'turn' : null;
}

/** ما نبهناك عنه للحين، أو تبيه من غير المحل اللي نبهناك عنه (`wantOther`) */
function needsTurn(trip: Trip, r: Reminder): boolean {
  return !trip.itemAlerts?.[r.id] || !!trip.wantsOther?.includes(r.id);
}

/** كم نوع محل ينتظر دوره بهالمشوار */
export function pendingTurns(all: Reminder[], ctx: GateContext): number {
  return turnsNeeded(checkReminders(all, ctx).eligible.filter((r) => needsTurn(ctx.trip, r)));
}

/**
 * تجاوزت المحل اللي نبهناك عنه: أغراضه ترجع تنبه عند المحل اللي بعده، إلا اللي نبهناك عنها `MAX_ITEM_ALERTS` مرات
 * فنسكت عنها لين ينتهي المشوار. يرجع التذاكير اللي رجعت.
 */
export function releaseOnPass(trip: Trip, placeId: string): string[] {
  const released: string[] = [];
  for (const [id, p] of Object.entries(trip.notified)) {
    if (p !== placeId) continue;
    delete trip.notified[id];
    if ((trip.itemAlerts?.[id] ?? 0) >= MAX_ITEM_ALERTS) (trip.gaveUp ??= []).push(id);
    else released.push(id);
  }
  return released;
}

export interface PreGateInput {
  angle: number;
  along: number;
  speedMs: number;
}

/**
 * البوابة قبل طلب المسار (رخيصة): الاتجاه، الميزانية، التهدئة، ساعات الهدوء.
 * ترجع null لو كل شيء تمام.
 */
export function preGate(input: PreGateInput, ctx: GateContext): SuppressReason | null {
  const { settings: s, trip, now } = ctx;
  if (input.angle > s.aheadAngleDeg) return 'behind';
  // أقل من ~٨ ثواني للمكان: ما فيه وقت تتصرف بأمان
  if (input.along < Math.max(150, input.speedMs * 8)) return 'late';
  if (alertsLeft(ctx) <= 0) return 'budget';
  const gapOver = trip.nextAlertAt !== undefined
    ? now >= trip.nextAlertAt
    : !trip.lastAlertAt || now - trip.lastAlertAt >= s.cooldownMin * 60_000;
  if (!gapOver) return 'cooldown';
  if (inQuietHours(s, new Date(now))) return 'quiet';
  return null;
}

/** بعد ما ترد على تنبيه (أي زر): أقل وقت قبل اللي بعده، عشان ما يجيك تنبيهين فوق بعض */
export const REPLY_GAP_MS = 20_000;
/**
 * بعد تنبيه ما رديت عليه: ننتظر أكثر شوي، بس مو كثير: برا المدن الكبيرة ٣ دقايق (كانت كذا) تفوّت كيلوات ومحلات البلد كلها.
 * الإزعاج يحميه حد التنبيهات بالمشوار و`MAX_ITEM_ALERTS`
 */
export const IGNORE_GAP_MS = 45_000;

export function detourGate(detourSeconds: number, s: Settings): SuppressReason | null {
  return detourSeconds > s.maxDetourMin * 60 ? 'detour' : null;
}

export interface Candidate {
  place: Place;
  reminders: Reminder[];
  detourSeconds: number;
  distance: number;
}

/** الترتيب: الأقرب موعدًا نهائيًا، ثم الأرخص تحويلة، ثم الأقرب مسافة */
export function rankCandidates(cands: Candidate[]): Candidate[] {
  const deadline = (c: Candidate) => Math.min(...c.reminders.map((r) => r.deadline ?? Infinity));
  return [...cands].sort((a, b) =>
    deadline(a) - deadline(b) || a.detourSeconds - b.detourSeconds || a.distance - b.distance);
}

/** الترتيب داخل التنبيه نفسه */
export function sortReminders(rs: Reminder[]): Reminder[] {
  return [...rs].sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || a.createdAt - b.createdAt);
}
