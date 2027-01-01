// غرض ما يعرفه قاموس التطبيق ← نوع محله. أول من القاموس اللي يكبر (جدول `item_words`، بدون رصيد)، ثم Claude Haiku، وجوابه الواثق ينحفظ للكل.
// الطلب: { words: ["كيتو كرانش", ...] } لين ٥، بدخول Google بس. الرد: { answers: [{ kind, shops } | null, ...], full?: خلص الحد، off?: ما فيه مفتاح }
// المفتاح في Supabase Secrets باسم ANTHROPIC_API_KEY، يضيفه صاحب المشروع من اللوحة. شيله = الميزة توقف والتطبيق يرجع يسأل «من وين؟».
// اللي يوصل Anthropic: الكلمات بس. لا حساب ولا إيميل ولا موقع ولا عنوان شبكة. والكلمات ما تنكتب في سجل الدالة.
// الحدود (٥٠ كلمة لكل حساب باليوم، وحد للتطبيق كله) في `item_words_ask` (supabase/migrations/20270101000000_item_words.sql).
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { ASK_MAX, askKey, readAnswer, readWord, type AskAnswer } from '../_shared/itemAsk.ts';
import { MAX_TOKENS, MODEL, readModel, SCHEMA, SYSTEM, userText, type Sorted } from './prompt.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
/** للحفظ في القاموس بس */
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
/** المستخدم ينتظر: الأسرع نرجع لـ«من وين؟»، وبدون إعادة عشان ما ينحسب مرتين */
const claude = KEY ? new Anthropic({ apiKey: KEY, timeout: 4_000, maxRetries: 0 }) : null;

async function sort(words: string[]): Promise<(Sorted | null)[]> {
  const none = words.map(() => null);
  if (!claude) return none;
  try {
    const r = await claude.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: userText(words) }],
    });
    if (r.stop_reason !== 'end_turn') {
      console.error(`haiku stopped: ${r.stop_reason}`);
      return none;
    }
    return readModel(r.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), words.length);
  } catch (e) {
    // الرصيد خلص (400)، مفتاح مرفوض (401)، زحمة (429، 529): الرقم بس، بدون الكلام
    console.error(e instanceof Anthropic.APIError ? `haiku ${e.status ?? 'no answer'} ${e.type ?? ''}` : 'haiku failed');
    return none;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let list: unknown;
  try {
    list = (await req.json())?.words;
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!Array.isArray(list) || !list.length || list.length > ASK_MAX) return json({ error: 'bad words' }, 400);
  const words = list.map(readWord);
  const keys = words.map((w) => (w ? askKey(w) : ''));
  const wanted = [...new Set(keys.filter(Boolean))];
  if (!wanted.length) return json({ error: 'bad words' }, 400);

  // باسم المستخدم نفسه: القاعدة تتأكد من دخوله وتعد عليه. لو تعطل العد ما نسأل: هنا فيه فلوس
  const mine = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data, error } = await mine.rpc('item_words_ask', { p_words: wanted, p_ask: !!claude });
  if (error) return error.code === '42501' ? json({ error: 'sign in' }, 403) : json({ error: 'read failed' }, 500);

  const found = new Map<string, AskAnswer>();
  for (const [word, shops] of Object.entries((data?.known ?? {}) as Record<string, unknown>)) {
    const a = readAnswer({ kind: 'item', shops });
    if (a) found.set(word, a);
  }
  const left = wanted.filter((k) => !found.has(k));
  if (left.length && data?.ask === true) {
    const sorted = await sort(left.map((k) => words[keys.indexOf(k)]!));
    const fresh: { word: string; shops: string[] }[] = [];
    sorted.forEach((s, i) => {
      if (!s) return;
      found.set(left[i], s.answer);
      if (s.share) fresh.push({ word: left[i], shops: s.answer.shops });
    });
    // اللي سبق وانحفظ (أو صلّحه صاحب المشروع بيده) ما ينكتب فوقه. ولو ما انحفظ، الجواب يوصل المستخدم
    if (fresh.length) {
      const { error: failed } = await db.from('item_words').upsert(fresh, { onConflict: 'word', ignoreDuplicates: true });
      if (failed) console.error(`save failed ${failed.code}`);
    }
  }
  return json({
    answers: keys.map((k) => found.get(k) ?? null),
    ...(left.length && data?.ask !== true ? (claude ? { full: true } : { off: true }) : {}),
  });
});
