import type { FamilyOp } from '../../../src/core/family';
import type { Reply, Session } from './accountServer';
import { fetchWithin } from './net';

/** كلام مذكرة العائلة مع السيرفر (دوال `supabase/migrations/20261231030000_family.sql`). الغرض بس: لا موقع ولا محل بعينه */
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/** السيرفر رفض: انشال من العائلة، أو غرض ما ينفع. إعادته ما تفيد */
export const REFUSED = Symbol('refused');

/** `keepalive`: «اذهب» يفتح خرائط Google، والطلب لازم يوصل حتى لو انقفلت الصفحة */
export async function call(s: Session, name: string, args: Record<string, unknown> = {}): Promise<Reply<unknown>> {
  if (!URL || !KEY) return { ok: false, why: 'down' };
  try {
    const r = await fetchWithin(`${URL}/rest/v1/rpc/family_${name}`, {
      method: 'POST', keepalive: true, body: JSON.stringify(args),
      headers: { apikey: KEY, Authorization: `Bearer ${s.access}`, 'Content-Type': 'application/json' },
    });
    if (r.status === 401) return { ok: false, why: 'out' };
    if (r.status === 429 || r.status >= 500) return { ok: false, why: 'down' };
    const text = await r.text();
    return r.status < 300 ? { ok: true, value: text ? JSON.parse(text) : null } : { ok: true, value: REFUSED };
  } catch {
    return { ok: false, why: 'down' };
  }
}

export const send = (s: Session, op: FamilyOp) => (op.k === 'save'
  ? call(s, 'save', { p_id: op.id, p_title: op.title.slice(0, 200), p_target: op.target, p_deadline: op.deadline ?? null, p_urgent: op.urgent ?? null, p_new: !!op.isNew })
  : call(s, op.k, { p_ids: op.ids }));
