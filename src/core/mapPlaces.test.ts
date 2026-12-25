import { describe, expect, it } from 'vitest';
import { readTile, tilesFor } from './mapPlaces';

// بلاطة صغيرة نكتبها يدوي بنفس الصيغة
const vi = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...vi(Math.floor(n / 128))]);
const msg = (f: number, b: number[]) => [...vi(f * 8 + 2), ...vi(b.length), ...b];
const num = (f: number, n: number) => [...vi(f * 8), ...vi(n)];
const str = (f: number, s: string) => msg(f, [...new TextEncoder().encode(s)]);

function layer(name: string, feats: { tags: Record<string, string | number>; x: number; y: number }[]) {
  const keys: string[] = []; const vals: (string | number)[] = [];
  const at = <T,>(list: T[], v: T) => { if (!list.includes(v)) list.push(v); return list.indexOf(v); };
  const body = feats.flatMap((f) => msg(2, [
    ...msg(2, Object.entries(f.tags).flatMap(([k, v]) => [...vi(at(keys, k)), ...vi(at(vals, v))])),
    ...num(3, 1), ...msg(4, [9, ...vi(f.x * 2), ...vi(f.y * 2)]),
  ]));
  return msg(3, [...num(15, 2), ...str(1, name), ...body, ...keys.flatMap((k) => str(3, k)),
    ...vals.flatMap((v) => msg(4, typeof v === 'string' ? str(1, v) : num(4, v))), ...num(5, 4096)]);
}
const T = { z: 14, x: 10316, y: 7024 };

describe('محلات خريطة الاختيار', () => {
  it('يقرا المحل: اسمه العربي ونوعه ومكانه', () => {
    const got = readTile(new Uint8Array(layer('poi', [{ tags: { name: 'Dunkin', 'name:ar': 'دانكن', class: 'cafe', subclass: 'cafe', rank: 7 }, x: 2048, y: 2048 }])), T);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ name: 'دانكن', kind: 'مقهى', rank: 7 });
    expect(got[0].lon).toBeCloseTo(((T.x + 0.5) / 2 ** 14) * 360 - 180, 6);
    expect(tilesFor({ zoom: 16, south: got[0].lat, north: got[0].lat, west: got[0].lon, east: got[0].lon })).toEqual([T]);
  });
  it('بدون اسم أو محطة باص أو طبقة ثانية: ما ينقرا', () => {
    const bytes = [...layer('transportation', [{ tags: { name: 'شارع' }, x: 1, y: 1 }]), ...layer('poi', [
      { tags: { class: 'shop' }, x: 1, y: 1 }, { tags: { name: 'موقف', class: 'bus' }, x: 1, y: 1 }, { tags: { name: 'محل', class: 'غريب' }, x: 1, y: 1 }])];
    expect(readTile(new Uint8Array(bytes), T).map((p) => [p.name, p.kind])).toEqual([['محل', '']]);
  });
  it('المعلم الكبير قبل المحل الصغير، والاسم الإنجليزي لو ما فيه عربي', () => {
    const [a, b] = readTile(new Uint8Array(layer('poi', [
      { tags: { name: 'Small', class: 'shop', rank: 1 }, x: 1, y: 1 }, { tags: { name: 'Mall', class: 'shop', subclass: 'mall', rank: 60 }, x: 1, y: 1 }])), T);
    expect(a.name).toBe('Small');
    expect(b.rank).toBeLessThan(a.rank);
  });
  it('بعيد: ما يطلب بلاط، وله حد', () => {
    expect(tilesFor({ zoom: 11, south: 24, north: 25, west: 46, east: 47 })).toEqual([]);
    expect(tilesFor({ zoom: 14, south: 24, north: 25, west: 46, east: 47 })).toHaveLength(16);
  });
});
