// رسائل الدعم من التطبيق: سؤال ومشكلة واقتراح وغيرها، والرد يرجع في التطبيق نفسه.
// key: مفتاح جديد لجوال ما عنده (يطلع من هنا لأن العشوائي في تطبيق الجوال ضعيف)، send: رسالة جديدة أو تكملة، list: محادثات هالجوال بردودها، drop: يحذف وحدة منها أو كلها.
// بدون حساب: الجوال عنده مفتاح عشوائي طويل (`mobile/src/services/supportChat.ts`)، وفي القاعدة بصمته بس. الدعم يشوف المحادثة وما يشوف مين صاحبها.
// الحدود والحفظ في `support_send` (supabase/migrations/20261231020000_support_messages.sql). رد الدعم من صفحته مباشرة، مو من هنا.
import { createClient } from 'jsr:@supabase/supabase-js@2';

interface Body {
  action?: 'key' | 'send' | 'list' | 'drop';
  key?: string;
  id?: string;
  ticket?: string;
  kind?: string;
  body?: string;
  about?: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

async function print(s: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** بصمة الشبكة بدل عنوانها، نفسها في `closed-places` */
const net = async (req: Request) =>
  (await print(`alatareeq:${(req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'}`)).slice(0, 32);

const KEY_RE = /^[0-9a-f]{48}$/;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KINDS = ['question', 'problem', 'idea', 'other'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let b: Body;
  try {
    b = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (b?.action === 'key') return json({ key: [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('') });
  if (typeof b?.key !== 'string' || !KEY_RE.test(b.key)) return json({ error: 'bad key' }, 400);
  const owner = await print(`alatareeq:support:${b.key}`);
  if (b.ticket !== undefined && (typeof b.ticket !== 'string' || !UUID_RE.test(b.ticket))) return json({ error: 'bad ticket' }, 400);

  if (b.action === 'send') {
    const body = typeof b.body === 'string' ? b.body.trim().slice(0, 1000) : '';
    if (!body || typeof b.id !== 'string' || !UUID_RE.test(b.id) || (!b.ticket && !KINDS.includes(b.kind ?? ''))) return json({ error: 'bad message' }, 400);
    const { data, error } = await db.rpc('support_send', {
      p_owner: owner, p_net: await net(req), p_id: b.id, p_ticket: b.ticket ?? null, p_kind: b.kind ?? null, p_body: body,
      p_about: b.kind === 'problem' && typeof b.about === 'string' ? b.about.trim().slice(0, 200) || null : null,
    });
    if (error) return error.code === 'P0001' ? json({ error: 'too many' }, 429) : error.code === 'P0002' ? json({ error: 'gone' }, 404) : json({ error: 'save failed' }, 500);
    return json({ ok: true, ticket: data });
  }
  if (b.action === 'list') {
    // حذف اللي خلصت مدتها. لو تعطل ما يوقف القائمة
    await db.rpc('purge_support_tickets');
    const { data, error } = await db.rpc('support_mine', { p_owner: owner });
    return error ? json({ error: 'read failed' }, 500) : json({ tickets: data });
  }
  if (b.action === 'drop') {
    const mine = db.from('support_tickets').delete().eq('owner', owner);
    const { error } = await (b.ticket ? mine.eq('id', b.ticket) : mine);
    return error ? json({ error: 'delete failed' }, 500) : json({ ok: true });
  }
  return json({ error: 'bad action' }, 400);
});
