/**
 * محادثات المستخدم مع الدعم (سؤال ومشكلة واقتراح وغيرها): شكلها وقراءتها ووش الجديد فيها. الشبكة والحفظ في `mobile/src/services/supportChat.ts`،
 * وبلاغ المحل المقفل لحاله في `closedReports.ts`.
 */
export type TicketKind = 'question' | 'problem' | 'idea' | 'other';
/** `wait` عند الدعم، `answered` انرد عليها، `done` خلصت بدون رد */
export type TicketStatus = 'wait' | 'answered' | 'done';

export interface TicketMessage { support: boolean; body: string; at: number }
export interface Ticket { id: string; kind: TicketKind; status: TicketStatus; at: number; messages: TicketMessage[] }

export const TICKET_KINDS: [TicketKind, string][] = [['question', 'استفسار'], ['problem', 'مشكلة'], ['idea', 'اقتراح'], ['other', 'شي ثاني']];
export const kindLabel = (k: TicketKind): string => TICKET_KINDS.find(([id]) => id === k)?.[1] ?? 'شي ثاني';

export const MESSAGE_MAX = 1000;

const time = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN);

/** اللي جاي من السيرفر أو محفوظ في الجوال. الخربان ينشال لحاله */
export function readTickets(raw: unknown): Ticket[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((v) => {
    const t = v as { id?: unknown; kind?: unknown; status?: unknown; at?: unknown; messages?: unknown } | null;
    if (typeof t?.id !== 'string' || !Array.isArray(t.messages)) return [];
    const messages = t.messages.flatMap((m: { support?: unknown; body?: unknown; at?: unknown } | null) => {
      const at = time(m?.at);
      return typeof m?.body === 'string' && Number.isFinite(at) ? [{ support: m.support === true, body: m.body, at }] : [];
    });
    if (!messages.length) return [];
    const at = time(t.at);
    return [{
      id: t.id, messages,
      kind: TICKET_KINDS.some(([k]) => k === t.kind) ? (t.kind as TicketKind) : 'other',
      status: t.status === 'answered' || t.status === 'done' ? t.status : 'wait',
      at: Number.isFinite(at) ? at : messages[messages.length - 1].at,
    } satisfies Ticket];
  });
}

/** وقت آخر رد من الدعم */
export const lastAnswer = (t: Ticket): number => t.messages.reduce((n, m) => (m.support ? Math.max(n, m.at) : n), 0);

/** `seen`: آخر رد شافه في كل محادثة، بوقت السيرفر مو ساعة الجوال */
export const isNew = (t: Ticket, seen: Record<string, number>): boolean => lastAnswer(t) > (seen[t.id] ?? 0);

// ——— «محادثة مع الدعم»: كل شي بخط واحد حسب وقته ———

/** سؤال كتبه في المحادثة وما وصل الدعم: جاوبناه من `faq.ts`، أو ما عرفناه وينتظر «أرسله للدعم». في الشاشة بس، ما ينحفظ */
export interface Asked { id: string; q: string; a: string | null; at: number; /** سلام أو شكر: ما ينرسل للدعم */ talk?: boolean }

export type ChatItem =
  | { type: 'day'; id: string; at: number }
  | { type: 'message'; id: string; at: number; support: boolean; body: string; kind?: TicketKind }
  | { type: 'state'; id: string; at: number; status: 'wait' | 'done' }
  | { type: 'asked'; id: string; at: number; asked: Asked }
  | { type: 'report'; id: string; at: number; place: string }
  | { type: 'hello'; id: string; at: number };

const lastAt = (t: Ticket): number => t.messages[t.messages.length - 1].at;

/** المحادثة اللي يكمّلها لو كتب الحين: آخر وحدة، وما قفلها الدعم، وما مرّ عليها كم يوم */
const OPEN_MS = 3 * 86_400_000;
export function openTicket(tickets: readonly Ticket[], now: number): Ticket | null {
  const last = tickets.reduce<Ticket | null>((a, t) => (!a || lastAt(t) > lastAt(a) ? t : a), null);
  return last && last.status !== 'done' && now - lastAt(last) < OPEN_MS ? last : null;
}

/** الدعم كلّمه وينتظر رده: اللي يكتبه يروح له على طول، ما نجاوب بداله. `asked`: سأل عن شي ثاني بعدها */
export function replyingTo(tickets: readonly Ticket[], asked: readonly Asked[], now: number): Ticket | null {
  const t = openTicket(tickets, now);
  return t && t.messages[t.messages.length - 1].support && !asked.some((x) => x.at > lastAt(t)) ? t : null;
}

export function chatItems(
  tickets: readonly Ticket[], asked: readonly Asked[], reports: readonly { place: string; at: number }[], dayOf: (at: number) => string,
  hello: number | null = null,
): ChatItem[] {
  const items: ChatItem[] = [
    ...tickets.flatMap((t) => [
      ...t.messages.map((m, i): ChatItem => ({ type: 'message', id: `${t.id}:${i}`, at: m.at, support: m.support, body: m.body, kind: !i && t.kind !== 'question' ? t.kind : undefined })),
      ...(t.status === 'answered' ? [] : [{ type: 'state', id: `${t.id}:s`, at: lastAt(t), status: t.status } satisfies ChatItem]),
    ]),
    ...asked.map((x): ChatItem => ({ type: 'asked', id: x.id, at: x.at, asked: x })),
    ...reports.map((r): ChatItem => ({ type: 'report', id: `r:${r.place}`, at: r.at, place: r.place })),
    ...(hello === null ? [] : [{ type: 'hello', id: 'hello', at: hello } satisfies ChatItem]),
  ].sort((a, b) => a.at - b.at); // الترتيب ثابت، فالحالة تبقى بعد رسالتها
  return items.flatMap((x, i): ChatItem[] => (i && dayOf(items[i - 1].at) === dayOf(x.at) ? [x] : [{ type: 'day', id: `d:${x.id}`, at: x.at }, x]));
}
