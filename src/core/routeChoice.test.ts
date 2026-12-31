import { describe, expect, it } from 'vitest';
import type { LatLon } from './geo';
import { distinct, mainRoads, ownPart, passesThrough, sameAround, shapePoint, sharedPart, sidePoints, autoPick } from './routeChoice';
import { makeLine, nearOnLine, type Ahead, type Need } from './tripPlan';
import type { Place, Reminder } from './types';

const KY = 111_320;
const KX = KY * Math.cos((24.7 * Math.PI) / 180);
/** نقطة بالمتر: شرق وشمال */
const at = (x: number, y: number): LatLon => ({ lat: 24.7 + y / KY, lon: 46.6 + x / KX });
const path = (...pts: [number, number][]) => {
  const out: LatLon[] = [];
  pts.forEach(([x, y], i) => {
    if (!i) { out.push(at(x, y)); return; }
    const [a, b] = pts[i - 1];
    const n = Math.ceil(Math.hypot(x - a, y - b) / 50);
    for (let k = 1; k <= n; k++) out.push(at(a + ((x - a) * k) / n, b + ((y - b) * k) / n));
  });
  return makeLine(out, out.map((_, i) => i * 4));
};

const straight = path([0, 0], [10_000, 0]);
const north = path([0, 0], [1000, 0], [1000, 3000], [9000, 3000], [9000, 0], [10_000, 0]);
const nearly = path([0, 0], [4500, 0], [4500, 200], [5500, 200], [5500, 0], [10_000, 0]);

describe('طرق مختلفة', () => {
  it('الطريق اللي يشارك الأول كله تقريبًا ما ينعد اختيار، واللي يفرق ينعد', () => {
    expect(sharedPart(nearly, straight)).toBeGreaterThan(0.8);
    expect(sharedPart(north, straight)).toBeLessThan(0.3);
    const got = distinct([{ line: straight, duration: 600 }, { line: nearly, duration: 610 }, { line: north, duration: 800 }]);
    expect(got.map((r) => r.duration)).toEqual([600, 800]);
  });
  it('الطريق الأطول بواجد ما ينعرض', () => {
    expect(distinct([{ line: straight, duration: 600 }, { line: north, duration: 900 }])).toHaveLength(1);
  });
  it('نفس الشارع بالعكس مو نفس الطريق', () => {
    expect(sharedPart(path([10_000, 0], [0, 0]), straight)).toBeLessThan(0.1);
  });
  it('القطعة اللي تخص الطريق لحاله', () => {
    const [a, b] = ownPart(north, [straight])!;
    expect(a).toBeGreaterThan(900);
    expect(b).toBeLessThan(north.length - 900);
    expect(ownPart(straight, [straight])).toBeNull();
  });
  it('نقاط على جنبين الطريق، والمشوار القصير بدون', () => {
    const [r, l] = sidePoints(straight);
    expect(r.lat).toBeLessThan(24.7);
    expect(l.lat).toBeGreaterThan(24.7);
    expect(nearOnLine(straight, r).offM).toBeCloseTo(1500, -2);
    expect(sidePoints(path([0, 0], [2000, 0]))).toEqual([]);
  });
  it('دخلة حارة والرجعة منها ما تنعد طريق', () => {
    expect(passesThrough(north, 5000)).toBe(true);
    expect(passesThrough(path([0, 0], [5000, 0], [5000, 5000]), 4950)).toBe(true); // لفّة عادية
    expect(passesThrough(path([0, 0], [5000, 0], [5000, 600], [5030, 600], [5030, 0], [10_000, 0]), 5600)).toBe(false);
  });
});

