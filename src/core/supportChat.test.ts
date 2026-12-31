import { describe, expect, it } from 'vitest';
import { isNew, kindLabel, lastAnswer, readTickets } from './supportChat';

const T = '2026-12-31T15:00:00.123456+00:00';
const raw = (x: object = {}) => ({ id: 'a', kind: 'problem', status: 'answered', at: T, messages: [{ support: false, body: 'ما ينبه', at: '2026-12-31T14:00:00+00:00' }, { support: true, body: 'نسختك قديمة', at: T }], ...x });

describe('محادثات الدعم', () => {
  it('تنقرا من السيرفر ومن المحفوظ بنفس النتيجة', () => {
    const t = readTickets([raw()]);
    expect(t[0].messages).toHaveLength(2);
    expect(readTickets(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it('الخربان ينشال لحاله، ونوع ما نعرفه يصير «غيرها»', () => {
    expect(readTickets('x')).toEqual([]);
    expect(readTickets([null, { id: 1 }, raw({ messages: [] }), raw({ messages: [{ body: 5 }] })])).toEqual([]);
    const [t] = readTickets([raw({ kind: 'refund', status: 'zzz', at: null })]);
    expect([kindLabel(t.kind), t.status, t.at]).toEqual(['غيرها', 'wait', Date.parse(T)]);
  });

  it('الرد الجديد: بعد آخر رد شافه بس', () => {
    const [t] = readTickets([raw()]);
    expect(isNew(t, {})).toBe(true);
    expect(isNew(t, { a: lastAnswer(t) })).toBe(false);
    const [mine] = readTickets([raw({ messages: [{ support: false, body: 'سؤال', at: T }] })]);
    expect(isNew(mine, {})).toBe(false);
  });
});
