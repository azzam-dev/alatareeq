// «المحل مقفل نهائيًا»: مصادر الأماكن ما تعلّم على المحلات اللي سكّرت، فالمستخدمين يبلّغون والدعم يتأكد.
// report: بلاغ للدعم (جوال واحد = بلاغ واحد لكل محل)، undo: يسحب بلاغه، status: وش رد الدعم على بلاغات هالجوال،
// list: المحلات اللي أكد الدعم إنها مقفلة، برقمها ومكانها واسمها (رقم المحل يختلف بين TomTom وGoogle، فالتطبيق يطابق بالمكان
// والاسم بعد: src/core/sameStore.ts).
// قاعدة صاحب المشروع (٣١ ديسمبر ٢٠٢٦): البلاغ لحاله ما يشيل المحل، لا عند الكل ولا عند المبلّغ. الدعم يبقيه أو يشيله (`support_decide`،
// وصفحته mobile/public/support.html). قبلها كان بلاغ واحد من عند المحل يشيله عند الكل.
import { createClient } from 'jsr:@supabase/supabase-js@2';

/** بلاغات باليوم: للجوال، وللشبكة كلها (بيت أو مكتب فيه أكثر من جوال) */
const MAX_DEVICE = 10;
const MAX_NET = 30;

interface Body {
  action?: 'report' | 'undo' | 'list' | 'status';
  placeId?: string;
  name?: string;
  branch?: string;
  note?: string;
  onSite?: boolean;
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

/** بصمة الشبكة بدل عنوانها: للحد باليوم بدون ما نحفظ العنوان */
async function ipHash(req: Request): Promise<string> {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`alatareeq:${ip}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

const coord = (v: unknown, min: number, max: number) => (typeof v === 'number' && v >= min && v <= max ? v : null);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null;

const ID_RE = /^[\w:.-]{1,80}$/;
const DEVICE_RE = /^[\w-]{1,40}$/;

/** وصل حد اليوم؟ لو العد نفسه تعطل نسمح */
async function full(column: 'device' | 'ip_hash', value: string, max: number): Promise<boolean> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await db.from('closed_reports').select('place_id', { count: 'exact', head: true }).eq(column, value).gte('created_at', since);
  return (count ?? 0) >= max;
}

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
    // حذف البلاغات اللي خلصت مدتها. لو تعطل ما يوقف القائمة
    await db.rpc('purge_answered_reports');
    const { data, error } = await db.from('closed_reviews').select('place_id, name, lat, lon').eq('status', 'closed');
    // قائمة ناقصة ترجّع محلات مقفلة: الأحسن التطبيق يبقى على آخر قائمة عنده
    if (error) return json({ error: 'read failed' }, 500);
    const places = (data ?? []).map((r) => ({ id: r.place_id, name: r.name, lat: r.lat, lon: r.lon }));
    return json({ closed: places.map((p) => p.id), places });
  }

  const device = body.device ?? '';
  // `unknown`: جوال ما قدر يحفظ رقمه، ومعه غيره بنفس الاسم
  if (!DEVICE_RE.test(device)) return json({ error: 'bad id' }, 400);

  if (body.action === 'status') {
    if (device === 'unknown') return json({ reports: [] });
    const { data: mine, error } = await db.from('closed_reports').select('place_id, created_at').eq('device', device);
    if (error) return json({ error: 'read failed' }, 500);
    if (!mine?.length) return json({ reports: [] });
    const { data: reviews, error: failed } = await db.from('closed_reviews').select('place_id, status, decided_at').in('place_id', mine.map((r) => r.place_id));
    if (failed) return json({ error: 'read failed' }, 500);
    const byId = new Map((reviews ?? []).map((v) => [v.place_id, v]));
    return json({
      reports: mine.map((r) => {
        const v = byId.get(r.place_id);
        // «فاتح» على بلاغ أقدم من هذا ما يجاوب هذا
        const answered = v && (v.status === 'closed' || Date.parse(v.decided_at) >= Date.parse(r.created_at));
        return { id: r.place_id, status: answered ? v.status : 'wait' };
      }),
    });
  }

  const placeId = body.placeId ?? '';
  if (!ID_RE.test(placeId)) return json({ error: 'bad id' }, 400);

  if (body.action === 'undo') {
    await db.from('closed_reports').delete().eq('place_id', placeId).eq('device', device);
    return json({ ok: true });
  }
  if (body.action === 'report') {
    const { data: review } = await db.from('closed_reviews').select('status').eq('place_id', placeId).maybeSingle();
    if (review?.status === 'closed') return json({ ok: true, status: 'closed', closed: true });
    const net = await ipHash(req);
    if ((await full('device', device, MAX_DEVICE)) || (await full('ip_hash', net, MAX_NET))) return json({ error: 'too many' }, 429);
    const { error } = await db.from('closed_reports').upsert({
      place_id: placeId, device, ip_hash: net, name: text(body.name, 120), branch: text(body.branch, 120), note: text(body.note, 200),
      // النسخة القديمة من التطبيق ما ترسلها، وكانت ما تبلّغ إلا من عند المحل
      on_site: body.onSite !== false, lat: coord(body.lat, 16, 33), lon: coord(body.lon, 34, 56), created_at: new Date().toISOString(),
    });
    if (error) return json({ error: 'save failed' }, 500);
    return json({ ok: true, status: 'wait', closed: false });
  }
  return json({ error: 'bad action' }, 400);
});
