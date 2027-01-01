// يفتح «عالطريق» بدون نت أو بنت ضعيف (أغراضك محفوظة في الجوال أصلًا). الصفحة من الشبكة أول عشان كل رفع يوصل على طول، ولو تأخرت من المحفوظ.
// ملفات البناء اسمها يتغير مع كل نسخة، فالمحفوظ منها ما يقدم. الأماكن والخرائط والطرق من سيرفرات ثانية، وما نلمسها.
const CACHE = 'alatareeq-app-1';
/** ننتظر الصفحة الجديدة كذا، ثم نفتح بالمحفوظة والجديدة تنحفظ للفتحة الجاية. كانت ٣٫٥ ثانية بيضاء مع كل فتحة بنت بطيء */
const PAGE_WAIT_MS = 1000;
const BUILT = /^\/(_expo|assets|fonts|icons|vendor)\//;
/** ملفات النسخ القديمة تنشال، وإلا تكبر مع كل رفع */
const KEEP_BUILT = 40;

/** الخريطة: تنحفظ من أول، فما ينتظرها أول ما يختار وجهته */
const MAP = ['/vendor/leaflet-1.9.4/leaflet.css', '/vendor/leaflet-1.9.4/leaflet.js'];

/**
 * أول فتحة تحمّل ملفاتها قبل ما نشتغل، فما كان ينحفظ منها شي وثاني فتحة تنتظر الشبكة من جديد. نحفظ الصفحة وكودها وخطها الحين. الخط مكتوب في
 * رأس الصفحة (`Link` في vercel.json).
 */
async function warm() {
  const res = await fetch('/');
  if (!res.ok) return;
  const html = await res.clone().text();
  const fonts = [...(res.headers.get('link') || '').matchAll(/<(\/fonts\/[^>]+)>/g)].map((m) => m[1]);
  const code = [...html.matchAll(/src="(\/_expo\/[^"]+)"/g)].map((m) => m[1]);
  await (await caches.open(CACHE)).put('/', res);
  await Promise.all([...code, ...fonts, ...MAP].map((path) => built(new Request(new URL(path, self.location.origin)))));
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(warm().catch(() => undefined));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

/** أي عنوان ما له ملف يرجع صفحة التطبيق (`rewrites` في vercel.json): لا نحفظها على إنها ملف كود */
const isFile = (res) => res.ok && !(res.headers.get('content-type') || '').includes('text/html');

async function page(event) {
  const req = event.request;
  const cache = await caches.open(CACHE);
  let kept;
  const fresh = fetch(req).then((res) => {
    if (res.ok) kept = cache.put('/', res.clone());
    return res;
  });
  // فتحنا بالمحفوظة: المتصفح ما يوقفنا لين تنحفظ الجديدة
  event.waitUntil(fresh.then(() => kept).catch(() => undefined));
  const late = new Promise((done) => setTimeout(done, PAGE_WAIT_MS));
  const got = await Promise.race([fresh.catch(() => undefined), late]);
  return got || (await cache.match('/')) || fresh;
}

async function built(req) {
  const cache = await caches.open(CACHE);
  const have = await cache.match(req);
  if (have) return have;
  const res = await fetch(req);
  if (isFile(res)) {
    await cache.put(req, res.clone());
    const files = (await cache.keys()).filter((r) => BUILT.test(new URL(r.url).pathname));
    for (const old of files.slice(0, Math.max(0, files.length - KEEP_BUILT))) await cache.delete(old);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    if (url.pathname === '/') event.respondWith(page(event));
  } else if (BUILT.test(url.pathname)) event.respondWith(built(req));
});
