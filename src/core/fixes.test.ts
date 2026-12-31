import { describe, expect, it } from 'vitest';
import { steadyInside, STEADY_MS, type DetourWatch } from './detour';
import { MAX_TURNED, markAlerted, onTurnedAway, preGate, releaseOnPass, turnedBefore } from './gate';
import { FixFilter, type Sample } from './motion';
import { DEFAULT_SETTINGS, type Trip } from './types';

const M = 1 / 111_195;
const at = (sec: number, m: number, more: Partial<Sample> = {}): Sample => ({ lat: 24.7 + m * M, lon: 46.7, t: sec * 1000, accuracy: 10, ...more });

describe('المواقع الغلط ما توصل المحرك', () => {
  it('سواقة عادية تمر كلها، حتى ١٤٠ كم/س', () => {
    const f = new FixFilter();
    for (let s = 0; s < 30; s++) expect(f.check(at(s, s * 39))).toBe('ok');
  });
  it('موقع تقريبي («الموقع الدقيق» مقفل)', () => {
    expect(new FixFilter().check(at(0, 0, { accuracy: 2500 }))).toBe('coarse');
    expect(new FixFilter().check(at(0, 0, { accuracy: null }))).toBe('ok');
  });
  it('إحداثيات ما تنفع', () => {
    for (const bad of [{ lat: NaN }, { lat: 0, lon: 0 }, { lat: 91 }, { lon: 200 }, { t: NaN }]) expect(new FixFilter().check({ ...at(0, 0), ...bad })).toBe('bad');
  });
  it('قفزة وحدة تنشال، والمكان الجديد ينقبل لو ثبت', () => {
    const f = new FixFilter();
    f.check(at(0, 0));
    expect(f.check(at(1, 3000))).toBe('bad');
    expect(f.check(at(2, 30))).toBe('ok');
    expect([3, 4, 5].map((s) => f.check(at(s, 9000 + s * 10)))).toEqual(['bad', 'bad', 'moved']);
    expect(f.check(at(6, 9060))).toBe('ok');
  });
  it('بعد انقطاع: المسافة معقولة مع الوقت', () => {
    const f = new FixFilter();
    f.check(at(0, 0));
    expect(f.check(at(300, 8000))).toBe('ok');
  });
  it('موقع قديم وصل متأخر ينشال، وتغيّر الساعة ما يوقفنا', () => {
    const f = new FixFilter();
    f.check(at(500, 0));
    expect(f.check(at(498, 0))).toBe('bad');
    expect(f.check(at(100, 0))).toBe('ok');
  });
});

describe('محل بعيد عن خطك وصار على طريقك', () => {
  it('أول مرة نشوفه داخل الحد: على طول', () => {
    expect(steadyInside({ out: false }, true, 0)).toBe(true);
  });
  it('كان برّا: ينبه بعد ما يثبت، ولفّة سريعة لا', () => {
    const w: DetourWatch = { out: false };
    expect(steadyInside(w, false, 0)).toBe(false);
    expect(steadyInside(w, true, 1000)).toBe(false);
    expect(steadyInside(w, false, 3000)).toBe(false);
    expect(steadyInside(w, true, 4000)).toBe(false);
    expect(steadyInside(w, true, 4000 + STEADY_MS)).toBe(true);
  });
});

describe('لفّيت قبل المحل اللي نبهناك عنه', () => {
  const trip = (): Trip => ({ id: 't', startedAt: 0, alerts: 0, notified: {}, askedPassed: [], distanceM: 0 });
  const alert = (t: Trip, ids: string[], place: string) => { t.alerts += 1; markAlerted(t, ids, { id: place, name: place }); };

  it('مريت من عنده غير لفّيت قبله', () => {
    expect(turnedBefore(20, 25)).toBe(false);
    expect(turnedBefore(200, 230)).toBe(false);
    expect(turnedBefore(-20, 400)).toBe(true);
  });

  it('ما ينحسب من حد المشوار ولا على الغرض', () => {
    const t = trip();
    alert(t, ['a'], 'p1');
    expect(onTurnedAway(t, ['a'])).toBe(true);
    expect(releaseOnPass(t, 'p1')).toEqual(['a']);
    expect([t.alerts, t.itemAlerts?.a]).toEqual([0, 0]);
  });

  it('مرة لكل غرض ومرتين لكل مشوار، فما يصير إزعاج', () => {
    const t = trip();
    for (const [id, p] of [['a', 'p1'], ['a', 'p2'], ['b', 'p3'], ['c', 'p4']]) { alert(t, [id], p); onTurnedAway(t, [id]); releaseOnPass(t, p); }
    expect(t.turned).toBe(MAX_TURNED);
    expect(t.alerts).toBe(2);
  });

  it('مجموع اللي يسمعه ما يعدي ٦', () => {
    const t = { ...trip(), alerts: 4, turned: 2 };
    const ctx = { now: 1e9, trip: t, settings: { ...DEFAULT_SETTINGS, maxAlertsPerTrip: 6, quietEnabled: false } };
    expect(preGate({ angle: 0, along: 600, speedMs: 15 }, ctx)).toBe('budget');
    expect(preGate({ angle: 0, along: 600, speedMs: 15 }, { ...ctx, trip: { ...t, alerts: 3 } })).toBe(null);
  });
});
