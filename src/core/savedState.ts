import { NO_LEARNING, learningFromSettings, type AlertLearning } from './alertLearning';
import type { Learned } from './learned';
import { DEFAULT_SETTINGS, type CategoryId, type Reminder, type Settings, type SpecificPlace, type Target } from './types';

/**
 * تنظيف المحفوظ في الجوال قبل ما يدخل التطبيق: عنصر واحد خربان (نسخة قديمة، حفظ ما كمل) كان يفتح التطبيق على شاشة فاضية أو يضيّع
 * القائمة كلها. نشيل الخربان لحاله ونكمل بالباقي، والتذكير اللي عنوانه سليم ومحله خربان يبقى بدون محل.
 */

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** محفوظ المحلات [[مفتاح، {at، places}]]: محل خربان واحد كان يوقف التنبيهات كلها لين تنتهي مدة الحفظ */
export function savedEntries<T extends { at: number; places: { id: string; lat: number; lon: number }[] }>(v: unknown): [string, T][] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is [string, T] => {
    if (!Array.isArray(x) || typeof x[0] !== 'string' || !isObj(x[1])) return false;
    const { at, places } = x[1];
    return num(at) !== undefined && Array.isArray(places) && places.every((p) => isObj(p) && !!str(p.id) && typeof p.name === 'string' && num(p.lat) !== undefined && num(p.lon) !== undefined);
  });
}

export function savedPlace(v: unknown): SpecificPlace | undefined {
  if (!isObj(v)) return undefined;
  const id = str(v.id);
  const lat = num(v.lat);
  const lon = num(v.lon);
  if (!id || lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { ...(v as unknown as SpecificPlace), id, lat, lon, name: str(v.name) ?? 'المكان' };
}

/** `known`: الفئات اللي يعرفها التطبيق. فئة انشالت من نسخة قديمة تنشال من التذكير بس */
export function savedTarget(v: unknown, known: (c: string) => boolean): Target | null {
  if (!isObj(v)) return null;
  if (v.kind === 'category' && Array.isArray(v.categories)) {
    const categories = v.categories.filter((c): c is CategoryId => typeof c === 'string' && known(c));
    return categories.length ? { kind: 'category', categories } : null;
  }
  if (v.kind === 'brand') {
    const brandId = str(v.brandId);
    if (!brandId) return null;
    const label = str(v.label) ?? brandId.replace(/^name:/, '');
    const keys = Array.isArray(v.keys) ? v.keys.filter((k): k is string => typeof k === 'string') : [];
    return { kind: 'brand', brandId, label, ...(keys.length ? { keys } : {}) };
  }
  if (v.kind === 'place') {
    const place = savedPlace(v.place);
    return place ? { kind: 'place', place } : null;
  }
  return null;
}

const PRIORITIES: unknown[] = ['high', 'normal', 'low'];
const REMIND: unknown[] = ['hour', 'hours3', 'day', 'morning', 'eve', 'none'];
const TRIGGERS: unknown[] = ['pass', 'arrive', 'time'];

/** بدون عنوان ولا كلام أصلي = ما نقدر نعرف وش هو، فينشال. غيره يبقى والخربان من حقوله يرجع للافتراضي */
export function savedReminders(v: unknown, known: (c: string) => boolean, newId: () => string, now: number): Reminder[] {
  if (!Array.isArray(v)) return [];
  const ids = new Set<string>();
  const out: Reminder[] = [];
  for (const r of v) {
    if (!isObj(r)) continue;
    const title = str(r.title) ?? str(r.raw);
    if (!title) continue;
    let id = str(r.id) ?? newId();
    while (ids.has(id)) id = newId();
    ids.add(id);
    const notFound = isObj(r.notFoundAt) ? savedPlace(r.notFoundAt.place) : undefined;
    out.push({
      ...(r as unknown as Reminder),
      id, title,
      raw: str(r.raw),
      target: savedTarget(r.target, known),
      trigger: TRIGGERS.includes(r.trigger) ? (r.trigger as Reminder['trigger']) : 'pass',
      status: r.status === 'done' ? 'done' : 'active',
      createdAt: num(r.createdAt) ?? now,
      priority: PRIORITIES.includes(r.priority) ? (r.priority as Reminder['priority']) : undefined,
      remindBefore: REMIND.includes(r.remindBefore) ? (r.remindBefore as Reminder['remindBefore']) : undefined,
      at: num(r.at),
      notBefore: num(r.notBefore),
      deadline: num(r.deadline),
      doneAt: num(r.doneAt) ?? (r.status === 'done' && num(r.expiredAt) === undefined ? num(r.createdAt) ?? now : undefined),
      expiredAt: num(r.expiredAt),
      snoozedUntil: num(r.snoozedUntil),
      lastNotifiedAt: num(r.lastNotifiedAt),
      donePlace: savedPlace(r.donePlace),
      notFoundAt: notFound && { place: notFound, at: num((r.notFoundAt as Obj).at) ?? now },
    });
  }
  return out;
}

const clock = (v: unknown, or: string) => (typeof v === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(v) ? v : or);
const flag = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or);

