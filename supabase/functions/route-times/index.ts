// وقت الطريق من Google (Routes API) مع زحمة الحين، لشاشة «رايح لوجهة». المفتاح هنا بس، ونفس مفتاح الأماكن: GOOGLE_PLACES_KEY (رسمي) ولو ما
// فيه GOOGLE_DEMO_KEY (تجربة، ١٠٠ طلب باليوم لـ Routes لحالها). ما تحفظ شي: لا جدول ولا كاش (شروط Google ما تسمح بحفظ الوقت).
// الطلب: { routes: [[{ lat, lon, id?, pass?, heading? }, ...], ...] }: ٤ طرق بالكثير، وكل طريق = طلب Google واحد، وكل نقطة داخل السعودية
// الرد: { times: [{ sec, freeSec, meters } | null, ...], used: كم طلب انصرف, refused?: خلص الحد أو المفتاح مرفوض, why?: رد Google }
import { readAnswer, readRoutes, ROUTE_FIELDS, routesBody, type RoutePoint, type RouteTime } from '../_shared/googleRoutes.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const KEY = Deno.env.get('GOOGLE_PLACES_KEY') || Deno.env.get('GOOGLE_DEMO_KEY') || '';

/** حماية من التكرار الغلط (زر معلّق، أو خلل في التطبيق): حد لكل نسخة شغالة من الدالة، ومفتاح التجربة ١٠٠ باليوم */
const PER_MINUTE = 12;
let recent: number[] = [];

function allow(n: number): boolean {
  const now = Date.now();
  recent = recent.filter((t) => now - t < 60_000);
  if (recent.length + n > PER_MINUTE) return false;
  for (let i = 0; i < n; i++) recent.push(now);
  return true;
}

async function ask(points: RoutePoint[]): Promise<{ time: RouteTime | null; status: number; why?: string }> {
  try {
    const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': ROUTE_FIELDS },
      body: JSON.stringify(routesBody(points)),
      signal: AbortSignal.timeout(9000),
    });
    const body = await r.json().catch(() => null);
    if (r.ok) return { time: readAnswer(body), status: 200 };
    // رسالة Google ما فيها المفتاح، بس نشيل أي شي يشبهه احتياط
    const why = String(body?.error?.message ?? '').replace(/AIza[\w-]+/g, '…').slice(0, 200);
    console.error(`Google Routes ${r.status}: ${why}`);
    return { time: null, status: r.status, why };
  } catch {
    return { time: null, status: 0 };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: { routes?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const routes = readRoutes(body?.routes);
  if (!routes) return json({ error: 'bad routes' }, 400);
  if (!KEY) return json({ error: 'no key' }, 503);
  if (!allow(routes.length)) return json({ error: 'too many', busy: true }, 429);

  const got = await Promise.all(routes.map(ask));
  const bad = got.find((g) => g.status === 429 || g.status === 403);
  const why = got.find((g) => g.why)?.why;
  return json({ times: got.map((g) => g.time), used: routes.length, ...(bad ? { refused: true } : {}), ...(why ? { why } : {}) });
});
