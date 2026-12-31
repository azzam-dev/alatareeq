import { describe, expect, it } from 'vitest';
import { LocationPowerWatch, PARK_AFTER_MS } from './locationPower';
import type { Sample } from './motion';

const NOW = 1_800_000_000_000;
/** متر شمال ← درجة */
const north = (m: number) => 24.7 + m / 111_320;
const at = (m: number, sec: number, more: Partial<Sample> = {}): Sample => ({ lat: north(m), lon: 46.67, t: NOW + sec * 1000, speed: 0, accuracy: 10, ...more });

const parked = () => {
  const w = new LocationPowerWatch();
  w.reset(NOW);
  w.fix(at(0, 0));
  w.tick(NOW + PARK_AFTER_MS);
  return w;
};

describe('هدوء الموقع وهو واقف', () => {
  it('يسوق: كامل', () => {
    const w = new LocationPowerWatch();
    w.reset(NOW);
    for (let i = 0; i < 60; i++) expect(w.fix(at(i * 140, i * 10, { speed: 14 }))).toBe('drive');
  });

  it('واقف ٥ دقايق بدون موقع جديد: يهدا', () => {
    const w = new LocationPowerWatch();
    w.reset(NOW);
    w.fix(at(0, 0));
    expect(w.tick(NOW + PARK_AFTER_MS - 1000)).toBe('drive');
    expect(w.tick(NOW + PARK_AFTER_MS)).toBe('parked');
  });

  it('الموقع يرقص حول مكانه: يهدا بعد', () => {
    const w = new LocationPowerWatch();
    w.reset(NOW);
    let p = w.fix(at(0, 0));
    for (let i = 1; i <= 32; i++) p = w.fix(at(i % 2 ? 25 : -20, i * 10));
    expect(p).toBe('parked');
  });

  it('زحمة تمشي ببطء: ما يهدا', () => {
    const w = new LocationPowerWatch();
    w.reset(NOW);
    for (let i = 0; i <= 60; i++) expect(w.fix(at(i * 10, i * 10, { speed: 1 }))).toBe('drive');
  });

  it('مشى بعد الوقوف: يرجع كامل من السرعة أو من المسافة', () => {
    expect(parked().fix(at(30, 400, { speed: 8 }))).toBe('drive');
    expect(parked().fix(at(250, 400, { speed: null, accuracy: 100 }))).toBe('drive');
  });

  it('موقع تقريبي قريب من مكانه: يبقى هادي', () => {
    expect(parked().fix(at(90, 400, { accuracy: 100 }))).toBe('parked');
  });

  it('أول موقع ما وصل: ما يهدا قبله', () => {
    const w = new LocationPowerWatch();
    w.reset(NOW);
    expect(w.tick(NOW + PARK_AFTER_MS * 2)).toBe('drive');
  });
});
