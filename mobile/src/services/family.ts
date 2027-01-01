import { useSyncExternalStore } from 'react';
import { AppState as Phone } from 'react-native';
import { familyErrands, familyNews, HOLD_LATE_MS, isUrgent, NO_FAMILY, readFamily, settle, sharedTarget, type Family, type FamilyMark, type FamilyOp } from '../../../src/core/family';
import { itemsText } from '../../../src/core/compose';
import { isCategory } from '../../../src/core/lexicon';
import type { Reminder, Target } from '../../../src/core/types';
import { store } from '../state/store';
import type { asUser } from './account';
import { call, REFUSED, send } from './familyServer';

/**
 * مذكرة العائلة في الجوال: كل شي يسويه يبان عنده على طول وينكتب في `ops`، ثم يرتفع بالترتيب. بدون نت يبقى لين يرجع.
 * نسأل السيرفر كل `POLL_MS` والتطبيق قدامه بس، وكل `LIVE_MS` و«العائلة» نفسها قدامه: الغرض الجديد يبان خلال ثانيتين.
 * **نفس المدة وهو يسوق وهو واقف**: لو أسرعنا وهو يسوق صار السيرفر يعرف مين يسوق الحين. السرعة من الشاشة المفتوحة بس.
 * الطلبات هنا الغرض بس: وين هو ووين راح ما ينذكر أبد.
 */
const POLL_MS = 15_000;
/** بعد كل رد بهالمدة نسأل من جديد. السؤال اللي ما فيه جديد رده صغير وما يرسم الشاشة */
const LIVE_MS = 1_500;
/** ما تغيّر شي هالمدة والشاشة مفتوحة: نرجع لـ`POLL_MS`. جوال منسي على «العائلة» ما يصرف بطارية ولا نت */
const LIVE_FOR_MS = 5 * 60_000;
/** تنبيه عن غرض للعائلة: لازم نسختنا أجدد من كذا، يمكن أحد سبقه */
const FRESH_MS = 5_000;
/** وننتظر السيرفر كذا بالكثير، ثم ننبه باللي عندنا (بدون نت) */
const WAIT_MS = 3_000;

let user: typeof asUser | null = null;
let running: Promise<boolean> | null = null;
let again = false;
let syncedAt = 0;
let askedAt = 0;
/** «العائلة» قدامه الحين، وآخر مرة تغيّر فيها شي */
let watched = false;
let stirredAt = 0;
let liveTimer: ReturnType<typeof setTimeout> | undefined;

// ——— رسالة لحظية: «انجاب بنادول: فهد» ———
export interface Notice { text: string; at: number }
let notice: Notice | null = null;
const listeners = new Set<() => void>();
function say(text: string | null) {
  notice = text ? { text, at: Date.now() } : null;
  listeners.forEach((l) => l());
}
export const useFamilyNotice = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => notice);
export const hideFamilyNotice = () => say(null);

/** اللي رايح يجيبها الحين (ضغط «اذهب» وما جاوب) */
const going = () => {
  const { pendingGo, asks } = store.get();
  return [...(pendingGo ? [pendingGo] : []), ...asks].filter((a) => !a.stopped).flatMap((a) => a.reminderIds);
};

/** ما عاد عليه: السؤال عنها ينشال */
function stopGoing(ids: string[]) {
  const { pendingGo, asks } = store.get();
  if (![...(pendingGo ? [pendingGo] : []), ...asks].some((a) => a.reminderIds.some((id) => ids.includes(id)))) return;
  const left = <T extends { reminderIds: string[] }>(a: T): T[] => {
    const reminderIds = a.reminderIds.filter((id) => !ids.includes(id));
    return reminderIds.length ? [{ ...a, reminderIds }] : [];
  };
  store.set((s) => ({ ...s, pendingGo: s.pendingGo && (left(s.pendingGo)[0] ?? null), asks: s.asks.flatMap(left) }));
}

