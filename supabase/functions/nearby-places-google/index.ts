// أماكن Google Places (New) للمربعات اللي قدام السائق، بنفس طلب ورد nearby-places (TomTom) عشان التطبيق ما يتغير إلا الرابط.
// المحفوظ (أحدث من ٣٠ يوم، حد شروط Google) يرجع على طول، والناقص نسأل عنه Google ونحفظه للكل في google_tiles.
// قاعدة صاحب المشروع «أي شك ما يطلع»: المكان اللي حالته غير «شغال» ما ينحفظ أصلًا (googleToTile).
// المفتاح: GOOGLE_PLACES_KEY (رسمي) ولو ما فيه GOOGLE_DEMO_KEY (تجربة، ١٠٠ طلب باليوم). لو خلص الحد أو انرفض: الباقي pending.
// الصرفية (قرار صاحب المشروع ٢٤ ديسمبر ٢٠٢٦): طلب واحد لكل مربع فيه كل الفئات، ولو وصل الـ٢٠ طلب ثاني بالكثير لأول فئة ناقصة.
// الطلب: { tiles: ["1834:3113", ...], categories: ["grocery", ...] } والفئات مرتبة بالأكثر استخدامًا عند المستخدم
// الرد: { places: TilePlace[], done: ["1834:3113|pharmacy", ...], pending: عدد اللي ما لحقنا }
// أو براند بالاسم، طلب Google واحد بدون حفظ على السيرفر: { brand: { text: "دانكن", area: "229:388" } }، وبدون منطقة
// { brand: { text, lat, lon } } يبحث في السعودية والأقرب أول. الرد: { places: BrandPlace[], full: وصل حد الـ٢٠ }
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  combineGoogleCategories, extraCategory, GOOGLE_FIELD_MASK, GOOGLE_MAX_RESULTS, GOOGLE_TTL_DAYS, GOOGLE_TYPES, googleToBrand,
  googleToTile, googleTypesFor, searchCircle, type GooglePlace,
} from '../_shared/googlePlaces.ts';
import { areaBounds, isAreaId } from '../_shared/brandAreas.ts';
import { isTileId, type TilePlace } from '../_shared/placeTiles.ts';
import type { CategoryId } from '../_shared/types.ts';

/** حدود الطلب الواحد. مفتاح التجربة ١٠٠ طلب باليوم للتطبيق كله، فنقلل الأسئلة لكل طلب */
const MAX_TILES = 30;
const MAX_CATEGORIES = 40;
const MAX_FETCHES = 8;
const MAX_BRAND_TEXT = 60;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const KEY = Deno.env.get('GOOGLE_PLACES_KEY') || Deno.env.get('GOOGLE_DEMO_KEY') || '';

/** Google رفض (خلص الحد اليومي أو المفتاح موقوف): نوقف الأسئلة لين الطلب الجاي */
class Refused extends Error {}

