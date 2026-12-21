import { distanceM } from './geo';
import type { Place, Reminder, Settings, SuppressReason, Trip } from './types';

/**
 * هل المكان يحقق هدف التذكير؟
 * hidden: أماكن قال عنها المستخدم «مو مناسب»؛ تنستبعد إلا لو التذكير باسمها الصريح أو موقعها.
 */
export function placeMatches(r: Reminder, place: Place, hidden?: ReadonlySet<string>): boolean {
  const t = r.target;
  if (!t) return false;
  switch (t.kind) {
    case 'category': return !hidden?.has(place.id) && t.categories.some((c) => place.categories.includes(c));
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

/** نبهناك عن هالتذاكير عند هالمحل */
export function markAlerted(trip: Trip, reminderIds: string[], place: { id: string; name: string }): void {
  trip.itemAlerts ??= {};
  trip.placeNames ??= {};
  trip.placeNames[place.id] = place.name;
  for (const id of reminderIds) {
    trip.notified[id] = place.id;
    trip.itemAlerts[id] = (trip.itemAlerts[id] ?? 0) + 1;
  }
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
  if (trip.alerts >= s.maxAlertsPerTrip) return 'budget';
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
