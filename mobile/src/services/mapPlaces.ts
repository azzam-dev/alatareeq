import { readTile, tilesFor, type MapPlace, type MapView } from '../../../src/core/mapPlaces';
import { fetchWithin } from './net';

/** محلات خريطة الاختيار: مجانية وبدون مفتاح، وما لها علاقة بطلبات Google. البلاطة تنجاب مرة وحدة */
const META = 'https://tiles.openfreemap.org/planet';
const cache = new Map<string, Promise<MapPlace[]>>();
let base: Promise<string> | null = null;

/** عنوان البلاط فيه تاريخ النسخة، فناخذه منهم */
function template(): Promise<string> {
  base ??= fetchWithin(META).then((r) => r.json()).then((j: { tiles?: string[] }) => {
    const url = j.tiles?.[0];
    if (!url?.startsWith('https://tiles.openfreemap.org/')) throw new Error('عنوان البلاط غير معروف');
    return url;
  });
  base.catch(() => { base = null; });
  return base;
}

/** `null` = ما وصلنا للخدمة */
export async function placesIn(view: MapView): Promise<MapPlace[] | null> {
  const tiles = tilesFor(view);
  if (!tiles.length) return [];
  const got = await Promise.all(tiles.map((t) => {
    const key = `${t.z}/${t.x}/${t.y}`;
    let p = cache.get(key);
    if (!p) {
      p = template().then((u) => fetchWithin(u.replace('{z}/{x}/{y}', key))).then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return readTile(new Uint8Array(await r.arrayBuffer()), t);
      });
      cache.set(key, p);
      p.catch(() => cache.delete(key));
      if (cache.size > 120) cache.delete(cache.keys().next().value!);
    }
    return p.catch(() => null);
  }));
  if (got.every((g) => !g)) return null;
  // الظاهر على الشاشة بس، والأهم أول
  return got.flatMap((g) => g ?? [])
    .filter((p) => p.lat > view.south && p.lat < view.north && p.lon > view.west && p.lon < view.east)
    .sort((a, b) => a.rank - b.rank).slice(0, 250);
}