describe('نقطة تثبيت الطريق في خرائط Google', () => {
  it('في القطعة اللي تخصه، وباتجاه السير', () => {
    const p = shapePoint(north, [straight], [])!;
    expect(nearOnLine(straight, p).offM).toBeGreaterThan(1000);
    expect(Math.round(p.heading / 90)).toBe(1);
  });
  it('ما نحتاجها لو محل من محلاته في نفس القطعة، ولا لو ما فيه طريق ثاني', () => {
    expect(shapePoint(north, [straight], [at(5000, 2950)])).toBeNull();
    expect(shapePoint(north, [], [])).toBeNull();
    expect(shapePoint(north, [straight], [at(9900, 20)])).not.toBeNull();
  });
});

describe('اسم الطريق', () => {
  it('أهم شارعين بترتيبها، والفرعي مع أصله، واللي ما يشاركه أحد أول', () => {
    const spans = [
      { name: 'شارع البداية', meters: 1000 }, { name: 'طريق العروبة', meters: 3000 }, { name: 'الدائري الشمالي الفرعي', meters: 2000 },
      { name: 'الدائري الشمالي', meters: 6000 }, { name: '', meters: 4000 },
    ];
    expect(mainRoads(north, spans, [straight])).toEqual(['طريق العروبة', 'الدائري الشمالي']);
    expect(mainRoads(straight, [], [])).toEqual([]);
    expect(mainRoads(straight, [{ name: 'طريق الإمام سعود بن عبد العزيز', meters: 5000 }, { name: 'الإمام سعود بن عبدالعزيز', meters: 4000 }]))
      .toEqual(['طريق الإمام سعود بن عبد العزيز']);
  });
});

const place = (id: string, ...categories: Place['categories']): Place => ({ id, name: id, lat: 24.7, lon: 46.65, categories, brands: [] });
const need = (key: string, ...categories: Place['categories']): Need => {
  const target = { kind: 'category' as const, categories };
  return { key, target, searchable: true, reminders: [{ id: key, title: key, target, trigger: 'pass', status: 'active', createdAt: 1 } as unknown as Reminder] };
};
const ahead = (p: Place, extraSec: number, turnsBack = false): Ahead => ({
  place: p, alongM: 1000, offM: 20, detourSec: 0, right: true, outside: false, corner: false, drive: { extraSec, extraM: 0, turnsBack },
});

describe('أحسن محل لكل غرض', () => {
  const g = need('g', 'grocery');
  const ph = need('ph', 'pharmacy');
  it('الأقل وقت، والمحل اللي يكفي لغرضين بدل محلين', () => {
    const both = place('both', 'grocery', 'pharmacy');
    const a = place('a', 'grocery');
    const b = place('b', 'pharmacy');
    expect(autoPick([{ need: g, options: [ahead(a, 10)] }, { need: ph, options: [ahead(b, 10)] }])).toEqual({ g: a, ph: b });
    expect(autoPick([{ need: g, options: [ahead(a, 10), ahead(both, 60)] }, { need: ph, options: [ahead(b, 10), ahead(both, 60)] }]))
      .toEqual({ g: both, ph: both });
  });
  it('بدون محل قدامك: يبقى فاضي، والممنوع ياخذ غيره', () => {
    const a = place('a', 'grocery');
    const c = place('c', 'grocery');
    expect(autoPick([{ need: g, options: [] }])).toEqual({});
    expect(autoPick([{ need: g, options: [ahead(a, 10), ahead(c, 100)] }], new Set(['a']))).toEqual({ g: c });
    expect(autoPick([{ need: g, options: [ahead(a, 10, true)] }])).toEqual({});
  });
});

describe('نفس الشارع في طريقين: حكم واحد', () => {
  it('قبل ما يفترقون نفسه، وعند الافتراق لا', () => {
    const p = { ...at(200, 30) };
    const far = path([0, 0], [8000, 0], [8000, 3000]);
    const q = { ...at(3000, 30) };
    expect(sameAround(straight, nearOnLine(straight, q), far, nearOnLine(far, q))).toBe(true);
    expect(sameAround(straight, nearOnLine(straight, p), north, nearOnLine(north, p))).toBe(false);
  });
});
