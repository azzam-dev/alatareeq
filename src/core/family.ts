import { formatDetour, formatMinutes, itemsText, placeTitle, spokenDistance } from './compose';
import { savedReminders } from './savedState';
import type { FamilyTag, Place, Reminder, Target } from './types';

/**
 * مذكرة العائلة: قائمة وحدة لكذا حساب. السيرفر هو الأصل (`supabase/migrations/20261231030000_family.sql`)، والجوال عنده آخر نسخة وصلته
 * (`errands`) واللي سواه وما وصل (`ops`)، فيشتغل بدون نت وترتفع لما يرجع.
 * اللي يخص هالجوال لحاله (نبهناه، قال «لا»، وين ما حصّله) في `marks`: ما يطلع منه أبد، ولا أحد من العائلة يدري عنه.
 */
export interface FamilyMember { id: string; name: string; me: boolean; owner: boolean }

export type FamilyOp = { at: number } & (
  | { k: 'save'; id: string; title: string; target: Target; deadline?: number; urgent?: boolean; isNew?: true }
  | { k: 'hold' | 'release' | 'done' | 'undo' | 'delete'; ids: string[] });

export interface FamilyMark extends Partial<Pick<Reminder, 'snoozedTripId' | 'lastNotifiedAt' | 'notFoundAt'>> {
  /** نبهناه عنه كمستعجل: `seen` ما جاوب، و`no` قال «لا» أو «ما راح أجيبه» */
  urgent?: 'seen' | 'no';
}

export interface Family {
  /** `wait`: كتب الرمز وينتظر صاحب العائلة يقبله */
  state: 'none' | 'wait' | 'in';
  /** اسمه عندهم */
  name: string;
  owner: boolean;
  /** فيه رمز شغال (لصاحب العائلة). الرمز نفسه في `code` على الجوال اللي طلّعه بس */
  codeLive: boolean;
  code: { text: string; until: number } | null;
  members: FamilyMember[];
  /** ينتظرون صاحب العائلة */
  asking: { id: string; name: string }[];
  /** آخر نسخة من السيرفر */
  errands: Reminder[];
  ops: FamilyOp[];
  marks: Record<string, FamilyMark>;
  /** بصمة آخر نسخة */
  tag: string;
  /** «نبهني بالمستعجل» */
  urgentOn: boolean;
}

export const NO_FAMILY: Family = {
  state: 'none', name: '', owner: false, codeLive: false, code: null, members: [], asking: [], errands: [], ops: [], marks: {}, tag: '', urgentOn: true,
};

export const URGENT_MS = 3 * 60 * 60_000;
/** «مستعجل» يستاهل لفة أطول من العادي، ومحل أبعد شوي (صاحب المشروع وافق ٣١ ديسمبر ٢٠٢٦) */
export const URGENT_DETOUR_MIN = 7;
export const URGENT_RING = 1.5;
/** «اذهب» ما وصل السيرفر هالمدة: ما نقفله على غيره الحين، راح وقته */
export const HOLD_LATE_MS = 10 * 60_000;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const person = (o: Obj) => ({ id: str(o.id) ?? '', name: (str(o.name) ?? '').slice(0, 20) });

/**
 * رد `family_list`. كتبه ناس غيره، فينقرا بنفس تنظيف المحفوظ. `null` = ما تغيّر شي (أو رد ما ينفهم).
 * ساعة الجوال ممكن غلط: «مستعجل» ينحسب من ساعة السيرفر.
 */
export function readFamily(v: unknown, old: Family, known: (c: string) => boolean, now: number): Family | null {
  const o = obj(v);
  const { state } = o;
  if (state !== 'none' && state !== 'wait' && state !== 'in') return null;
  const tag = str(o.tag) ?? '';
  if (state !== 'in') return { ...NO_FAMILY, state, name: str(o.name) ?? '', urgentOn: old.urgentOn, tag };
  const skew = now - (num(o.now) ?? now);
  const errands = list(o.errands).flatMap((e): Reminder[] => {
    // محل بعينه ما ينقبل من العائلة أبد، ولا من سيرفر غلط
    const kind = obj(e.target).kind;
    const [r] = savedReminders([{ id: e.id, title: e.title, target: kind === 'place' ? null : e.target, deadline: e.deadline, createdAt: num(e.n) }], known, () => '', now);
    if (!r?.id) return [];
    const urgent = num(e.urgent);
    const family: FamilyTag = {
      by: str(e.by), mine: e.mine === true, held: e.held === 'me' || e.held === 'other' ? e.held : undefined, holder: str(e.holder),
      doneOn: str(e.doneOn), doneBy: str(e.doneBy), doneMe: e.doneMe === true || undefined, urgentUntil: urgent && urgent + skew,
    };
    return [{ ...r, status: family.doneOn ? 'done' : 'active', doneAt: undefined, family }];
  });
  const next: Family = {
    ...old, state, name: str(o.name) ?? old.name, owner: o.owner === true, codeLive: o.code === true, tag, errands,
    members: list(o.members).map((m) => ({ ...person(m), me: m.me === true, owner: m.owner === true })),
    asking: list(o.asking).map(person),
  };
  if (!next.codeLive || (next.code && next.code.until <= now)) next.code = null;
  return { ...next, marks: keptMarks(old, next) };
}

