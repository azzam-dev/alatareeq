import { describe, expect, it } from 'vitest';
import { hasTraffic, readAnswer, readRoutes, routesBody } from './googleRoutes';

const a = { lat: 24.74, lon: 46.65 };
const b = { lat: 24.78, lon: 46.73 };

describe('طلب وقت الطريق من Google', () => {
  it('يرفض اللي برا السعودية، والزايد عن الحد، والغلط', () => {
    expect(readRoutes([[a, b]])).toEqual([[a, b]]);
    expect(readRoutes([[a, { lat: 51.5, lon: -0.1 }]])).toBeNull();
    expect(readRoutes([[a, b], [a, b], [a, b], [a, b], [a, b]])).toBeNull();
    expect(readRoutes([Array(13).fill(a)])).toBeNull();
    expect(readRoutes([[a]])).toBeNull();
    expect(readRoutes([[a, { lat: '24', lon: 46 }]])).toBeNull();
    expect(readRoutes(null)).toBeNull();
  });
  it('رقم مكان غريب ينشال، ونقطة المرور تبقى', () => {
    expect(readRoutes([[a, { ...b, id: 'x y"' }]])).toEqual([[a, b]]);
    expect(readRoutes([[a, { ...b, pass: true, heading: 91.6 }, b]])![0][1]).toEqual({ ...b, pass: true, heading: 92 });
  });
  it('محل = وقوف، ونقطة المرور بدون وقوف، والزحمة مطلوبة', () => {
    const body = routesBody([a, { ...a, id: 'ChIJ1234567890' }, { ...b, pass: true, heading: 90 }, b]);
    expect(body.routingPreference).toBe('TRAFFIC_AWARE');
    expect(body.intermediates).toEqual([
      { placeId: 'ChIJ1234567890' },
      { via: true, location: { latLng: { latitude: b.lat, longitude: b.lon }, heading: 90 } },
    ]);
    expect(routesBody([a, b])).not.toHaveProperty('intermediates');
  });
  it('يقرأ الوقتين، ويعرف هل الزحمة داخلة', () => {
    const t = readAnswer({ routes: [{ duration: '1380s', staticDuration: '900s', distanceMeters: 14000 }] })!;
    expect(t).toEqual({ sec: 1380, freeSec: 900, meters: 14000 });
    expect(hasTraffic([t, null])).toBe(true);
    expect(hasTraffic([{ ...t, freeSec: 1380 }])).toBe(false);
    expect(readAnswer({ routes: [] })).toBeNull();
    expect(readAnswer({ error: {} })).toBeNull();
  });
});
