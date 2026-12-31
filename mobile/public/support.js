// صفحة الدعم (`support.html`): دخول، ثم رسايل المستخدمين يرد عليها، وبلاغات «مقفل نهائيًا» يشيل المحل أو يبقيه.
// بدون مكتبات: Supabase Auth وPostgREST بطلبات عادية. كل كلام من الناس (رسالة، اسم، ملاحظة) ينحط بـ`textContent` بس، مو HTML.
(() => {
  const BASE = 'https://khulcjoeeeuzyogjqraq.supabase.co';
  // المفتاح العام، نفسه في `mobile/.env.production`. لحاله ما يفتح شي هنا
  const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtodWxjam9lZWV1enlvZ2pxcmFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2MDcxMjUsImV4cCI6MjEwNTE4MzEyNX0.Iqw62blpRH0_x3fmaZ72nRus0mVnqF2-dHIPH4W17TA';
  /** الجلسة لين تنقفل الصفحة بس، وما تنحفظ إلا بعد رمز التحقق */
  const SAVED = 'alatareeq:support';
  const OFFLINE = 'ما قدرنا نوصل. جرّب بعد شوي.';

  const app = document.getElementById('app');
  let session = null;
  let places = [];
  let tickets = [];
  /** الرسايل أو المحلات، وخانة كل وحدة */
  let side = 'chats';
  const tab = { chats: 'wait', places: 'wait' };
  /** القائمة قدامه: تتحدث لحالها. وهو يكتب رد ما نلمس شاشته */
  let onList = false;
  let last = '';

  /** عنصر: h('p', { class: 'sub' }, 'كلام', عنصر ثاني) */
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }
  const show = (...kids) => { onList = false; app.replaceChildren(...kids.filter(Boolean)); window.scrollTo(0, 0); };

  class Fail extends Error { constructor(status, code) { super(code || String(status)); this.status = status; this.code = code; } }

  async function send(path, body, { method = 'POST', token = session && session.access_token } = {}) {
    let res;
    try {
      res = await fetch(BASE + path, {
        method, headers: { apikey: KEY, Authorization: `Bearer ${token || KEY}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
      });
    } catch { throw new Fail(0); }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Fail(res.status, data && (data.error_code || data.code));
    return data;
  }

  function keep(s) {
    session = s;
    try { if (s) sessionStorage.setItem(SAVED, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token })); else sessionStorage.removeItem(SAVED); } catch { /* بدون حفظ */ }
  }

  let renewing = null;
  /** التوكن ينتهي كل ساعة: نجدده مرة ونعيد الطلب */
  async function rpc(name, body) {
    try { return await send(`/rest/v1/rpc/${name}`, body); } catch (e) {
      if (e.status !== 401) throw e;
      renewing = renewing || send('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token }, { token: KEY }).then(keep).finally(() => { renewing = null; });
      await renewing;
      return send(`/rest/v1/rpc/${name}`, body);
    }
  }

  /** زر يشتغل مرة وحدة لين يخلص */
  function busy(form, work) {
    return async (ev) => {
      if (ev) ev.preventDefault();
      if (form.dataset.busy) return;
      form.dataset.busy = '1';
      const buttons = [...form.querySelectorAll('button')];
      buttons.forEach((b) => { b.disabled = true; });
      try { await work(); } finally { delete form.dataset.busy; buttons.forEach((b) => { b.disabled = false; }); }
    };
  }

  const title = (t) => h('h1', {}, t);

  // ———— الدخول ————
  function login(say = '') {
    keep(null);
    const email = h('input', { type: 'email', autocomplete: 'username', required: true, inputmode: 'email' });
    const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    const bad = h('div', { class: 'bad', role: 'alert' }, say);
    const form = h('form', {}, title('دعم عالطريق'), h('label', {}, 'الإيميل', email), h('label', {}, 'كلمة السر', pass),
      h('button', { class: 'btn main' }, 'التالي'), bad);
    form.addEventListener('submit', busy(form, async () => {
      bad.textContent = '';
      try {
        const first = await send('/auth/v1/token?grant_type=password', { email: email.value.trim(), password: pass.value }, { token: KEY });
        const user = await send('/auth/v1/user', undefined, { method: 'GET', token: first.access_token });
        const factor = (user.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
        if (factor) code(first, factor.id);
        else await setUp(first, user.factors || []);
      } catch (e) {
        bad.textContent = e.status === 400 || e.status === 401 ? 'الإيميل أو كلمة السر غلط.' : e.status === 429 ? 'محاولات كثيرة. جرّب بعد شوي.' : OFFLINE;
      }
    }));
    show(form);
    email.focus();
  }

  /** خانة الرمز: تتأكد منه، وتصير الجلسة aal2 */
  function codeForm(first, factorId, ...above) {
    const box = h('input', { class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9٠-٩ ]*', maxlength: '9', required: true });
    const bad = h('div', { class: 'bad', role: 'alert' });
    const form = h('form', {}, ...above, h('label', {}, 'الرمز من تطبيق التحقق', box), h('button', { class: 'btn main' }, 'ادخل'), bad,
      h('button', { class: 'link', type: 'button', onclick: () => login() }, 'رجوع'));
    form.addEventListener('submit', busy(form, async () => {
      bad.textContent = '';
      const digits = box.value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
      try {
        const token = first.access_token;
        const ch = await send(`/auth/v1/factors/${factorId}/challenge`, {}, { token });
        keep(await send(`/auth/v1/factors/${factorId}/verify`, { challenge_id: ch.id, code: digits }, { token }));
      } catch (e) {
        bad.textContent = e.status === 0 || e.status >= 500 ? OFFLINE : e.status === 429 ? 'محاولات كثيرة. جرّب بعد شوي.' : e.status === 401 || e.status === 403 ? 'طوّلت شوي. ارجع وادخل من جديد.' : 'الرمز غلط. جرّب اللي بعده.';
        box.select();
        return;
      }
      await load();
    }));
    show(form);
    box.focus();
  }
  const code = (first, factorId) => codeForm(first, factorId, title('رمز التحقق'));

  /** أول دخول: يربط الحساب بتطبيق تحقق. بعدها Supabase ما تضيف رمز ثاني إلا بالأول */
  async function setUp(first, factors) {
    const token = first.access_token;
    // ربط بدأ وما كمل: ينشال، وإلا يرفض الجديد
    for (const f of factors) if (f.status !== 'verified') await send(`/auth/v1/factors/${f.id}`, undefined, { method: 'DELETE', token });
    const f = await send('/auth/v1/factors', { factor_type: 'totp', friendly_name: 'support', issuer: 'Alatareeq' }, { token });
    const qr = String(f.totp.qr_code || '');
    const src = qr.startsWith('data:image/') ? qr : `data:image/svg+xml;utf-8,${encodeURIComponent(qr)}`;
    codeForm(first, f.id, title('اربط تطبيق التحقق'), h('p', { class: 'sub' }, 'امسحه بتطبيق مثل Google Authenticator، أو انسخ المفتاح.'),
      h('img', { class: 'qr', src, alt: 'رمز الربط' }), h('div', { class: 'sub key' }, f.totp.secret));
  }

  // ———— القوائم ————
  /** يجيب الرسايل والبلاغات. `quiet`: تحديث لحاله، ما يقول شي لو فشل */
  async function load(quiet) {
    try {
      const got = await Promise.all([rpc('support_inbox', {}), rpc('support_queue', {})]);
      const next = JSON.stringify(got);
      const same = next === last;
      [tickets, places] = got.map((x) => x || []);
      // أول ما يدخل: على اللي فيها شي ينتظر
      if (!last && !waiting(tickets) && waiting(places)) side = 'places';
      last = next;
      if (quiet !== true || (onList && !same)) list(); else count();
      return true;
    } catch (e) {
      if (quiet === true && (e.status === 0 || e.status >= 500)) return false;
      if (e.status === 403) login('هالحساب مو من الدعم.');
      else if (e.status === 400 || e.status === 401) login('انتهى دخولك. ادخل من جديد.');
      else if (quiet !== true) show(title('الدعم'), h('p', { class: 'bad', role: 'alert' }, OFFLINE), h('button', { class: 'btn', onclick: () => load() }, 'جرّب مرة ثانية'));
      return false;
    }
  }

  const TABS = { chats: [['wait', 'تنتظر'], ['past', 'انتهت']], places: [['wait', 'تنتظر'], ['closed', 'انشالت'], ['open', 'باقية']] };
  const EMPTY = { chats: { wait: 'ما فيه رسايل تنتظر.', past: 'ما فيه شي هنا.' }, places: { wait: 'ما فيه محلات تنتظر.', closed: 'ما شلت ولا محل.', open: 'ما فيه شي هنا.' } };
  const KIND = { question: 'استفسار', problem: 'مشكلة', idea: 'اقتراح', other: 'غيرها' };
  const reports = (n) => (n === 1 ? 'بلاغ' : n === 2 ? 'بلاغين' : n < 11 ? `${n} بلاغات` : `${n} بلاغ`);
  const nameOf = (p) => p.name || 'محل بدون اسم';
  const DAY = new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' });
  const when = (iso) => DAY.format(new Date(iso));
  const waiting = (l) => l.filter((x) => x.status === 'wait').length;
  const withCount = (label, n) => (n ? `${label} ${n}` : label);

  /** العدد في عنوان الصفحة: يبان والصفحة ورا غيرها */
  function count() {
    const n = waiting(tickets) + waiting(places);
    document.title = n ? `(${n}) دعم عالطريق` : 'دعم عالطريق';
  }

  function out() {
    const token = session && session.access_token;
    if (token) send('/auth/v1/logout?scope=local', undefined, { token }).catch(() => undefined);
    login();
  }

  const seg = (items, now, pick) => h('div', { class: 'seg' }, ...items.map(([id, label]) => h('button', { 'aria-pressed': String(id === now), onclick: () => { pick(id); list(); } }, label)));

  function list() {
    count();
    const here = side === 'chats' ? tickets.filter((t) => (t.status === 'wait') === (tab.chats === 'wait')) : places.filter((p) => p.status === tab.places);
    show(
      h('div', { class: 'row' }, title('الدعم'), h('div', { class: 'row' }, h('button', { class: 'link', onclick: () => load() }, 'حدّث'), h('button', { class: 'link', onclick: out }, 'اطلع'))),
      seg([['chats', withCount('الرسايل', waiting(tickets))], ['places', withCount('المحلات', waiting(places))]], side, (id) => { side = id; }),
      h('div', { class: 'tabs' }, ...TABS[side].map(([id, label]) => h('button', { 'aria-pressed': String(id === tab[side]), onclick: () => { tab[side] = id; list(); } }, label))),
      here.length ? h('ul', { class: 'list' }, ...here.map(side === 'chats' ? chatRow : placeRow)) : h('p', { class: 'empty' }, EMPTY[side][tab[side]]),
    );
    onList = true;
  }

  const row = (open, name, sub, act) => h('li', {}, h('button', { class: 'item row', onclick: open }, h('span', { class: 'what' }, h('span', { class: 'one' }, name), h('p', { class: 'sub' }, sub)), h('span', { class: 'link' }, act)));

  function placeRow(p) {
    const far = p.reports.length > 0 && !p.reports.some((r) => r.onSite);
    return row(() => one(p), nameOf(p), [p.branch, p.reports.length ? reports(p.reports.length) + (far ? ' من بعيد' : '') : null].filter(Boolean).join(' · '), 'راجع');
  }

  /** آخر كلام المستخدم هو اللي ينتظر الرد */
  function chatRow(t) {
    const last = [...t.messages].reverse().find((m) => !m.support) || t.messages[0];
    return row(() => chat(t), last.body, `${KIND[t.kind] || KIND.other} · ${when(last.at)}`, t.status === 'wait' ? 'رد' : 'افتح');
  }

  // ———— محادثة ————
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

  function chat(t, text = '', say = '') {
    const bad = h('div', { class: 'bad', role: 'alert' }, say);
    const box = h('textarea', { rows: '4', maxlength: '1000', 'aria-label': 'ردك', placeholder: 'ردك' });
    box.value = text;
    const wrap = h('div', {});
    // نفس الرقم لو أعاد بعد ما انقطع النت: الرد ما ينكتب مرتين
    let id = uuid();
    let sent = '';
    const answer = (body) => busy(wrap, async () => {
      bad.textContent = '';
      const reply = body ? box.value.trim() : null;
      if (body && !reply) { bad.textContent = 'اكتب ردك أول.'; return; }
      if (sent !== (reply || '')) { id = uuid(); sent = reply || ''; }
      try {
        await rpc('support_answer', { p_ticket: t.id, p_id: id, p_body: reply, p_seen: t.messages[t.messages.length - 1].at });
      } catch (e) {
        if (e.code === 'P0003') {
          const now = box.value;
          if (await load()) { const next = tickets.find((x) => x.id === t.id); if (next) chat(next, now, 'كتب شي جديد. شوفه قبل ترد.'); }
          return;
        }
        bad.textContent = e.code === 'P0002' ? 'صاحبها حذفها. ارجع وحدّث.' : e.status === 403 || e.status === 400 || e.status === 401 ? 'انتهى دخولك. اطلع وادخل من جديد.' : `ما انرسل. ${OFFLINE}`;
        return;
      }
      await load();
    });
    wrap.append(
      h('div', { class: 'row', style: 'justify-content:flex-start' }, h('button', { class: 'back', 'aria-label': 'رجوع', onclick: list }, '→'), title(KIND[t.kind] || KIND.other)),
      t.about ? h('p', { class: 'sub' }, t.about) : '',
      h('ul', { class: 'list' }, ...t.messages.map((m) => h('li', {}, h('p', { class: `sub${m.support ? ' mine' : ''}` }, `${m.support ? 'أنت' : 'المستخدم'} · ${when(m.at)}`), h('p', { class: 'note' }, m.body)))),
      box,
      h('button', { class: 'btn main', onclick: answer(true) }, 'أرسل الرد'),
      bad,
      t.status === 'wait' ? h('button', { class: 'link later', onclick: answer(false) }, 'خلصت، ما تحتاج رد') : '',
    );
    show(wrap);
  }

  // ———— محل ————
  /** المحل في خرائط Google: رقمه وصوره وأوقاته. رابط عادي، ما يصرف من طلباتنا */
  function mapUrl(p) {
    const q = new URLSearchParams({ api: '1', query: p.lat !== null && p.lon !== null && !p.name ? `${p.lat},${p.lon}` : [p.name, p.branch].filter(Boolean).join(' ') });
    if (p.id.startsWith('gp:')) q.set('query_place_id', p.id.slice(3));
    return `https://www.google.com/maps/search/?${q}`;
  }

  function one(p) {
    const bad = h('div', { class: 'bad', role: 'alert' });
    const wrap = h('div', {});
    const decide = (status) => busy(wrap, async () => {
      bad.textContent = '';
      try {
        await rpc('support_decide', { p_place: p.id, p_status: status });
      } catch (e) {
        bad.textContent = e.code === 'P0002' ? 'صاحب البلاغ سحبه. ارجع وحدّث.' : e.status === 403 || e.status === 400 || e.status === 401 ? 'انتهى دخولك. اطلع وادخل من جديد.' : `ما انحفظ. ${OFFLINE}`;
        return;
      }
      await load();
    });
    wrap.append(
      h('div', { class: 'row', style: 'justify-content:flex-start' }, h('button', { class: 'back', 'aria-label': 'رجوع', onclick: list }, '→'), title(nameOf(p))),
      p.branch ? h('p', { class: 'sub' }, p.branch) : '',
      h('ul', { class: 'list' },
        ...p.reports.map((r) => h('li', {}, h('div', { class: 'row' }, h('span', {}, when(r.at)), h('span', { class: 'sub' }, r.onSite ? 'كان عند المحل' : 'من بعيد')), r.note ? h('p', { class: 'sub note' }, `«${r.note}»`) : null)),
        h('li', { class: 'row' }, h('span', {}, 'رقمه وصوره وأوقاته'), h('a', { class: 'link', href: mapUrl(p), target: '_blank', rel: 'noopener noreferrer' }, 'افتح خرائط Google')),
        p.decidedAt ? h('li', { class: 'sub' }, `آخر رد: ${when(p.decidedAt)}`) : ''),
      h('div', { class: 'row' },
        p.status !== 'closed' && h('button', { class: 'btn main', onclick: decide('closed') }, 'مقفل، شِيله'),
        p.status !== 'open' && h('button', { class: `btn${p.status === 'closed' ? ' main' : ''}`, onclick: decide('open') }, p.status === 'closed' ? 'فاتح، رجّعه' : 'فاتح، خلّه')),
      bad,
      p.status === 'wait' ? h('button', { class: 'link later', onclick: list }, 'ما تأكدت، خله ينتظر') : '',
    );
    show(wrap);
  }

  try { session = JSON.parse(sessionStorage.getItem(SAVED) || 'null'); } catch { session = null; }
  // ما فيه إشعار للدعم للحين: الصفحة المفتوحة تتحدث كل دقيقة، وأول ما يرجع لها
  const again = () => { if (session && !document.hidden) load(true); };
  setInterval(again, 60000);
  document.addEventListener('visibilitychange', again);
  if (session && session.access_token) load(); else login();
})();