/** غرض انحذف ما نحتفظ بعلامته. وغرض مستعجل كان على غيره وانفك: يرجع ينبه اللي ما جاوب، مو اللي قال «لا» */
function keptMarks(old: Family, next: Family): Family['marks'] {
  const was = new Map(old.errands.map((r) => [r.id, r]));
  const mine = new Set(old.ops.flatMap((o) => (o.k === 'save' && o.isNew ? [o.id] : [])));
  const out: Family['marks'] = {};
  for (const r of next.errands) {
    const m = old.marks[r.id];
    if (!m || r.status === 'done') continue;
    const freed = was.get(r.id)?.family?.held === 'other' && !r.family!.held;
    out[r.id] = freed && m.urgent === 'seen' ? { ...m, urgent: undefined } : m;
  }
  for (const id of mine) if (old.marks[id]) out[id] ??= old.marks[id];
  return out;
}

const day = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** نفس شروط السيرفر، عشان اللي يبان بدون نت هو اللي بيصير */
function apply(errands: Reminder[], op: FamilyOp, f: Family): Reminder[] {
  if (op.k === 'save') {
    const urgentUntil = op.urgent ? op.at + URGENT_MS : undefined;
    const found = errands.some((r) => r.id === op.id);
    if (!found) {
      if (!op.isNew) return errands;
      return [{
        id: op.id, title: op.title, target: op.target, deadline: op.deadline, trigger: 'pass', status: 'active', createdAt: op.at,
        family: { by: f.name, mine: true, urgentUntil },
      }, ...errands];
    }
    return errands.map((r) => (r.id !== op.id || r.status === 'done' || r.family!.held === 'other' ? r : {
      ...r, title: op.title, target: op.target, deadline: op.deadline,
      family: { ...r.family!, urgentUntil: op.urgent === undefined ? r.family!.urgentUntil : op.urgent && (r.family!.urgentUntil ?? 0) > op.at ? r.family!.urgentUntil : urgentUntil },
    }));
  }
  const ids = new Set(op.ids);
  if (op.k === 'delete') return errands.filter((r) => !ids.has(r.id) || !(r.family!.mine || f.owner));
  return errands.map((r) => {
    if (!ids.has(r.id)) return r;
    const t = r.family!;
    if (op.k === 'undo') return r.status === 'done' ? { ...r, status: 'active', family: { ...t, doneOn: undefined, doneBy: undefined, doneMe: undefined } } : r;
    if (r.status === 'done') return r;
    if (op.k === 'done') return { ...r, status: 'done', family: { ...t, held: undefined, holder: undefined, urgentUntil: undefined, doneOn: day(op.at), doneBy: f.name, doneMe: true } };
    if (t.held === 'other') return r;
    return { ...r, family: { ...t, held: op.k === 'hold' ? 'me' : undefined, holder: op.k === 'hold' ? f.name : undefined } };
  });
}

/** وصل السيرفر: يصير من نسختنا بدل ما ينتظر معها. `ids`: اللي قبلها السيرفر منه (`hold`) */
export function settle(f: Family, op: FamilyOp, ids?: string[]): Family {
  const got = ids && op.k !== 'save' ? { ...op, ids } : op;
  return { ...f, errands: apply(f.errands, got, f), ops: f.ops.filter((x) => x !== op), tag: '' };
}

const seen = new WeakMap<Family, Reminder[]>();
/** القائمة مثل ما تنعرض: اللي في السيرفر، وفوقه اللي سواه وما وصل، وعلامات هالجوال. نفس المصفوفة لين يتغير شي */
export function familyErrands(f: Family): Reminder[] {
  let out = seen.get(f);
  if (!out) {
    out = f.state === 'in' ? f.ops.reduce((l, op) => apply(l, op, f), f.errands).map((r) => {
      const m = f.marks[r.id];
      return m ? { ...r, snoozedTripId: m.snoozedTripId, lastNotifiedAt: m.lastNotifiedAt, notFoundAt: m.notFoundAt } : r;
    }) : [];
    seen.set(f, out);
  }
  return out;
}

export const isUrgent = (r: Reminder, now: number): boolean => r.status === 'active' && (r.family?.urgentUntil ?? 0) > now;
/** ينبهه الحين كمستعجل: مرة وحدة لكل غرض، ولو ما طفّاه */
export const asksUrgent = (f: Family, r: Reminder, now: number): boolean => f.urgentOn && isUrgent(r, now) && !f.marks[r.id]?.urgent;
/** مقفل: فيه من يجيبه غيري */
export const isLocked = (r: Reminder): boolean => r.family?.held === 'other';

