// «المحل مقفل نهائيًا»: TomTom ما يعلّم على المحلات اللي سكّرت، فالمستخدمين يبلّغون.
// report: تبليغ (جوال واحد = تبليغ واحد لكل محل)، undo: يرجع عن تبليغه، list: المحلات المقفلة عند الكل برقمها ومكانها واسمها
// (رقم المحل يختلف بين TomTom وGoogle، فالتطبيق يطابق بالمكان والاسم بعد: src/core/sameStore.ts).
// قاعدة صاحب المشروع «أي شك ما يطلع» (٨ ديسمبر ٢٠٢٦): بلاغ واحد يشيل المحل عند الكل. والتطبيق ما يرسل البلاغ إلا والجوال عند المحل
// (١٥٠ م)، والبلاغ من بعيد يشيله عند المبلّغ بس. قبلها كان ٣ شبكات مختلفة.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const REPORTS_TO_CLOSE = 1;

interface Body {
  action?: 'report' | 'undo' | 'list';
  placeId?: string;
  name?: string;
  device?: string;
  lat?: number;
  lon?: number;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

/** بصمة الشبكة بدل عنوانها: نعرف إن التبليغين من شبكة وحدة بدون ما نحفظ العنوان */
async function ipHash(req: Request): Promise<string> {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`alatareeq:${ip}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

interface Closed {
  id: string;
  name: string | null;
  lat: number | null;
  lon: number | null;
}

/** المحلات اللي بلّغ عنها `REPORTS_TO_CLOSE` شبكات مختلفة أو أكثر */
async function closedPlaces(): Promise<Closed[]> {
  const { data } = await db.from('closed_reports').select('place_id, ip_hash, name, lat, lon');
  const byId = new Map<string, { nets: Set<string>; place: Closed }>();
  for (const r of data ?? []) {
    const e = byId.get(r.place_id) ?? { nets: new Set<string>(), place: { id: r.place_id, name: null, lat: null, lon: null } };
    e.nets.add(r.ip_hash);
    e.place.name ??= r.name;
    if (e.place.lat === null && r.lat !== null) { e.place.lat = r.lat; e.place.lon = r.lon; }
    byId.set(r.place_id, e);
  }
  return [...byId.values()].filter((e) => e.nets.size >= REPORTS_TO_CLOSE).map((e) => e.place);
}

const coord = (v: unknown, min: number, max: number) => (typeof v === 'number' && v >= min && v <= max ? v : null);

const ID_RE = /^[\w:.-]{1,80}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }

  if (body.action === 'list') {
    const places = await closedPlaces();
    return json({ closed: places.map((p) => p.id), places });
  }

  const placeId = body.placeId ?? '';
  const device = body.device ?? '';
  if (!ID_RE.test(placeId) || !ID_RE.test(device)) return json({ error: 'bad id' }, 400);

  if (body.action === 'undo') {
    await db.from('closed_reports').delete().eq('place_id', placeId).eq('device', device);
    return json({ ok: true });
  }
  if (body.action === 'report') {
    const { error } = await db.from('closed_reports').upsert({
      place_id: placeId, device, ip_hash: await ipHash(req), name: (body.name ?? '').slice(0, 120) || null,
      lat: coord(body.lat, 16, 33), lon: coord(body.lon, 34, 56),
    });
    if (error) return json({ error: 'save failed' }, 500);
    return json({ ok: true, closed: (await closedPlaces()).some((p) => p.id === placeId) });
  }
  return json({ error: 'bad action' }, 400);
});