export function savedSettings(v: unknown): Settings {
  const s = isObj(v) ? v : {};
  const d = DEFAULT_SETTINGS;
  return {
    ...d,
    cooldownMin: num(s.cooldownMin) ?? d.cooldownMin,
    arriveRadiusM: num(s.arriveRadiusM) ?? d.arriveRadiusM,
    quietEnabled: flag(s.quietEnabled, d.quietEnabled),
    quietStart: clock(s.quietStart, d.quietStart),
    quietEnd: clock(s.quietEnd, d.quietEnd),
    mapsApp: (['auto', 'google', 'apple', 'waze'] as unknown[]).includes(s.mapsApp) ? (s.mapsApp as Settings['mapsApp']) : d.mapsApp,
    speak: flag(s.speak, d.speak),
    sound: flag(s.sound, d.sound),
  };
}

export function savedLearned(v: unknown, known: (c: string) => boolean): Learned {
  const out: Learned = {};
  if (!isObj(v)) return out;
  for (const [key, l] of Object.entries(v)) {
    if (!isObj(l)) continue;
    const item = str(l.item);
    const target = savedTarget(l.target, known);
    if (item && target) out[key] = { item, target, at: num(l.at) ?? 0, ...(l.named === true ? { named: true as const } : {}) };
  }
  return out;
}

/** `settings`: المحفوظة قبل ما يبدأ التعلم، فيها اختيارات المستخدم القديمة */
export function savedLearning(v: unknown, settings: unknown): AlertLearning {
  if (!isObj(v)) return learningFromSettings(isObj(settings) ? (settings as Partial<Settings>) : undefined);
  const open = isObj(v.open) && num(v.open.at) !== undefined && isObj(v.open.types)
    && Object.values(v.open.types).every((t) => isObj(t) && Array.isArray(t.ids) && num(t.since) !== undefined)
    ? (v.open as unknown as AlertLearning['open']) : null;
  return { ...NO_LEARNING, count: num(v.count) ?? 0, delay: num(v.delay) ?? 0, open };
}

/** سؤال «خلصت؟» المحفوظ: لازم له محل وتذاكير */
export function savedAsk<T extends { alertId: string; place: SpecificPlace; reminderIds: string[]; at: number; stopped?: boolean; stayed?: boolean }>(v: unknown, now: number): T | null {
  if (!isObj(v) || !Array.isArray(v.reminderIds)) return null;
  const place = savedPlace(v.place);
  const reminderIds = v.reminderIds.filter((id): id is string => typeof id === 'string');
  if (!place || !reminderIds.length) return null;
  return { alertId: str(v.alertId) ?? place.id, place, reminderIds, at: num(v.at) ?? now, ...(v.stopped === true ? { stopped: true } : {}), ...(v.stayed === true ? { stayed: true } : {}) } as T;
}
