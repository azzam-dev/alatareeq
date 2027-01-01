import { describe, expect, it } from 'vitest';
import { canReport, readReports, sharedId, withAnswers, type MyReports } from './closedReports';

const NOW = new Date('2026-12-31T17:00:00+03:00').getTime();
const DAY = 86_400_000;
const mine = (x: Partial<MyReports[string]> = {}): MyReports => ({ 'gp:a': { name: 'تموينات النور', at: NOW, sent: true, status: 'wait', ...x } });

describe('بلاغات المحل المقفل', () => {
  it('رقم المحل المشترك: من المصدر بس', () => {
    expect(sharedId('gp:abc')).toBe('gp:abc');
    expect(sharedId('sp:gp:abc')).toBe('gp:abc');
    expect(sharedId('sp:x1')).toBeNull();
    expect(sharedId('gp:')).toBeNull();
  });

  it('المحفوظ قبل مراجعة الدعم: كله يصير عند الدعم، واللي كان من بعيد ينرسل', () => {
    const r = readReports({
      'gp:near': { name: 'أ', at: NOW, sent: true, onSite: true },
      'gp:far': { name: 'ب', at: NOW, sent: true, onSite: false },
      'sp:hand': { name: 'ج', at: NOW, sent: true },
    }, NOW);
    expect(r['gp:near']).toMatchObject({ status: 'wait', sent: true });
    expect(r['gp:far']).toMatchObject({ status: 'wait', sent: false });
    expect(Object.keys(r)).toHaveLength(2);
  });

  it('محفوظ خربان ما يوقف التطبيق', () => {
    for (const bad of [null, 5, 'x', [], { 'gp:a': null }, { 'gp:a': { name: 3 } }]) expect(readReports(bad, NOW)).toEqual({});
  });

  it('المردود عليه يروح بعد شهر، واللي ينتظر يبقى', () => {
    const old = NOW - 31 * DAY;
    expect(readReports(mine({ status: 'open', at: old, answeredAt: old }), NOW)).toEqual({});
    expect(readReports(mine({ status: 'open', at: old, answeredAt: NOW - DAY }), NOW)).toHaveProperty(['gp:a']);
    expect(readReports(mine({ at: old }), NOW)).toHaveProperty(['gp:a']);
  });

  it('رد الدعم يوصل، وغير المعروف ما يغيّر شي', () => {
    expect(withAnswers(mine(), [{ id: 'gp:a', status: 'closed' }], NOW)['gp:a']).toMatchObject({ status: 'closed', answeredAt: NOW });
    const m = mine();
    for (const a of [undefined, [], [{ id: 'gp:z', status: 'open' }], [{ id: 'gp:a', status: 'wait' }], [{ id: 'gp:a', status: 'x' }], [null]]) expect(withAnswers(m, a, NOW)).toBe(m);
  });

  it('بلاغ ما انرسل ما ياخذ رد قديم على نفس المحل', () => {
    const m = mine({ sent: false });
    expect(withAnswers(m, [{ id: 'gp:a', status: 'open' }], NOW)).toBe(m);
  });

  it('يبلّغ من جديد بعد «فاتح» بس', () => {
    expect(canReport({}, 'gp:a')).toBe(true);
    expect(canReport(mine(), 'gp:a')).toBe(false);
    expect(canReport(mine(), 'sp:gp:a')).toBe(false);
    expect(canReport(mine({ status: 'closed' }), 'gp:a')).toBe(false);
    expect(canReport(mine({ status: 'open' }), 'gp:a')).toBe(true);
    expect(canReport({}, 'sp:hand')).toBe(false);
  });
});
