// صفحة الدعم (`support.html`): دخول، ثم الأنواع، وكل نوع بقائمته لحاله: رسايل المستخدمين يرد عليها، وبلاغات «مقفل نهائيًا» يشيل المحل أو يبقيه.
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
  /** وين هو: `home` قائمة الأنواع (في الجوال بس، والكمبيوتر يشوفها دايم على اليمين)، ثم نوع واحد، ثم `item` شي منه */
  const at = { home: true, kind: 'places', tab: 'wait', item: null };
  let last = '';
  /** يحدّث اللي قدامه بدون ما يلمس الرد اللي يكتبه */
  let refresh = null;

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
  const show = (...kids) => { refresh = null; app.className = ''; app.replaceChildren(...kids.filter(Boolean)); window.scrollTo(0, 0); };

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
    Object.assign(at, { home: true, tab: 'wait', item: null });
    last = '';
    history.replaceState({ depth: 0 }, '');
    document.title = 'دعم عالطريق';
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

  // ———— البيانات ————
  /** يجيب الرسايل والبلاغات. `quiet`: تحديث لحاله، ما يقول شي لو فشل */
  async function load(quiet) {
    try {
      const got = await Promise.all([rpc('support_inbox', {}), rpc('support_queue', {})]);
      const next = JSON.stringify(got);
      const same = next === last;
      [tickets, places] = got.map((x) => x || []);
      // أول ما يدخل من الكمبيوتر: على أول نوع فيه شي ينتظر
      if (!last) at.kind = (KINDS.find(([k]) => waiting(k)) || KINDS[0])[0];
      last = next;
      if (refresh && quiet === true) { if (!same) refresh(); } else render();
      return true;
    } catch (e) {
      if (quiet === true && (e.status === 0 || e.status >= 500)) return false;
      if (e.status === 403) login('هالحساب مو من الدعم.');
      else if (e.status === 400 || e.status === 401) login('انتهى دخولك. ادخل من جديد.');
      else if (quiet !== true) show(title('الدعم'), h('p', { class: 'bad', role: 'alert' }, OFFLINE), h('button', { class: 'btn', onclick: () => load() }, 'جرّب مرة ثانية'));
      return false;
    }
  }

  // كل نوع لحاله وبقائمته (صاحب المشروع: «يكون كل شيء لحال ويكون بلست»)
  const KINDS = [['places', 'محلات مقفلة'], ['problem', 'مشاكل', 'مشكلة'], ['question', 'أسئلة', 'سؤال'], ['idea', 'اقتراحات', 'اقتراح'], ['other', 'شي ثاني', 'شي ثاني']];
  const kindOf = (id) => KINDS.find(([k]) => k === id) || KINDS[KINDS.length - 1];
  const inKind = (kind) => (kind === 'places' ? places : tickets.filter((t) => kindOf(t.kind)[0] === kind));
  const waiting = (kind) => inKind(kind).filter((x) => x.status === 'wait').length;
  const people = (n) => (n === 1 ? 'واحد' : n === 2 ? 'شخصين' : n < 11 ? `${n} أشخاص` : `${n} شخص`);
  const nameOf = (p) => p.name || 'محل بدون اسم';

  const fmt = (o) => new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', ...o });
  const DATE = fmt({ year: 'numeric', month: 'numeric', day: 'numeric' });
  const LONG = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
  const CLOCK = fmt({ hour: 'numeric', minute: '2-digit' });
  const clock = (iso) => CLOCK.format(new Date(iso));
  const day = (iso) => {
    const d = DATE.format(new Date(iso));
    return d === DATE.format(new Date()) ? 'اليوم' : d === DATE.format(new Date(Date.now() - 864e5)) ? 'أمس' : LONG.format(new Date(iso));
  };
  const when = (iso) => `${day(iso)} ${clock(iso)}`;

  // ———— وين هو ————
  /** سهم المتصفح والجوال يرجّع خطوة: محادثة ← قائمة ← الأنواع */
  function go(to, depth) {
    const now = at.item ? 2 : at.home ? 0 : 1;
    Object.assign(at, to);
    if (depth > now) history.pushState({ depth }, ''); else history.replaceState({ depth }, '');
    render();
    window.scrollTo(0, at.item && at.kind !== 'places' ? document.body.scrollHeight : 0);
  }
  window.addEventListener('popstate', (e) => {
    if (!app.className) return; // صفحة الدخول
    const depth = (e.state && e.state.depth) || 0;
    if (depth < 2) at.item = null;
    at.home = depth < 1;
    render();
  });
  const up = () => history.back();

  function out() {
    const token = session && session.access_token;
    if (token) send('/auth/v1/logout?scope=local', undefined, { token }).catch(() => undefined);
    login();
  }

  /** الأنواع وكم ينتظره في كل واحد، ونفس العدد في عنوان الصفحة: يبان والصفحة ورا غيرها */
  function menu() {
    const all = KINDS.reduce((n, [k]) => n + waiting(k), 0);
    document.title = all ? `(${all}) دعم عالطريق` : 'دعم عالطريق';
    return h('nav', {},
      title('الدعم'),
      h('div', { class: 'panel' }, ...KINDS.map(([id, label]) => {
        const n = waiting(id);
        return h('button', { class: `line kind${n ? ' has' : ''}`, 'aria-current': id === at.kind && 'true', onclick: () => go({ home: false, kind: id, tab: 'wait', item: null }, 1) },
          h('span', { class: 'what' }, label), n ? h('span', { class: 'n' }, String(n)) : null);
      })),
      h('button', { class: 'quiet', onclick: out }, 'اطلع'));
  }

  /** `part`: القائمة أو الشي المفتوح */
  function render() {
    const part = h('section', {});
    const nav = h('div', { class: 'nav' }, menu());
    const item = at.item && (at.kind === 'places' ? places : tickets).find((x) => x.id === at.item);
    refresh = null;
    if (at.item && !item) { gone(part); } else if (!item) list(part); else if (at.kind === 'places') place(part, item); else chat(part, item);
    const inner = refresh;
    app.className = `shell${at.home ? ' home' : ''}`;
    app.replaceChildren(nav, part);
    if (at.item && at.kind !== 'places') part.scrollTop = part.scrollHeight;
    refresh = () => { nav.replaceChildren(menu()); if (inner) inner(); else render(); };
  }

  const back = (name, sub, extra) => h('header', {}, h('button', { class: 'back', 'aria-label': 'رجوع', onclick: up }, '→'),
    h('div', { class: 'what' }, h('h2', {}, name), sub ? h('p', { class: 'sub' }, sub) : null), extra);
  const gone = (part) => part.append(back('الدعم'), h('p', { class: 'empty' }, at.kind === 'places' ? 'صاحب البلاغ سحبه.' : 'صاحبها حذفها.'));

  // ———— قائمة نوع واحد ————
  function list(part) {
    const n = waiting(at.kind);
    const tab = (id, label) => h('button', { 'aria-pressed': String(id === at.tab), onclick: () => { at.tab = id; render(); } }, label);
    const here = inKind(at.kind).filter((x) => (x.status === 'wait') === (at.tab === 'wait'));
    part.append(
      h('div', { class: 'listhead' }, back(kindOf(at.kind)[1]), h('div', { class: 'seg' }, tab('wait', n ? `تنتظرك ${n}` : 'تنتظرك'), tab('past', 'انتهت'))),
      here.length ? h('div', { class: 'panel' }, ...here.map(at.kind === 'places' ? placeRow : chatRow))
        : h('p', { class: 'empty' }, at.tab === 'wait' ? 'ما فيه شي ينتظرك.' : 'ما فيه شي هنا.'),
    );
  }

  const row = (id, name, sub) => h('button', { class: 'line', onclick: () => go({ item: id }, 2) }, h('span', { class: 'what' }, h('span', { class: 'one' }, name), h('span', { class: 'sub one' }, sub)));

  function placeRow(p) {
    const say = p.status === 'wait' ? [p.branch, p.reports.length ? `بلّغ عنه ${people(p.reports.length)}` : null] : [p.status === 'closed' ? 'انشال' : 'باقي', p.decidedAt ? when(p.decidedAt) : null];
    return row(p.id, nameOf(p), say.filter(Boolean).join(' · '));
  }

  /** اسمها أول كلامه (موضوعها)، ووقتها آخر كلامه: هو اللي ينتظر الرد */
  function chatRow(t) {
    const m = [...t.messages].reverse().find((x) => !x.support) || t.messages[0];
    return row(t.id, t.messages[0].body, t.status === 'wait' ? when(m.at) : `${t.status === 'done' ? 'خلصت' : 'رديت عليها'} · ${when(t.at)}`);
  }

  const EXPIRED = 'انتهى دخولك. اطلع وادخل من جديد.';
  const denied = (e) => e.status === 403 || e.status === 400 || e.status === 401;

  // ———— محادثة ————
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

  function chat(part, first) {
    let t = first;
    const bad = h('div', { class: 'bad', role: 'alert' });
    const box = h('textarea', { rows: '1', maxlength: '1000', 'aria-label': 'ردك', placeholder: 'اكتب ردك' });
    const btn = h('button', { class: 'send' }, 'أرسل');
    const said = h('div', { class: 'said' });
    const done = h('button', { class: 'link' }, 'خلصت');
    const grow = () => { box.style.height = 'auto'; if (box.scrollHeight) box.style.height = `${Math.min(box.scrollHeight + 2, 150)}px`; btn.classList.toggle('ready', !!box.value.trim()); };
    box.addEventListener('input', grow);
    const draw = () => {
      let d = '';
      said.replaceChildren(...t.messages.flatMap((m) => {
        const bubble = h('div', { class: `bubble${m.support ? ' me' : ''}` }, h('p', {}, m.body), h('time', {}, clock(m.at)));
        const now = day(m.at);
        if (now === d) return [bubble];
        d = now;
        return [h('p', { class: 'day' }, now), bubble];
      }));
      done.hidden = t.status !== 'wait';
    };
    // نفس الرقم لو أعاد بعد ما انقطع النت: الرد ما ينكتب مرتين
    let id = uuid();
    let sent = '';
    /** `text`: null = خلصت بدون رد */
    const answer = (withText) => busy(part, async () => {
      bad.textContent = '';
      const text = withText ? box.value.trim() : null;
      if (withText && !text) { bad.textContent = 'اكتب ردك أول.'; return; }
      if (sent !== (text || '')) { id = uuid(); sent = text || ''; }
      try {
        await rpc('support_answer', { p_ticket: t.id, p_id: id, p_body: text, p_seen: t.messages[t.messages.length - 1].at });
      } catch (e) {
        if (e.code === 'P0003') { if (await load(true)) bad.textContent = 'كتب شي جديد. شوفه قبل ترد.'; } else {
          bad.textContent = e.code === 'P0002' ? 'صاحبها حذفها.' : denied(e) ? EXPIRED : `ما انرسل. ${OFFLINE}`;
        }
        return;
      }
      id = uuid();
      sent = '';
      box.value = '';
      grow();
      await load(true);
      if (!withText) up();
    });
    btn.addEventListener('click', answer(true));
    done.addEventListener('click', answer(false));
    part.className = 'chat';
    part.append(back(kindOf(t.kind)[2], t.about, done), said, h('div', { class: 'foot' }, bad, h('div', { class: 'say' }, box, btn)));
    draw();
    refresh = () => {
      const next = tickets.find((x) => x.id === t.id);
      if (!next) { bad.textContent = 'صاحبها حذفها.'; return; }
      const more = next.messages.length > t.messages.length;
      t = next;
      draw();
      if (more) (part.scrollHeight > part.clientHeight ? part : document.documentElement).scrollTop = 1e6;
    };
  }

  // ———— محل ————
  /** المحل في خرائط Google: رقمه وصوره وأوقاته. رابط عادي، ما يصرف من طلباتنا */
  function mapUrl(p) {
    const q = new URLSearchParams({ api: '1', query: p.lat !== null && p.lon !== null && !p.name ? `${p.lat},${p.lon}` : [p.name, p.branch].filter(Boolean).join(' ') });
    if (p.id.startsWith('gp:')) q.set('query_place_id', p.id.slice(3));
    return `https://www.google.com/maps/search/?${q}`;
  }

  function place(part, p) {
    const bad = h('div', { class: 'bad', role: 'alert' });
    const near = p.reports.filter((r) => r.onSite).length;
    const total = p.reports.length;
    const fact = (label, ...value) => h('div', { class: 'fact' }, h('span', { class: 'sub' }, label), h('span', { class: 'value' }, ...value));
    const decide = (status) => busy(part, async () => {
      bad.textContent = '';
      try {
        await rpc('support_decide', { p_place: p.id, p_status: status });
      } catch (e) {
        bad.textContent = e.code === 'P0002' ? 'صاحب البلاغ سحبه.' : denied(e) ? EXPIRED : `ما انحفظ. ${OFFLINE}`;
        return;
      }
      await load(true);
      up();
    });
    const choice = (status, label, note, cls) => h('div', {}, h('button', { class: `btn ${cls}`, onclick: decide(status) }, label), h('p', { class: 'sub' }, note));
    part.className = 'store';
    part.append(back(nameOf(p), p.branch),
      h('div', { class: 'panel' },
        total ? fact('بلّغ عنه', people(total)) : null,
        total ? fact('كان عند المحل', !near ? 'محد' : near === total ? (total === 1 ? 'إيه' : 'كلهم') : near === 1 ? 'واحد منهم' : `${near} منهم`) : null,
        ...p.reports.filter((r) => r.note).map((r) => fact('ملاحظة', r.note)),
        total ? fact('آخر بلاغ', when(p.reports[0].at)) : null,
        p.decidedAt ? fact(p.status === 'closed' ? 'انشال' : p.status === 'open' ? 'قلت باقي' : 'آخر قرار', when(p.decidedAt)) : null,
        fact('المكان', h('a', { class: 'link', href: mapUrl(p), target: '_blank', rel: 'noopener noreferrer' }, 'شوفه بالخريطة'))),
      h('div', { class: 'foot' }, bad, h('div', { class: 'choices' },
        p.status !== 'closed' && choice('closed', 'مقفل، شيله', 'يختفي عند الناس كلهم', 'red'),
        p.status !== 'open' && choice('open', p.status === 'closed' ? 'فاتح، رجّعه' : 'فاتح، خلّه', p.status === 'closed' ? 'يرجع يطلع لهم' : 'يبقى ويطلع لهم', ''))));
    // ما يتبدل تحت يده وهو يقرر: لو جا بلاغ جديد يبان في القائمة
    refresh = () => undefined;
  }

  try { session = JSON.parse(sessionStorage.getItem(SAVED) || 'null'); } catch { session = null; }
  history.replaceState({ depth: 0 }, '');
  // ما فيه إشعار للدعم للحين: الصفحة المفتوحة تتحدث لحالها، وأول ما يرجع لها
  const again = () => { if (session && app.className && !document.hidden) load(true); };
  setInterval(again, 30000);
  document.addEventListener('visibilitychange', again);
  if (session && session.access_token) load(); else login();
})();
