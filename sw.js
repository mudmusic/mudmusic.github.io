/* 由 build_site.py 生成，别手改 */
const CACHE = 'dada-v102-dad9ac31dc';
const ASSETS = ['./manifest.json', './icon-180.png', './icon-512.png',
  './bg-night.webp', './bg-day.webp', './avatar.webp', './cat-w.webp', './cat-b.webp',
  './index.html', './for-ii/index.html',
  './app.css?v=cc7197e9',
  './app.js?v=67b3269e'];

self.addEventListener('install', e => {
  self.skipWaiting();
  /* 逐个加：某一个 404 不影响其它的进缓存 */
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(ASSETS.map(u => c.add(u).catch(() => {}))))
    .catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* 先给缓存（秒开），同时后台拉新版本，下次打开就是新的 */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) return;      /* 网易云封面等外链不插手 */
  if (u.pathname.slice(-8) === '/ver.txt') return;   /* 版本号必须每次问服务器，不能被缓存挡住 */
  const isDoc = req.mode === 'navigate';
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!isDoc) {
      /* 静态资源：先给缓存（秒开），后台顺手更新 */
      const hit = await cache.match(req, { ignoreSearch: true });
      const net = fetch(req).then(r => {
        if (r && r.ok) cache.put(req, r.clone());
        return r;
      }).catch(() => hit);
      if (hit) { net; return hit; }
      return net;
    }
    /* 页面本身：先给缓存（秒开），后台同时拉新版写回缓存，下次打开就是新的；
       带 ?v= 的是「版本对不上、强制重开」，那种只认网络，避免又被缓存挡回去 */
    const key = new Request(u.origin + (u.pathname.slice(-1) === '/' ? u.pathname + 'index.html' : u.pathname));
    const force = /[?&]v=/.test(u.search);
    const net = fetch(req, { cache: 'no-cache' }).then(r => {
      if (r && r.ok) cache.put(key, r.clone());
      return r;
    });
    if (force) return net;
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) { net.catch(() => {}); return hit; }
    try {
      return await net;
    } catch (err) {
      const old = await cache.match('./index.html', { ignoreSearch: true });
      if (old) return old;
      throw err;
    }
  })());
});
