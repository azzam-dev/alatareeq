// يفتح «عالطريق» بدون نت أو بنت ضعيف (أغراضك محفوظة في الجوال أصلًا). الصفحة من الشبكة أول عشان كل رفع يوصل على طول، ولو تأخرت من المحفوظ.
// ملفات البناء اسمها يتغير مع كل نسخة، فالمحفوظ منها ما يقدم. الأماكن والخرائط والطرق من سيرفرات ثانية، وما نلمسها.
const CACHE = 'alatareeq-app-1';
const PAGE_WAIT_MS = 3500;
const BUILT = /^\/(_expo|assets|icons|vendor)\//;
/** ملفات النسخ القديمة تنشال، وإلا تكبر مع كل رفع */
const KEEP_BUILT = 40;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

/** أي عنوان ما له ملف يرجع صفحة التطبيق (`rewrites` في vercel.json): لا نحفظها على إنها ملف كود */
const isFile = (res) => res.ok && !(res.headers.get('content-type') || '').includes('text/html');

async function page(req) {
  const cache = await caches.open(CACHE);
  const fresh = fetch(req).then((res) => {
    if (res.ok) cache.put('/', res.clone());
    return res;
  });
  fresh.catch(() => undefined);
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
    if (url.pathname === '/') event.respondWith(page(req));
  } else if (BUILT.test(url.pathname)) event.respondWith(built(req));
});
