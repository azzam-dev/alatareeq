/**
 * محادثات المستخدم مع الدعم (سؤال ومشكلة واقتراح وغيرها): شكلها وقراءتها ووش الجديد فيها. الشبكة والحفظ في `mobile/src/services/supportChat.ts`،
 * وبلاغ المحل المقفل لحاله في `closedReports.ts`.
 */
export type TicketKind = 'question' | 'problem' | 'idea' | 'other';
/** `wait` عند الدعم، `answered` انرد عليها، `done` خلصت بدون رد */
export type TicketStatus = 'wait' | 'answered' | 'done';

export interface TicketMessage { support: boolean; body: string; at: number }
export interface Ticket { id: string; kind: TicketKind; status: TicketStatus; at: number; messages: TicketMessage[] }

export const TICKET_KINDS: [TicketKind, string][] = [['question', 'استفسار'], ['problem', 'مشكلة'], ['idea', 'اقتراح'], ['other', 'غيرها']];
export const kindLabel = (k: TicketKind): string => TICKET_KINDS.find(([id]) => id === k)?.[1] ?? 'غيرها';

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
