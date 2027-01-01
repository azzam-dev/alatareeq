import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState as Phone } from 'react-native';
import { fromDoc, mergeDocs, readDoc, sameDoc, toDoc, type AccountDoc } from '../../../src/core/accountDoc';
import { isCategory } from '../../../src/core/lexicon';
import { store, uid } from '../state/store';
import * as server from './accountServer';
import type { Session } from './accountServer';
import { engine, isMoving } from './engine';
import { goToGoogle, returned } from './googleSignIn';
import { brandPlaces } from './brandPlaces';
import { forgetMine } from './closedPlaces';
import { forgetDevice } from './deviceId';
import { itemPlaces } from './itemPlaces';
import { tilePlaces } from './places';
import { planner } from './planner';
import { forgetSupport } from './supportChat';
import { CAN_SIGN_IN, MUST_SIGN_IN } from './signInWays';

/**
 * حساب المستخدم بـGoogle، وأغراضه تنحفظ في حسابه وتلحقه لأي جوال. الجوال يبقى الأصل: كل شي يشتغل بدون نت، والحساب نسخة
 * نجمعها معه (`src/core/accountDoc.ts`) بعد كل تغيير بثواني، وكل ما فتح التطبيق. المشاوير وموقعه ما ترتفع مع حسابه.
 */
const KEY = 'alatareeq:account';
/** يكتب كذا غرض ورا بعض: ننتظره يخلص */
const SETTLE_MS = 3_000;
/** رجع للتطبيق: نجيب اللي تغيّر من جوال ثاني، بس مو كل مرة يقلب بين التطبيقات */
const FRESH_MS = 30_000;
/** ما وصلنا السيرفر: نعيد */
const RETRY_MS = 60_000;

/** `ask`: شاشة التسجيل قدامه. `none`: بدون حساب، ولو التسجيل إجباري يتفرج بس (`MUST_SIGN_IN`) */
type Entry = 'ask' | 'none' | 'in';
interface Saved {
  entry: Entry;
  session: Session | null;
  /** صاحب `base`، ويبقى لو انتهى دخوله: لو رجع نفسه نكمل من عنده */
  owner: string | null;
  base: AccountDoc | null;
  at: number;
}

export interface Account {
  /** انقرا المحفوظ. قبلها ما نعرف نعرض شاشة الدخول أو لا */
  ready: boolean;
  entry: Entry;
  user: { name: string; email: string } | null;
  /** آخر مرة صار الجوال والحساب سوا */
  at: number;
  /** فيه تغيير ما وصل حسابه */
  pending: boolean;
  busy: 'in' | 'out' | 'delete' | null;
  problem: string | null;
  /** جا من نافذة الزائر واختار الإيميل: شاشة التسجيل تفتح على خانته */
  mail: boolean;
  /** اللي في الجوال لحساب انتهى دخوله: الزائر ما يشوفه */
  owned: boolean;
}

const NEW: Saved = { entry: 'ask', session: null, owner: null, base: null, at: 0 };
let saved: Saved = NEW;
let view: Account = { ready: !CAN_SIGN_IN, entry: CAN_SIGN_IN ? 'ask' : 'none', user: null, at: 0, pending: false, busy: null, problem: null, mail: false, owned: false };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<boolean> | null = null;
let triedAt = 0;
/** انتهى الدخول وهو يسوق: شاشة الدخول تنتظر لين يفتح التطبيق مرة ثانية، وإلا تغطي التنبيهات */
let later = false;

function show(patch: Partial<Account> = {}) {
  const u = saved.session?.user;
  view = { ...view, entry: later && saved.entry === 'ask' ? 'in' : saved.entry, user: u ? { name: u.name, email: u.email } : null, at: saved.at, owned: !!saved.owner, ...patch };
  listeners.forEach((l) => l());
}

function keep(patch: Partial<Saved>) {
  saved = { ...saved, ...patch };
  AsyncStorage.setItem(KEY, JSON.stringify(saved)).catch(() => undefined);
}

const mine = () => { const { reminders, learned, settings } = store.get(); return { reminders, learned, settings }; };
const clean = (doc: unknown) => readDoc(doc, isCategory, uid, Date.now());
const pending = () => !!saved.session && (!saved.base || !sameDoc(saved.base, toDoc(mine())));

/** دخول شغال، ويتجدد قبل ما ينتهي بدقيقة. نافذة ثانية ممكن جددته قبلنا، فنقرا المحفوظ أول */
async function session(force = false): Promise<server.Reply<Session>> {
  const now = saved.session;
  if (!now) return { ok: false, why: 'out' };
  if (!force && now.until - Date.now() > 60_000) return { ok: true, value: now };
  try {
    const other = (JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Saved | null)?.session;
    if (other && other.user.id === now.user.id && other.until > now.until) { saved = { ...saved, session: other }; return { ok: true, value: other }; }
  } catch { /* نجدد من عندنا */ }
  const r = await server.renew(now);
  if (r.ok) { keep({ session: { ...r.value, user: { ...r.value.user, name: r.value.user.name || now.user.name } } }); return { ok: true, value: saved.session! }; }
  return r;
}