/** يرفع اللي ينتظر ثم يجيب القائمة. `true` = وصلنا السيرفر */
async function round(): Promise<boolean> {
  const who = user?.who();
  if (!user || !who) return false;
  const same = () => user?.who() === who;
  const lost: string[] = [];
  const added: string[] = [];
  for (const op of store.get().family.ops) {
    if (op.k === 'hold' && Date.now() - op.at > HOLD_LATE_MS) { store.setFamily((f) => settle(f, op, [])); continue; }
    const r = await user.ask((s) => send(s, op));
    if (!same()) return false;
    if (!r.ok) return false;
    const won = op.k === 'hold' && Array.isArray(r.value) ? (r.value as string[]) : undefined;
    if (op.k === 'save' && op.isNew) added.push(op.id);
    if (won && op.k === 'hold') lost.push(...op.ids.filter((id) => !won.includes(id)));
    store.setFamily((f) => (r.value === REFUSED ? { ...f, ops: f.ops.filter((x) => x !== op), tag: '' } : settle(f, op, won)));
  }
  const r = await user.ask((s) => call(s, 'list', { p_tag: store.get().family.tag }));
  if (!same() || !r.ok) return false;
  syncedAt = Date.now();
  const old = store.get().family;
  const next = readFamily(r.value, old, isCategory, syncedAt);
  if (!next) return true;
  stirredAt = syncedAt;
  const was = familyErrands(old);
  const now = familyErrands(next);
  const news = familyNews(was, now, going());
  store.setFamily(() => next);
  if (old.state === 'in' && next.state === 'none') { stopGoing(was.map((x) => x.id)); say('ما عدت في مذكرة العائلة.'); return true; }
  if (old.state === 'wait' && next.state === 'none') say('ما انقبل طلبك.');
  // ضغطوا «اذهب» سوا وسبقه غيره
  const taken = now.filter((x) => lost.includes(x.id) && x.family?.held === 'other' && going().includes(x.id));
  if (taken.length) say(`${itemsText(taken)} فيه من يجيبه${taken[0].family?.holder ? `: ${taken[0].family.holder}` : ''}`);
  if (news) say(news);
  // السيرفر ما قبله (٢٠٠ غرض بالكثير): ما يختفي بدون ما يدري
  const refused = was.filter((x) => added.includes(x.id) && !now.some((y) => y.id === x.id));
  if (refused.length) say(`ما انضاف ${itemsText(refused)}. القائمة مليانة`);
  const active = new Set(now.filter((x) => x.status === 'active').map((x) => x.id));
  stopGoing([...was.map((x) => x.id).filter((id) => !active.has(id)), ...taken.map((x) => x.id)]);
  return true;
}

function sync(): Promise<boolean> {
  if (running) { again = true; return running; }
  running = round().catch(() => false).then((ok) => {
    running = null;
    if (again) { again = false; return sync(); }
    // ما وصلنا السيرفر: ننتظر دور `POLL_MS`، ما نلح عليه
    if (ok) live();
    return ok;
  });
  return running;
}

const visible = () => Phone.currentState !== 'background' && (typeof document === 'undefined' || document.visibilityState !== 'hidden');

const canAsk = () => visible() && !!user?.who() && store.get().family.state !== 'none';

/** السؤال الجاي بسرعة، لو «العائلة» قدامه. الرد يجدول اللي بعده، فما يتراكم على نت بطيء */
function live() {
  clearTimeout(liveTimer);
  if (!watched || Date.now() - stirredAt > LIVE_FOR_MS) return;
  liveTimer = setTimeout(() => { if (watched && canAsk()) void sync(); }, LIVE_MS);
}

/** يصير عنده على طول، ويرتفع */
function push(op: FamilyOp) {
  if (op.k !== 'save' && !op.ids.length) return;
  stirredAt = Date.now();
  store.setFamily((f) => (f.state === 'in' ? { ...f, ops: [...f.ops, op] } : f));
  void sync();
}

const mark = (ids: string[], patch: FamilyMark) => ids.length > 0 && store.setFamily((f) => ({
  ...f, marks: { ...f.marks, ...Object.fromEntries(ids.map((id) => [id, { ...f.marks[id], ...patch }])) },
}));

export type Joined = 'ok' | 'wrong' | 'wait' | 'full' | 'have' | 'down';

/** طلب واحد ثم القائمة من جديد */
async function once(name: string, args?: Record<string, unknown>): Promise<unknown> {
  if (!user) return undefined;
  const who = user.who();
  const r = await user.ask((s) => call(s, name, args));
  if (user.who() !== who || !r.ok) return undefined;
  store.setFamily((f) => ({ ...f, tag: '' }));
  await sync();
  return r.value === REFUSED ? undefined : r.value ?? null;
}

const keepCode = (text: unknown): boolean => {
  if (typeof text !== 'string') return false;
  store.setFamily((f) => ({ ...f, codeLive: true, code: { text, until: Date.now() + 24 * 60 * 60_000 } }));
  return true;
};

