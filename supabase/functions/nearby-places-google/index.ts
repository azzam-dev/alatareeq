// أماكن Google Places (New) للمربعات اللي قدام السائق، بنفس طلب ورد nearby-places (TomTom) عشان التطبيق ما يتغير إلا الرابط.
// المحفوظ (أحدث من ٣٠ يوم، حد شروط Google) يرجع على طول، والناقص نسأل عنه Google ونحفظه للكل في google_tiles.
// قاعدة صاحب المشروع «أي شك ما يطلع»: المكان اللي حالته غير «شغال» ما ينحفظ أصلًا (googleToTile).
// المفتاح: GOOGLE_PLACES_KEY (رسمي) ولو ما فيه GOOGLE_DEMO_KEY (تجربة، ١٠٠ طلب باليوم). لو خلص الحد أو انرفض: الباقي pending.
// الطلب: { tiles: ["1834:3113", ...], categories: ["pharmacy", ...] }
// الرد: { places: TilePlace[], done: ["1834:3113|pharmacy", ...], pending: عدد اللي ما لحقنا }
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  combineGoogleCategories, GOOGLE_FIELD_MASK, GOOGLE_MAX_RESULTS, GOOGLE_TTL_DAYS, GOOGLE_TYPES, googleToTile, googleTypesFor,
  searchCircles, type GooglePlace, type SearchCircle,
} from '../_shared/googlePlaces.ts';
import { isTileId, type TilePlace } from '../_shared/placeTiles.ts';
import type { CategoryId } from '../_shared/types.ts';

/** حدود الطلب الواحد. مفتاح التجربة ١٠٠ طلب باليوم للتطبيق كله، فنقلل الأسئلة لكل طلب */
const MAX_TILES = 30;
const MAX_CATEGORIES = 8;
const MAX_FETCHES = 8;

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

/** سؤال Nearby Search واحد. يرجّع النتائج، وهل وصلت حد الـ٢٠ */
async function ask(circle: SearchCircle, categories: CategoryId[]): Promise<{ places: GooglePlace[]; full: boolean }> {
  const r = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': GOOGLE_FIELD_MASK },
    body: JSON.stringify({
      includedTypes: googleTypesFor(categories),
      maxResultCount: GOOGLE_MAX_RESULTS,
      languageCode: 'ar',
      regionCode: 'SA',
      locationRestriction: { circle: { center: { latitude: circle.lat, longitude: circle.lon }, radius: circle.radiusM } },
    }),
  });
  if (r.status === 429 || r.status === 403) throw new Refused(`Google ${r.status}`);
  if (!r.ok) throw new Error(`Google ${r.status}`);
  const places = ((await r.json()).places ?? []) as GooglePlace[];
  return { places, full: places.length >= GOOGLE_MAX_RESULTS };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: { tiles?: unknown; categories?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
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
      try {
        fetches++;
        const got = await ask(searchCircles(tile)[0], group);
        if (!got.full) {
          await save(tile, googleToTile(got.places, tile, group));
          continue;
        }
        // وصل حد الـ٢٠: كل نوع لحاله، ولو النوع لحاله وصله نقسم المربع أرباع
        for (const cat of group) {
          const one = group.length === 1 ? got : (fetches++, await ask(searchCircles(tile)[0], [cat]));
          if (!one.full) { await save(tile, googleToTile(one.places, tile, [cat])); continue; }
          const all = [...one.places];
          for (const q of searchCircles(tile, true)) {
            fetches++;
            all.push(...(await ask(q, [cat])).places);
          }
          await save(tile, googleToTile(all, tile, [cat]));
        }
      } catch (e) {
        if (e instanceof Refused) refused = true;
        pending += group.length;
      }
    }
  }
  return json({ places, done, pending, ...(refused && KEY ? { refused: true } : {}), ...(!KEY ? { error: 'no key' } : {}) });
});
