import { describe, expect, it } from 'vitest';
import { chatItems, isNew, kindLabel, lastAnswer, openTicket, readTickets, replyingTo, type Ticket } from './supportChat';

const T = '2026-12-31T15:00:00.123456+00:00';
const raw = (x: object = {}) => ({ id: 'a', kind: 'problem', status: 'answered', at: T, messages: [{ support: false, body: 'ما ينبه', at: '2026-12-31T14:00:00+00:00' }, { support: true, body: 'نسختك قديمة', at: T }], ...x });

describe('محادثات الدعم', () => {
  it('تنقرا من السيرفر ومن المحفوظ بنفس النتيجة', () => {
    const t = readTickets([raw()]);
    expect(t[0].messages).toHaveLength(2);
    expect(readTickets(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it('الخربان ينشال لحاله، ونوع ما نعرفه يصير «شي ثاني»', () => {
    expect(readTickets('x')).toEqual([]);
    expect(readTickets([null, { id: 1 }, raw({ messages: [] }), raw({ messages: [{ body: 5 }] })])).toEqual([]);
    const [t] = readTickets([raw({ kind: 'refund', status: 'zzz', at: null })]);
    expect([kindLabel(t.kind), t.status, t.at]).toEqual(['شي ثاني', 'wait', Date.parse(T)]);
  });

  it('الرد الجديد: بعد آخر رد شافه بس', () => {
    const [t] = readTickets([raw()]);
    expect(isNew(t, {})).toBe(true);
    expect(isNew(t, { a: lastAnswer(t) })).toBe(false);
    const [mine] = readTickets([raw({ messages: [{ support: false, body: 'سؤال', at: T }] })]);
    expect(isNew(mine, {})).toBe(false);
  });
});

describe('محادثة مع الدعم', () => {
  const NOW = Date.parse('2026-12-31T18:00:00Z');
  const M = 60_000;
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const t = (id: string, over: Partial<Ticket>, ...m: [number, boolean, string][]): Ticket => ({
    id, kind: 'question', status: 'wait', at: NOW, messages: m.map(([ago, support, body]) => ({ at: NOW - ago * M, support, body })), ...over,
  });
  it('الكل بخط واحد حسب وقته، وفوق كل يوم تاريخه، والحالة بعد آخر رسالة', () => {
    const items = chatItems(
      [t('b', { kind: 'problem' }, [10, false, 'ما نبهني']), t('a', { status: 'answered' }, [3000, false, 'سؤال'], [2990, true, 'جواب'])],
      [{ id: 'x', q: 'كيف', a: 'كذا', at: NOW - M }], [{ place: 'gp:1', at: NOW - 5 * M }], day,
    );
    expect(items.map((x) => x.type)).toEqual(['day', 'message', 'message', 'day', 'message', 'state', 'report', 'asked']);
    expect(items[4]).toMatchObject({ kind: 'problem', support: false });
    expect(new Set(items.map((x) => x.id)).size).toBe(items.length);
  });
  it('الترحيب بمكانه، وفاضية: ترحيب بس', () => {
    expect(chatItems([], [], [], day, NOW).map((x) => x.type)).toEqual(['day', 'hello']);
  });
  it('يكمّل آخر محادثة لو ما انقفلت وما مرّ عليها كم يوم', () => {
    const w = t('w', {}, [10, false, 'أ']);
    expect(openTicket([w, t('o', { status: 'answered' }, [50, true, 'ب'])], NOW)?.id).toBe('w');
    expect(openTicket([{ ...w, status: 'done' }], NOW)).toBeNull();
    expect(openTicket([w], NOW + 4 * 86_400_000)).toBeNull();
    expect(openTicket([], NOW)).toBeNull();
  });
  it('الدعم آخر من تكلم: كلامه رد عليه، إلا لو سأل عن شي ثاني بعدها', () => {
    const a = t('a', { status: 'answered' }, [20, false, 'أ'], [10, true, 'وش اسمه؟']);
    expect(replyingTo([a], [], NOW)?.id).toBe('a');
    expect(replyingTo([a], [{ id: 'x', q: 'ق', a: null, at: NOW - M }], NOW)).toBeNull();
    expect(replyingTo([t('w', {}, [10, false, 'أ'])], [], NOW)).toBeNull();
  });
});
