import AsyncStorage from '@react-native-async-storage/async-storage';
import { ASK_MAX, askKey, readAnswer, toSend, type AskAnswer } from '../../../src/core/itemAsk';
import { isItemWord } from '../../../src/core/itemPlace';
import type { asUser } from './account';
import type { Reply, Session } from './accountServer';
import { fetchWithin } from './net';

/**
 * محل الغرض اللي ما يعرفه القاموس، من دالة `item-place` (القاموس اللي يكبر ثم Claude Haiku). ينرسل الغرض نفسه بس (`toSend`): لا الجملة
 * ولا الموقع. الجواب ينحفظ في الجوال، فنفس الكلمة ما تنسأل مرتين وتشتغل بدون نت.
 * أي شي يتعطل يرجّع «ما عرفنا» على طول أو بعد `WAIT_MS`، والمستخدم يختار من «من وين؟» مثل أول.
 */
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
/** الميزة وسطرها في السياسة يطلعون سوا */
export const ASKS_HAIKU = process.env.EXPO_PUBLIC_ITEM_AI === '1';

const SAVED = 'alatareeq:item-places';
const KEEP = 300;
/** ينتظر والنافذة قدامه */
const WAIT_MS = 5_000;
/** نت ضعيف: ما نأخّر الغرض الجاي كمان */
const WEAK_MS = 2 * 60_000;
/** الدالة رفضت أو مو موجودة */
const SHUT_MS = 60 * 60_000;

let have: Record<string, AskAnswer> = {};
let until = 0;
/** يزيد مع المسح: جواب طلب قديم ما يدخل عند اللي بعده */
let life = 0;

const ready = (async () => {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(SAVED)) ?? '{}') as Record<string, unknown>;
    const old = Object.entries(s).flatMap(([k, v]) => { const a = readAnswer(v); return a ? [[k, a] as const] : []; });
    have = { ...Object.fromEntries(old), ...have };
  } catch { /* خربان: نبدأ فاضي */ }
})();

const sent = (title: string) => toSend(title, isItemWord);

async function call(s: Session, words: string[]): Promise<Reply<(AskAnswer | null)[]>> {
  const r = await fetchWithin(`${URL}/functions/v1/item-place`, {
    method: 'POST', body: JSON.stringify({ words }),
    headers: { apikey: KEY!, Authorization: `Bearer ${s.access}`, 'Content-Type': 'application/json' },
  }, WAIT_MS);
  if (r.status === 401) return { ok: false, why: 'out' };
  const body = r.status === 200 ? (await r.json()) as { answers?: unknown } : null;
  // خلص حده أو الرصيد: الرد سريع، والقاموس اللي يكبر يبقى ينفعه، فنكمل نسأل
  if (!Array.isArray(body?.answers)) until = Date.now() + SHUT_MS;
  const answers = Array.isArray(body?.answers) ? body.answers : [];
  return { ok: true, value: words.map((_, i) => readAnswer(answers[i])) };
}

export const itemPlaces = {
  /** الجواب المحفوظ في الجوال */
  known(title: string): AskAnswer | null {
    const w = ASKS_HAIKU ? sent(title) : null;
    return (w && have[askKey(w)]) || null;
  },

  /** نقدر نسأل عنه الحين؟ بدون حساب أو بعد رفض قريب: لا، فما ينتظر المستخدم على الفاضي */
  asks(title: string, user: typeof asUser): boolean {
    return ASKS_HAIKU && !!URL && !!KEY && Date.now() >= until && !!user.who() && !!sent(title);
  },

  /** يسأل ويحفظ. ما يرمي أبد، وما يطوّل عن `WAIT_MS` */
  async ask(titles: string[], user: typeof asUser): Promise<void> {
    await ready;
    const mine = life;
    const words = [...new Set(titles.map(sent).filter((w): w is string => !!w && !have[askKey(w)]))].slice(0, ASK_MAX);
    if (!words.length) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), WAIT_MS); });
    // «وصل متأخر» ينحفظ برضه للمرة الجاية
    const asked = user.ask((s) => call(s, words)).then((r) => {
      if (!r.ok || mine !== life) return r.ok ? r : null;
      r.value.forEach((a, i) => { if (a) have[askKey(words[i])] = a; });
      have = Object.fromEntries(Object.entries(have).slice(-KEEP));
      AsyncStorage.setItem(SAVED, JSON.stringify(have)).catch(() => undefined);
      return r;
    }).catch(() => null);
    const r = await Promise.race([asked, late]);
    clearTimeout(timer);
    if (!r && mine === life) until = Math.max(until, Date.now() + WEAK_MS);
  },

  /** «احذف كل بياناتي» أو دخل حساب ثاني */
  forget() {
    have = {};
    until = 0;
    life++;
    AsyncStorage.removeItem(SAVED).catch(() => undefined);
  },
};
