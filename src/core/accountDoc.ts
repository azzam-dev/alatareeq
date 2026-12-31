import type { Learned } from './learned';
import { savedLearned, savedReminders, savedSettings } from './savedState';
import type { Reminder, Settings } from './types';

/**
 * اللي ينحفظ في حساب المستخدم، ودمجه بين الجوال والحساب. الأغراض واختياراته بس: المشاوير وموقعه ووين راح تبقى في الجوال.
 * الدمج من ثلاث نسخ: اللي في الجوال، واللي في الحساب، وآخر نسخة كانوا فيها سوا (`base`). منها نعرف مين اللي غيّر ومين اللي حذف، بدون ما
 * نعتمد على ساعة الجوال. ما يعرف أي سيرفر: الحفظ والقراءة في `mobile/src/services/accountServer.ts`.
 */
export type AccountReminder = Omit<Reminder, 'raw' | 'donePlace' | 'notFoundAt' | 'snoozedTripId' | 'snoozedUntil' | 'lastNotifiedAt'>;
export type AccountSettings = Pick<Settings, 'quietEnabled' | 'quietStart' | 'quietEnd' | 'speak'>;

export interface AccountDoc {
  reminders: AccountReminder[];
  learned: Learned;
  settings: AccountSettings;
}

/** الجزء من بيانات التطبيق اللي يدخل في الحساب */
export interface Mine {
  reminders: Reminder[];
  learned: Learned;
  settings: Settings;
}

/** اللي يبقى في الجوال: وين حصّل الغرض أو ما حصّله، والكلام اللي كتبه، وتأجيل هالمشوار */
const PHONE_ONLY = ['raw', 'donePlace', 'notFoundAt', 'snoozedTripId', 'snoozedUntil', 'lastNotifiedAt'] as const;

export function toDoc(m: Mine): AccountDoc {
  const { quietEnabled, quietStart, quietEnd, speak } = m.settings;
  return {
    reminders: m.reminders.map((r) => {
      const out: Partial<Reminder> = { ...r };
      for (const k of PHONE_ONLY) delete out[k];
      return out as AccountReminder;
    }),
    learned: m.learned,
    settings: { quietEnabled, quietStart, quietEnd, speak },
  };
}

/** اللي جاي من الحساب ينظف مثل المحفوظ في الجوال: ممكن من نسخة أقدم أو أجدد من التطبيق */
export function readDoc(v: unknown, known: (c: string) => boolean, newId: () => string, now: number): AccountDoc {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return toDoc({
    reminders: savedReminders(o.reminders, known, newId, now),
    learned: savedLearned(o.learned, known),
    settings: savedSettings(o.settings),
  });
}

/** يرجّع الحساب للجوال، والحقول اللي تبقى في الجوال من عنده */
export function fromDoc(doc: AccountDoc, m: Mine): Mine {
  const have = new Map(m.reminders.map((r) => [r.id, r]));
  return {
    reminders: doc.reminders.map((r) => {
      const old = have.get(r.id);
      const out: Reminder = { ...r };
      if (old) for (const k of PHONE_ONLY) if (old[k] !== undefined) Object.assign(out, { [k]: old[k] });
      return out;
    }),
    learned: doc.learned,
    settings: { ...m.settings, ...doc.settings },
  };
}

/** نص ثابت للمقارنة: قاعدة البيانات تغيّر ترتيب الحقول، والحقل الفاضي نفس اللي مو موجود */
function flat(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(flat).join()}]`;
  if (typeof v !== 'object' || v === null) return JSON.stringify(v) ?? 'null';
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${flat(o[k])}`).join()}}`;
}

export const sameDoc = (a: AccountDoc, b: AccountDoc): boolean => flat(a) === flat(b);

/** شي واحد له ثلاث نسخ. `undefined` = مو موجود */
function pick<T>(base: T | undefined, here: T | undefined, there: T | undefined, both: (here: T, there: T) => T): T | undefined {
  const [b, h, t] = [flat(base), flat(here), flat(there)];
  if (h === b) return there;
  if (t === b || h === t) return here;
  // تغيّر في الجهتين. حذفه هنا وعدّله هناك (أو العكس): يبقى، ضياع غرض أسوأ من غرض زيادة
  if (here === undefined) return there;
  if (there === undefined) return here;
  return both(here, there);
}

const byId = (l: AccountReminder[]) => new Map(l.map((r) => [r.id, r]));

/** أول دخول: نفس الغرض مكتوب في الجوال وفي الحساب ينحسب واحد */
const sameErrand = (r: AccountReminder) => `${r.title.trim()}|${flat(r.target)}`;

/** `base`: آخر نسخة كان فيها الجوال والحساب سوا. `null` = أول دخول من هالجوال: ينجمعون وما ينحذف شي */
export function mergeDocs(base: AccountDoc | null, here: AccountDoc, there: AccountDoc): AccountDoc {
  const [b, t] = [byId(base?.reminders ?? []), byId(there.reminders)];
  let mine = here.reminders;
  if (!base) {
    const known = new Set(there.reminders.filter((r) => r.status === 'active').map(sameErrand));
    mine = mine.filter((r) => t.has(r.id) || r.status !== 'active' || !known.has(sameErrand(r)));
  }
  const h = byId(mine);
  const reminders: AccountReminder[] = [];
  for (const id of new Set([...h.keys(), ...t.keys()])) {
    // جابه من جوال وعدّله من الثاني: جابه
    const r = pick(b.get(id), h.get(id), t.get(id), (x, y) => (x.status === 'active' && y.status === 'done' ? y : x));
    if (r) reminders.push(r);
  }
  // الأحدث فوق، مثل ما ينضاف. اللي بنفس اللحظة يبقى بترتيبه
  reminders.sort((x, y) => y.createdAt - x.createdAt);

  const learned: Learned = {};
  for (const k of new Set([...Object.keys(here.learned), ...Object.keys(there.learned)])) {
    const l = pick(base?.learned[k], here.learned[k], there.learned[k], (x, y) => (y.at > x.at ? y : x));
    if (l) learned[k] = l;
  }
  // أول دخول: إعدادات الحساب، لأن اللي في الجوال غالبًا الافتراضي
  const settings = base ? pick(base.settings, here.settings, there.settings, (x) => x)! : there.settings;
  return { reminders, learned, settings };
}