async function google(method: 'searchNearby' | 'searchText', body: Record<string, unknown>): Promise<GooglePlace[]> {
  const r = await fetch(`https://places.googleapis.com/v1/places:${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': GOOGLE_FIELD_MASK },
    body: JSON.stringify({ languageCode: 'ar', regionCode: 'SA', ...body }),
  });
  if (r.status === 429 || r.status === 403) throw new Refused(`Google ${r.status}`);
  if (!r.ok) throw new Error(`Google ${r.status}`);
  return ((await r.json()).places ?? []) as GooglePlace[];
}

/** سؤال Nearby Search واحد عن كل الفئات المعطاة في المربع. `exact` = بدون الأنواع الغلط (`googleTypesFor`) */
function askTile(tile: string, categories: CategoryId[], exact = false): Promise<GooglePlace[]> {
  const c = searchCircle(tile);
  return google('searchNearby', {
    includedTypes: googleTypesFor(categories, exact),
    maxResultCount: GOOGLE_MAX_RESULTS,
    locationRestriction: { circle: { center: { latitude: c.lat, longitude: c.lon }, radius: c.radiusM } },
  });
}

interface BrandAsk {
  text?: unknown;
  area?: unknown;
  lat?: unknown;
  lon?: unknown;
}

const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;

/** براند بالاسم: طلب Google واحد. في منطقة محددة، أو في السعودية والأقرب للمستخدم أول */
async function searchBrand(b: BrandAsk): Promise<Response> {
  const text = typeof b.text === 'string' ? b.text.trim().slice(0, MAX_BRAND_TEXT) : '';
  if (text.length < 2) return json({ error: 'bad brand' }, 400);
  if (!KEY) return json({ error: 'no key' }, 503);
  let where: Record<string, unknown> = {};
  if (typeof b.area === 'string' && isAreaId(b.area)) {
    const a = areaBounds(b.area);
    where = { locationRestriction: { rectangle: { low: { latitude: a.south, longitude: a.west }, high: { latitude: a.north, longitude: a.east } } } };
  } else if (inRange(b.lat, 16, 33) && inRange(b.lon, 34, 56)) {
    where = { locationBias: { circle: { center: { latitude: b.lat, longitude: b.lon }, radius: 50_000 } } };
  }
  try {
    const got = await google('searchText', { textQuery: text, pageSize: GOOGLE_MAX_RESULTS, ...where });
    return json({ places: googleToBrand(got), full: got.length >= GOOGLE_MAX_RESULTS });
  } catch (e) {
    return e instanceof Refused ? json({ error: 'refused', refused: true }, 429) : json({ error: 'search' }, 502);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: { tiles?: unknown; categories?: unknown; brand?: BrandAsk };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (body.brand && typeof body.brand === 'object') return searchBrand(body.brand);

  const tiles = (Array.isArray(body.tiles) ? body.tiles : []).filter((t): t is string => typeof t === 'string' && isTileId(t))
    .slice(0, MAX_TILES);
  const categories = [...new Set((Array.isArray(body.categories) ? body.categories : [])
    .filter((c): c is CategoryId => typeof c === 'string' && (c as CategoryId) in GOOGLE_TYPES))]
    .slice(0, MAX_CATEGORIES);
  if (!tiles.length || !categories.length) return json({ places: [], done: [], pending: 0 });

  const since = new Date(Date.now() - GOOGLE_TTL_DAYS * 86_400_000).toISOString();
  const { data: cached } = await db.from('google_tiles').select('tile, category, places')
    .in('tile', tiles).in('category', categories).gte('fetched_at', since);
  const have = new Set((cached ?? []).map((r) => `${r.tile}|${r.category}`));
  const done = [...have];
  const places: TilePlace[] = (cached ?? []).flatMap((r) => r.places as TilePlace[]);

  const save = async (tile: string, byCategory: Map<CategoryId, TilePlace[]>) => {
    const now = new Date().toISOString();
    await db.from('google_tiles').upsert([...byCategory].map(([category, list]) => ({ tile, category, places: list, fetched_at: now })));
    for (const [category, list] of byCategory) {
      places.push(...list);
      done.push(`${tile}|${category}`);
    }
  };

  // المربعات مرتبة بالأقرب من التطبيق، فنجيب الأقرب أول
  let fetches = 0;
  let pending = 0;
  let refused = !KEY;
  for (const tile of tiles) {
    const missing = categories.filter((c) => !have.has(`${tile}|${c}`));
    if (!missing.length) continue;
    // الفئة اللي ما لها نوع عند Google (عطور، نظارات، خضار…) تنحفظ فاضية عشان ما ننسأل عنها كل مرة
    const noType = missing.filter((c) => !GOOGLE_TYPES[c]);
    if (noType.length) await save(tile, new Map(noType.map((c) => [c, []])));

    for (const group of combineGoogleCategories(missing)) {
      if (refused || fetches >= MAX_FETCHES) { pending += group.length; continue; }
      let got: GooglePlace[];
      try {
        fetches++;
        got = await askTile(tile, group);
      } catch (e) {
        if (e instanceof Refused) refused = true;
        pending += group.length;
        continue;
      }
      // فيه محلات ما طلعت: طلب ثاني وأخير للفئة الأكثر استخدامًا. لو انرفض نكمل باللي وصل
      const top = extraCategory(group, got.length);
      if (top && fetches < MAX_FETCHES) {
        try {
          fetches++;
          got = [...got, ...await askTile(tile, [top], true)];
        } catch (e) {
          if (e instanceof Refused) refused = true;
        }
      }
      await save(tile, googleToTile(got, tile, group));
    }
  }
  return json({ places, done, pending, ...(refused && KEY ? { refused: true } : {}), ...(!KEY ? { error: 'no key' } : {}) });
});
