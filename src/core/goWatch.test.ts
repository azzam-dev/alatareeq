import { describe, expect, it } from 'vitest';
import { markAlerted, onGoPassed } from './gate';
import { newGoWatch, watchGo, type GoState } from './goWatch';
import type { Trip } from './types';

const M = 1 / 111_195;
const store = { lat: 24.7, lon: 46.7 };
/** يمشي شمال من `from` إلى `to` متر (المحل عند ٠)، عينة كل ثانية. `v`: السرعة عند كل متر */
function drive(from: number, to: number, v: (m: number) => number, w = newGoWatch(), t0 = 0): { state: GoState; at: number; t: number; w: ReturnType<typeof newGoWatch> } {
  let m = from, t = t0;
  const dir = Math.sign(to - from);
  for (; dir > 0 ? m <= to : m >= to; m += v(m) * dir, t += 1000) {
    const state = watchGo(w, { lat: store.lat + m * M, lon: store.lon }, dir > 0 ? 0 : 180, v(m), t, store);
    if (state !== 'going') return { state, at: m, t, w };
  }
  return { state: 'going', at: m, t, w };
}

describe('بعد «اذهب»: وقف عند المحل ولا تجاوزه؟', () => {
  it('كمّل بدون ما يوقف: تجاوزه بعد ٤٠٠ م', () => {
    const r = drive(-600, 1500, () => 14);
    expect(r.state).toBe('passed');
    expect(r.at).toBeGreaterThanOrEqual(400);
    expect(r.at).toBeLessThan(430);
  });
  it('هدّى جنبه ثواني وكمّل (مشوار الزلفي): تجاوزه', () => {
    expect(drive(-250, 1500, (m) => (m > -10 && m < 10 ? 2 : 12)).state).toBe('passed');
  });
  it('وقف عنده دقيقة: ما تجاوزه', () => {
    const r = drive(-250, 1500, (m) => (m > -10 && m < 15 ? 0.2 : 10));
    expect(r.state).toBe('stayed');
  });
  it('الموقع انقطع ٥ دقايق وهو حوله (الجوال مقفول): يمكن دخله', () => {
    const w = newGoWatch();
    watchGo(w, { lat: store.lat - 250 * M, lon: store.lon }, 0, 12, 0, store);
    expect(watchGo(w, { lat: store.lat + 600 * M, lon: store.lon }, 0, 12, 300_000, store)).toBe('stayed');
  });
  it('انقطع وهو ماشي (فتح الخرائط) وتجاوزه: تجاوزه', () => {
    const w = newGoWatch();
    watchGo(w, { lat: store.lat - 250 * M, lon: store.lon }, 0, 12, 0, store);
    expect(watchGo(w, { lat: store.lat + 600 * M, lon: store.lon }, 0, 12, 70_000, store)).toBe('passed');
  });
  it('لفّة قريبة (٣٠٠ م) ورجع: ما تجاوزه', () => {
    const go = drive(-400, 300, () => 12);
    expect(go.state).toBe('going');
    expect(drive(300, 20, () => 12, go.w, go.t).state).toBe('going');
  });

  it('أغراضه ترجع للمحل الجاي، ومرتين بالكثير', () => {
    const t: Trip = { id: 't', startedAt: 0, alerts: 1, notified: {}, askedPassed: [], distanceM: 0 };
    markAlerted(t, ['a'], { id: 'p1', name: 'p1' });
    onGoPassed(t, ['a']);
    expect([t.notified.a, t.wantsOther, t.alerts]).toEqual([undefined, ['a'], 1]);
    markAlerted(t, ['a'], { id: 'p2', name: 'p2' });
    onGoPassed(t, ['a']);
    expect(t.gaveUp).toEqual(['a']);
  });
});