/** طلب بالدخول الحالي. لو السيرفر قال انتهى نجدده مرة ونعيد */
async function ask<T>(what: (s: Session) => Promise<server.Reply<T>>): Promise<server.Reply<T>> {
  const s = await session();
  if (!s.ok) return s;
  const r = await what(s.value);
  if (r.ok || r.why === 'down') return r;
  const again = await session(true);
  return again.ok ? what(again.value) : again;
}

/** طلب باسمه لخدمة ثانية (مذكرة العائلة). `who`: صاحب الدخول، فالرد اللي يوصل بعد ما طلع ما يدخل عند غيره */
export const asUser = {
  who: () => saved.session?.user.id ?? null,
  async ask<T>(what: (s: Session) => Promise<server.Reply<T>>): Promise<server.Reply<T>> {
    const r = await ask(what);
    if (!r.ok && r.why === 'out') expired();
    return r;
  },
};

/** يجمع الجوال والحساب. `true` = صاروا سوا */
async function together(): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    const who = saved.session?.user.id;
    const got = await ask(server.load);
    if (!got.ok) { if (got.why === 'out') expired(); return false; }
    if (saved.session?.user.id !== who) return false;
    const there = clean(got.value?.doc);
    const now = mine();
    const merged = got.value ? mergeDocs(saved.base, toDoc(now), there) : toDoc(now);
    if (!got.value || !sameDoc(merged, there)) {
      const v = await ask((s) => server.save(s, merged, got.value?.version ?? 0));
      if (!v.ok) { if (v.why === 'out') expired(); return false; }
      // جوال ثاني سبقنا: نقرا ونجمع من جديد
      if (v.value === null) continue;
    }
    if (saved.session?.user.id !== who) return false;
    // كتب شي ونحن ننتظر السيرفر: يبقى، وينحفظ في الدورة الجاية
    const next = mergeDocs(toDoc(now), toDoc(mine()), merged);
    keep({ base: merged, at: Date.now() });
    if (!sameDoc(next, toDoc(mine()))) store.set((s) => ({ ...s, ...fromDoc(next, mine()) }));
    return true;
  }
  return false;
}

function sync(): Promise<boolean> {
  if (!saved.session) return Promise.resolve(false);
  clearTimeout(timer);
  timer = undefined;
  triedAt = Date.now();
  running ??= together().catch(() => false).then((ok) => {
    running = null;
    const left = pending();
    show({ pending: left });
    if (saved.session && left) soon(ok ? SETTLE_MS : RETRY_MS);
    return ok;
  });
  return running;
}

function soon(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
}

/** انتهى الدخول (حذف الحساب من جوال ثاني، أو طلع من كل الأجهزة): أغراضه تبقى في الجوال وتنجمع لو دخل */
function expired() {
  if (!saved.session) return;
  later = isMoving(engine.getSnapshot());
  keep({ session: null, entry: 'ask' });
  show({ pending: false, problem: 'انتهى دخولك. ادخل مرة ثانية، وأغراضك باقية.' });
}

/** ما يبقى في الجوال شي عن اللي قبله: أغراضه ووجهته ومحادثته مع الدعم وبلاغاته والمحلات اللي جبناها حوله، ورقم جوال جديد */
export function emptyPhone() {
  engine.forget();
  planner.clear();
  forgetMine();
  forgetSupport();
  forgetDevice();
  brandPlaces.forget();
  tilePlaces.forget();
  itemPlaces.forget();
  store.clearMine();
}

async function finishGoogle() {
  if (!returned) return;
  if (typeof returned === 'string') {
    show({ problem: returned === 'failed' ? FAILED : null });
    return;
  }
  show({ busy: 'in', problem: null });
  const r = await server.signIn(returned.idToken, returned.nonce);
  if (!r.ok) { show({ busy: null, problem: r.why === 'down' ? OFFLINE : FAILED }); return; }
  await enter(r.value);
}

/** دخل: اللي في جواله ينجمع مع حسابه */
async function enter(s: Session) {
  const same = saved.owner === s.user.id;
  // أغراض حساب ثاني انتهى دخوله على هالجوال: ما تدخل في هالحساب
  if (saved.owner && !same) emptyPhone();
  later = false;
  keep({ entry: 'in', session: s, owner: s.user.id, base: same ? saved.base : null, at: same ? saved.at : 0 });
  show({ busy: null, problem: null, mail: false, pending: pending() });
  await sync();
}

const FAILED = 'ما قدرنا ندخّلك. جرّب مرة ثانية.';
const OFFLINE = 'ما وصلنا السيرفر. شيّك على النت وجرّب.';