/** ترتيب القائمة: المستعجل أول، والباقي الأحدث أول */
export function familyActive(errands: Reminder[], now: number): Reminder[] {
  const active = errands.filter((r) => r.status === 'active');
  return [...active.filter((r) => isUrgent(r, now)), ...active.filter((r) => !isUrgent(r, now))];
}

/** «تمت» العائلة بالأيام، الأحدث أول */
export function familyDone(errands: Reminder[]): { day: string; errands: Reminder[] }[] {
  const days = new Map<string, Reminder[]>();
  for (const r of errands) if (r.status === 'done') days.set(r.family!.doneOn!, [...(days.get(r.family!.doneOn!) ?? []), r]);
  return [...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([d, l]) => ({ day: d, errands: l }));
}

/** غرض كان رايح يجيبه وتغيّر: أحد جابه، أو انحذف. عشان ما يروح على الفاضي */
export function familyNews(before: Reminder[], after: Reminder[], going: string[]): string | null {
  const now = new Map(after.map((r) => [r.id, r]));
  const lost = before.filter((r) => going.includes(r.id) && r.status === 'active');
  const got = lost.flatMap((r) => { const n = now.get(r.id); return n?.status === 'done' && !n.family?.doneMe ? [n] : []; });
  if (got.length) return `انجاب ${itemsText(got)}${got[0].family?.doneBy ? `: ${got[0].family.doneBy}` : ''}`;
  const gone = lost.filter((r) => !now.has(r.id));
  return gone.length ? `ما عاد يحتاجون ${itemsText(gone)}` : null;
}

/** المحل اللي يروح مع الغرض للعائلة: نوعه أو اسمه. محل محدد بعينه يصير باسمه بس، لأن مكانه يقول حي اللي كتبه */
export function sharedTarget(t: Target): Target {
  return t.kind === 'place' ? { kind: 'brand', brandId: `name:${t.place.name}`, label: t.place.name } : t;
}

/** تنبيه المستعجل: «مستعجل من نورة: خبز»، وتحته المحل والتأخير. `also`: أغراضه الثانية من نفس المحل */
export function urgentAlert(place: Place, distance: number, detourSeconds: number, urgent: Reminder[], also: Reminder[]): { title: string; sub: string; spoken: string } {
  const by = new Set(urgent.map((r) => (r.family?.mine ? undefined : r.family?.by)));
  const [from] = by;
  const title = `مستعجل${by.size === 1 && from ? ` من ${from}` : ''}: ${itemsText(urgent)}`;
  const slow = detourSeconds >= 45;
  const more = also.length ? [`ومعه ${itemsText(also)}`] : [];
  return {
    title,
    sub: [placeTitle(place), ...(slow ? [formatDetour(detourSeconds)] : []), ...more].join(' · '),
    spoken: `${title}. ${placeTitle(place, ' ')} بعد ${spokenDistance(distance)}${slow ? `، تحويلة ${formatMinutes(detourSeconds)}` : ''}`,
  };
}

/** المحفوظ في الجوال، ينظف قبل ما يدخل التطبيق */
export function savedFamily(v: unknown, known: (c: string) => boolean, now: number): Family {
  const o = obj(v);
  if (o.state !== 'wait' && o.state !== 'in') return { ...NO_FAMILY, urgentOn: o.urgentOn !== false };
  const errands = Array.isArray(o.errands) ? savedReminders(o.errands, known, () => '', now).filter((r) => r.id && r.family) : [];
  const code = obj(o.code);
  return {
    ...NO_FAMILY, state: o.state, name: str(o.name) ?? '', owner: o.owner === true, codeLive: o.codeLive === true,
    code: str(code.text) && (num(code.until) ?? 0) > now ? { text: String(code.text), until: Number(code.until) } : null,
    members: list(o.members).map((m) => ({ ...person(m), me: m.me === true, owner: m.owner === true })), asking: list(o.asking).map(person),
    errands, ops: savedOps(o.ops, known, now), marks: obj(o.marks) as Family['marks'], urgentOn: o.urgentOn !== false,
    // نسخة نظفناها ممكن نقص منها شي: نطلبها كاملة أول مرة
    tag: '',
  };
}

function savedOps(v: unknown, known: (c: string) => boolean, now: number): FamilyOp[] {
  return list(v).flatMap((o): FamilyOp[] => {
    const at = num(o.at) ?? now;
    if (o.k === 'save') {
      const [r] = savedReminders([o], known, () => '', now);
      return r?.id && r.target ? [{ k: 'save', at, id: r.id, title: r.title, target: r.target, deadline: r.deadline, ...(typeof o.urgent === 'boolean' ? { urgent: o.urgent } : {}), ...(o.isNew === true ? { isNew: true as const } : {}) }] : [];
    }
    const ids = Array.isArray(o.ids) ? o.ids.filter((x): x is string => typeof x === 'string') : [];
    return ids.length && ['hold', 'release', 'done', 'undo', 'delete'].includes(String(o.k)) ? [{ k: o.k as 'hold', at, ids }] : [];
  });
}
