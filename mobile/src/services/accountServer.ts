import { fetchWithin } from './net';

/** كل كلام الحساب مع السيرفر هنا بس (Supabase Auth وثلاث دوال في `supabase/migrations/20261231010000_user_accounts.sql`) */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export interface Session {
  access: string;
  refresh: string;
  /** متى ينتهي `access` */
  until: number;
  user: { id: string; name: string; email: string };
}

/** `out`: السيرفر قال الدخول انتهى. `down`: ما وصلنا، نجرب بعدين */
export type Failure = 'out' | 'down';
export type Reply<T> = { ok: true; value: T } | { ok: false; why: Failure };

const down = { ok: false, why: 'down' } as const;

async function post(path: string, body: unknown, token = KEY, method: 'POST' | 'PUT' = 'POST'): Promise<{ status: number; json: unknown } | null> {
  if (!URL || !KEY) return null;
  try {
    const r = await fetchWithin(`${URL}${path}`, {
      method,
      headers: { apikey: KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    return { status: r.status, json: text ? JSON.parse(text) : null };
  } catch {
    return null;
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** `called`: الاسم اللي كتبه هو، ودخول Google ما يكتب فوقه */
const nameOf = (meta: Record<string, unknown>) => text(meta.called) || text(meta.full_name) || text(meta.name);

function session(v: unknown): Session | null {
  const s = v as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; user?: { id?: unknown; email?: unknown; user_metadata?: Record<string, unknown> } } | null;
  const [access, refresh, id] = [text(s?.access_token), text(s?.refresh_token), text(s?.user?.id)];
  if (!access || !refresh || !id) return null;
  const meta = s?.user?.user_metadata ?? {};
  const seconds = typeof s?.expires_in === 'number' ? s.expires_in : 3600;
  return { access, refresh, until: Date.now() + seconds * 1000, user: { id, email: text(s?.user?.email), name: nameOf(meta) } };
}

async function token(grant: string, body: unknown): Promise<Reply<Session>> {
  const r = await post(`/auth/v1/token?grant_type=${grant}`, body);
  if (!r || r.status >= 500 || r.status === 429) return down;
  const s = r.status === 200 ? session(r.json) : null;
  return s ? { ok: true, value: s } : { ok: false, why: 'out' };
}

/** `idToken` من Google، و`nonce` الأصل: Google شاف بصمته بس (`googleSignIn.ts`) */
export const signIn = (idToken: string, nonce: string) => token('id_token', { provider: 'google', id_token: idToken, nonce });
/** يرسل رمز لإيميله، والجديد ينفتح له حساب. `wait`: طلب كثير (Supabase تصبّره دقيقة) */
export async function sendCode(email: string): Promise<'ok' | 'wait' | 'bad' | 'down'> {
  const r = await post('/auth/v1/otp', { email, create_user: true });
  if (!r || r.status >= 500) return 'down';
  return r.status < 300 ? 'ok' : r.status === 429 ? 'wait' : 'bad';
}
/** `out`: الرمز غلط أو انتهى */
export async function withCode(email: string, code: string): Promise<Reply<Session>> {
  const r = await post('/auth/v1/verify', { type: 'email', email, token: code });
  if (!r || r.status >= 500 || r.status === 429) return down;
  const s = r.status === 200 ? session(r.json) : null;
  return s ? { ok: true, value: s } : { ok: false, why: 'out' };
}
export const renew = (s: Session) => token('refresh_token', { refresh_token: s.refresh });
export const signOut = async (s: Session): Promise<void> => { await post('/auth/v1/logout?scope=local', {}, s.access); };

/** اسمه في حسابه. الدخول بالإيميل ما يجيب اسم */
export async function rename(s: Session, name: string): Promise<Reply<string>> {
  const r = await post('/auth/v1/user', { data: { called: name } }, s.access, 'PUT');
  if (!r) return down;
  if (r.status === 401 || r.status === 403) return { ok: false, why: 'out' };
  return r.status < 300 ? { ok: true, value: name } : down;
}

async function rpc<T>(s: Session, name: string, args: unknown, read: (v: unknown) => T): Promise<Reply<T>> {
  const r = await post(`/rest/v1/rpc/${name}`, args, s.access);
  if (!r) return down;
  if (r.status === 401) return { ok: false, why: 'out' };
  return r.status >= 200 && r.status < 300 ? { ok: true, value: read(r.json) } : down;
}

export interface Stored { doc: unknown; version: number }

/** `null` = الحساب جديد وما فيه شي */
export const load = (s: Session) => rpc<Stored | null>(s, 'my_data', {}, (v) => {
  const d = v as { doc?: unknown; version?: unknown } | null;
  return d && typeof d.version === 'number' ? { doc: d.doc, version: d.version } : null;
});

/** يرجّع رقم النسخة الجديدة. `null` = جوال ثاني حفظ قبلنا */
export const save = (s: Session, doc: unknown, version: number) =>
  rpc(s, 'save_my_data', { p_doc: doc, p_version: version }, (v) => (typeof v === 'number' ? v : null));

/** `false`: حساب الدعم، ما ينحذف من التطبيق */
export async function removeAccount(s: Session): Promise<Reply<boolean>> {
  const r = await post('/rest/v1/rpc/delete_my_account', {}, s.access);
  if (!r) return down;
  if (r.status === 401) return { ok: false, why: 'out' };
  if (r.status === 403) return { ok: true, value: false };
  return r.status < 300 ? { ok: true, value: true } : down;
}
