import { settled } from './back';
import { BY_GOOGLE, GOOGLE_CLIENT } from './signInWays';

/**
 * الدخول بحساب Google على نسخة الرابط: نوديه لصفحة Google ويرجع لنا بإثبات (`id_token`) في آخر العنوان، ونعطيه Supabase يتأكد منه.
 * بدون مكتبة ولا مفتاح سري: `client id` عام. الصفحة كاملة مو نافذة صغيرة، لأن النوافذ ما تضبط في التطبيق اللي على شاشة iPhone.
 */
const KEY = 'alatareeq:signin';
/** بدأ الدخول ونسيه: الإثبات بعدها ما ينقبل */
const WAIT_MS = 15 * 60_000;

interface Started { state: string; nonce: string; at: number }

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');

async function fingerprint(s: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** لازم يطابق اللي في Google بالحرف، ومعه «/» الأخيرة */
const back = () => `${window.location.origin}/`;

/** يفتح صفحة Google، ونطلب إيميله بس: لا اسمه ولا صورته (صاحب المشروع: الخصوصية أهم شي). يرمي لو المتصفح ما يحفظ (تصفح خاص مقفل) */
export async function goToGoogle(): Promise<void> {
  const started: Started = { state: random(), nonce: random(), at: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(started));
  const q = new URLSearchParams({
    client_id: GOOGLE_CLIENT, redirect_uri: back(), response_type: 'id_token', scope: 'openid email',
    state: started.state, nonce: await fingerprint(started.nonce), prompt: 'select_account', hl: 'ar',
  });
  await settled();
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}

export type Returned = { idToken: string; nonce: string } | 'cancelled' | 'failed' | null;

function read(): Returned {
  if (!BY_GOOGLE) return null;
  try {
    const got = new URLSearchParams(window.location.hash.slice(1));
    const idToken = got.get('id_token');
    const error = got.get('error');
    if (!idToken && !error) return null;
    // الإثبات ما يبقى في العنوان ولا في سجل المتصفح
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    const started = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Started | null;
    localStorage.removeItem(KEY);
    // رابط جاهز من أحد ثاني يدخّله بحساب مو حسابه: ما ينقبل إلا اللي بدأناه من هنا
    if (!started || got.get('state') !== started.state || Math.abs(Date.now() - started.at) > WAIT_MS) return 'failed';
    if (idToken) return { idToken, nonce: started.nonce };
    return error === 'access_denied' ? 'cancelled' : 'failed';
  } catch {
    return 'failed';
  }
}

/** رجعنا من Google بهالفتحة؟ ينقرا مرة وحدة أول ما يحمل التطبيق، قبل ما يلمس أحد العنوان */
export const returned: Returned = read();