export const family = {
  start(u: typeof asUser) {
    if (user) return;
    user = u;
    const poll = () => { if (canAsk()) void sync(); };
    setInterval(poll, POLL_MS);
    Phone.addEventListener('change', (st) => { if (st === 'active') { stirredAt = Date.now(); poll(); } });
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', poll);
    void sync();
  },
  sync,
  /** «العائلة» انفتحت قدامه أو راح عنها */
  watch(on: boolean) {
    watched = on;
    if (!on) { clearTimeout(liveTimer); return; }
    stirredAt = Date.now();
    void sync();
  },

  /** قبل ما ننبه عن غرض للعائلة: نتأكد إنه باقي. `false` = انتظر الموقع الجاي */
  ready(): boolean {
    const now = Date.now();
    if (!user?.who() || now - syncedAt < FRESH_MS) return true;
    if (now - askedAt > POLL_MS) { askedAt = now; void sync(); return false; }
    return now - askedAt >= WAIT_MS;
  },

  add(e: { id: string; title: string; target: Target; deadline?: number; urgent?: boolean }) {
    push({ k: 'save', at: Date.now(), isNew: true, ...e, target: sharedTarget(e.target) });
  },
  edit(e: { id: string; title: string; target: Target; deadline?: number; urgent?: boolean }) {
    push({ k: 'save', at: Date.now(), ...e, target: sharedTarget(e.target) });
  },
  hold: (ids: string[]) => push({ k: 'hold', at: Date.now(), ids }),
  /** «ما راح أجيبه»: ينفك للكل، وما ينعاد عليه كمستعجل */
  release(ids: string[]) {
    if (!ids.length) return;
    stopGoing(ids);
    family.turnedDown(ids);
    push({ k: 'release', at: Date.now(), ids });
  },
  done: (ids: string[]) => push({ k: 'done', at: Date.now(), ids }),
  undo: (ids: string[]) => push({ k: 'undo', at: Date.now(), ids }),
  remove: (ids: string[]) => push({ k: 'delete', at: Date.now(), ids }),

  /** نبهناه كمستعجل، أو قال «لا»: في هالجوال بس */
  asked: (ids: string[]) => mark(ids, { urgent: 'seen' }),
  turnedDown: (ids: string[]) => mark(urgentOf(ids), { urgent: 'no' }),
  setUrgentOn: (urgentOn: boolean) => store.setFamily((f) => ({ ...f, urgentOn })),

  /** `false` = ما وصلنا */
  create: async (name: string) => { const c = await once('create', { p_name: name }); return keepCode(c) || store.get().family.state !== 'none'; },
  newCode: async () => keepCode(await once('new_code')),
  async join(code: string, name: string): Promise<Joined> {
    const r = await once('join', { p_code: code, p_name: name });
    return typeof r === 'string' ? (r as Joined) : 'down';
  },
  accept: async (id: string) => (await once('accept', { p_member: id })) !== undefined,
  /** «لا» لواحد ينتظر، أو «شيل»: الرمز القديم يوقف معها */
  drop: async (id: string) => (await once('remove', { p_member: id })) !== undefined,
  rename: async (name: string) => (await once('rename', { p_name: name })) !== undefined,
  /** يطلع، أو يلغي طلبه. القائمة تنمسح من جواله */
  async leave(): Promise<boolean> {
    if (!user) return false;
    const who = user.who();
    const r = await user.ask((s) => call(s, 'leave'));
    if (!r.ok || user.who() !== who) return false;
    stopGoing(store.get().family.errands.map((x) => x.id));
    store.setFamily((f) => ({ ...NO_FAMILY, urgentOn: f.urgentOn }));
    return true;
  },
};

const urgentOf = (ids: string[]) => familyErrands(store.get().family).filter((r) => ids.includes(r.id) && isUrgent(r, Date.now())).map((r) => r.id);
export const isFamily = (id: string): boolean => familyErrands(store.get().family).some((r) => r.id === id);
export const familyOnly = (ids: string[]): string[] => (store.get().family.state === 'in' ? ids.filter(isFamily) : []);

/**
 * تعديل المحرك على أي غرض: «مذكرتي» مثل ما هي، وغرض العائلة «تم» يروح للسيرفر والباقي (نبهناه، أجّله، ما حصله) يبقى في هالجوال.
 */
export function updateErrands(ids: string[], patch: (r: Reminder) => Partial<Reminder>) {
  const shared = familyOnly(ids);
  const mine = ids.filter((id) => !shared.includes(id));
  if (mine.length) store.updateReminders(mine, patch);
  if (!shared.length) return;
  const rows = familyErrands(store.get().family).filter((r) => shared.includes(r.id)).map((r) => ({ r, p: patch(r) }));
  family.done(rows.filter(({ p }) => p.status === 'done').map(({ r }) => r.id));
  for (const { r, p } of rows) {
    if (p.status === 'done') continue;
    const { status: _s, title, ...phone } = p;
    if (title && title !== r.title && r.target) family.edit({ id: r.id, title, target: r.target, deadline: r.deadline });
    mark([r.id], phone as FamilyMark);
  }
}
/** نسخة من غرض، «حصل بعضها»: تروح لنفس قائمته */
export function addErrand(r: Reminder) {
  if (!r.family) { store.addReminder(r); return; }
  if (!r.target) return;
  family.add({ id: r.id, title: r.title, target: r.target });
  if (r.status === 'done') family.done([r.id]);
}

export function useFamily(): Family {
  return useSyncExternalStore(store.subscribe, () => store.get().family);
}
