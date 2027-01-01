/**
 * بلاغات «مقفل نهائيًا» في الجوال. قاعدة صاحب المشروع (٣١ ديسمبر ٢٠٢٦): «المحل يبقى موجود، ألين ما يتم الرد من قبل السبورت»،
 * لا ينشال عند الكل ولا عند المبلّغ. هنا البلاغ وحالته بس، والشبكة والحفظ في `mobile/src/services/closedPlaces.ts`.
 */
/** `wait` عند الدعم، `closed` تأكد وانشال، `open` طلع فاتح وباقي */
export type ReportStatus = 'wait' | 'closed' | 'open';

export interface MyReport {
  /** اسمه عند المصدر، للمطابقة */
  name: string;
  /** اللي انعرض له وقت البلاغ («بقالة» لو اسمه ما ينقرا) */
  title?: string;
  branch?: string;
  note?: string;
  at: number;
  /** وصل السيرفر، وإلا نحاول مرة ثانية */
  sent: boolean;
  lat?: number;
  lon?: number;
  /** بلّغ والجوال عند المحل: يفيد الدعم */
  onSite?: boolean;
  status: ReportStatus;
  /** متى شفنا رد الدعم */
  answeredAt?: number;
}

export type MyReports = Record<string, MyReport>;

/** بلاغ مردود عليه يبقى في القائمة شهر ثم يروح لحاله */
const KEEP_ANSWERED_MS = 30 * 86_400_000;

/** رقم المحل عند المصدر. محل اختاره المستخدم بنفسه `sp:gp:…`، واللي حدده بيده ما له رقم يعرفه غيره: `null` */
export function sharedId(id: string): string | null {
  const own = id.startsWith('sp:') ? id.slice(3) : id;
  return /^(tt|gp):./.test(own) ? own : null;
}

/**
 * يقرا المحفوظ وينظفه. بلاغات قبل مراجعة الدعم ما لها `status`: كلها تصير عند الدعم، واللي كانت من بعيد (ما تنرسل وقتها) تنرسل الحين.
 * واللي ما له رقم مشترك ما فيه أحد يراجعه، فما يبقى.
 */
export function readReports(raw: unknown, now: number): MyReports {
  const out: MyReports = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, v] of Object.entries(raw as Record<string, Partial<MyReport> | null>)) {
    const id = sharedId(key);
    if (!id || typeof v?.name !== 'string') continue;
    const old = v.status !== 'wait' && v.status !== 'closed' && v.status !== 'open';
    const at = typeof v.at === 'number' ? v.at : now;
    const r: MyReport = { ...v, name: v.name, at, sent: v.sent === true && !(old && !v.onSite), status: old ? 'wait' : v.status! };
    if (r.status !== 'wait' && now - (r.answeredAt ?? at) > KEEP_ANSWERED_MS) continue;
    out[id] = r;
  }
  return out;
}

/** ردود الدعم على بلاغاتي. اللي ما ذكره السيرفر (انحذف بعد مدته) يبقى على آخر حالة. يرجع نفس الكائن لو ما تغير شي */
export function withAnswers(mine: MyReports, answers: unknown, now: number): MyReports {
  if (!Array.isArray(answers)) return mine;
  let out = mine;
  for (const a of answers as { id?: unknown; status?: unknown }[]) {
    const r = typeof a?.id === 'string' ? mine[a.id] : undefined;
    if (!r?.sent || a.status === r.status || (a.status !== 'wait' && a.status !== 'closed' && a.status !== 'open')) continue;
    out = { ...out, [a.id as string]: { ...r, status: a.status, answeredAt: a.status === 'wait' ? undefined : now } };
  }
  return out;
}

/** يقدر يبلّغ عنه الحين؟ بلاغه اللي عند الدعم يكفي، و«طلع فاتح» يقدر يبلّغ بعده من جديد */
export const canReport = (mine: MyReports, id: string): boolean => {
  const own = sharedId(id);
  return !!own && mine[own]?.status !== 'wait' && mine[own]?.status !== 'closed';
};