export const account = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  get: () => view,

  /** بعد ما تنقرا بيانات التطبيق: الدمج يحتاجها */
  async init() {
    if (!CAN_SIGN_IN || view.ready) return;
    try {
      const s = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Partial<Saved> | null;
      const has = !!s?.session?.access && !!s.session.refresh && !!s.session.user?.id;
      if (s) saved = {
        entry: has ? 'in' : s.entry === 'none' ? 'none' : 'ask', session: has ? s.session! : null, owner: s.owner ?? null,
        base: s.base ? clean(s.base) : null, at: s.at ?? 0,
      };
    } catch { /* خربان: يدخل من جديد */ }
    // قائمة الجوال ضاعت وحسابه موجود: نجيبها منه، ما نحذفها من عنده
    if (store.get().blank) saved.base = null;
    show({ ready: true, pending: pending() });
    store.subscribe(() => {
      if (!saved.session || running) return;
      const left = pending();
      if (left !== view.pending) show({ pending: left });
      if (left) soon(SETTLE_MS);
    });
    Phone.addEventListener('change', (st) => {
      if (st !== 'active') { if (timer) void sync(); } else if (Date.now() - triedAt > FRESH_MS) void sync();
    });
    window.addEventListener('online', () => void sync());
    // دخل أو طلع من نافذة ثانية: هالنافذة كانت تحفظ دخولها القديم فوقه
    window.addEventListener('storage', (e) => {
      if (e.key !== KEY || !e.newValue) return;
      try { saved = JSON.parse(e.newValue) as Saved; } catch { return; }
      if (!saved.session) clearTimeout(timer);
      show({ pending: pending() });
    });
    await finishGoogle();
    if (!triedAt) await sync();
  },

  google() {
    // الزائر من نافذته: لو رجع بدون ما يسجّل يلقى شاشة التسجيل برسالتها
    keep({ entry: 'ask' });
    show({ busy: 'in', problem: null });
    store.flush();
    goToGoogle().catch(() => show({ busy: null, problem: FAILED }));
    // رجع بسهم المتصفح بدون ما يدخل: الصفحة ترجع مثل ما كانت، فما تبقى مشغولة
    window.addEventListener('pageshow', () => show({ busy: null }), { once: true });
  },
  /** يرجّع المشكلة، أو `null` لو انرسل */
  async sendCode(email: string): Promise<string | null> {
    show({ busy: 'in', problem: null });
    const r = await server.sendCode(email);
    show({ busy: null });
    return r === 'ok' ? null : r === 'wait' ? 'طلبت رمز قبل شوي. انتظر دقيقة وجرّب.' : r === 'bad' ? 'تأكد من إيميلك.' : OFFLINE;
  },
  async enterCode(email: string, code: string): Promise<string | null> {
    show({ busy: 'in' });
    const r = await server.withCode(email, code);
    if (!r.ok) { show({ busy: null }); return r.why === 'out' ? 'الرمز غلط أو انتهى.' : OFFLINE; }
    await enter(r.value);
    return null;
  },
  withoutAccount() {
    // بيتفرج بس: أغراض حساب انتهى دخوله تبقى لصاحبها، ما تدخل في حساب غيره بعدين
    keep(MUST_SIGN_IN ? { entry: 'none' } : { entry: 'none', owner: null, base: null });
    show({ problem: null });
  },
  /** من الإعدادات، أو الزائر ضغط شي يحتاج حساب */
  openSignIn(mail = false) {
    later = false;
    keep({ entry: 'ask' });
    show({ problem: null, mail });
  },
  syncNow: () => sync(),
  /** يرجّع المشكلة، أو `null` */
  async rename(name: string): Promise<string | null> {
    const r = await ask((s) => server.rename(s, name));
    if (!r.ok) { if (r.why === 'out') expired(); return OFFLINE; }
    if (saved.session) keep({ session: { ...saved.session, user: { ...saved.session.user, name } } });
    show();
    return null;
  },
  /** «احذف كل بياناتي»، وبعد «احذف حسابي»: يبدأ من شاشة الدخول مثل أول مرة */
  forget() {
    clearTimeout(timer);
    saved = { ...NEW };
    later = false;
    AsyncStorage.removeItem(KEY).catch(() => undefined);
    show({ pending: false, busy: null, problem: null });
  },

  /** `false`: فيه أغراض ما وصلت حسابه، ونسأله قبل ما تضيع (`sure`) */
  async leave(sure = false): Promise<boolean> {
    show({ busy: 'out' });
    if (!sure && pending() && !(await sync())) { show({ busy: null }); return !saved.session; }
    const s = saved.session;
    clearTimeout(timer);
    keep(NEW);
    emptyPhone();
    show({ busy: null, pending: false, problem: null });
    if (s) void server.signOut(s);
    return true;
  },

  /** يحذف الحساب من السيرفر. اللي في الجوال يحذفه اللي نادى. يرجّع المشكلة لو ما انحذف */
  async remove(): Promise<string | null> {
    show({ busy: 'delete' });
    clearTimeout(timer);
    await running;
    const r = await ask(server.removeAccount);
    if (r.ok && r.value) {
      account.forget();
      return null;
    }
    show({ busy: null });
    if (r.ok) return 'هذا حساب الدعم، ما ينحذف من هنا.';
    if (r.why === 'out') { expired(); return 'انتهى دخولك. ادخل مرة ثانية واحذفه.'; }
    return OFFLINE;
  },
};

export function useAccount(): Account {
  return useSyncExternalStore(account.subscribe, account.get);
}
