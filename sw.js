/* 由 build_site.py 生成，别手改 */
const CACHE = 'dada-v77-fff439addd';
const ASSETS = ['./manifest.json', './icon-180.png', './icon-512.png',
  './bg-night.webp', './bg-day.webp', './avatar.webp', './cat-w.webp', './cat-b.webp',
  './dada-serif-900.woff2', './dada-serif-600.woff2'];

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
    /* 页面本身：先走网络，新版本一发布就立刻可见；网络不通再退回缓存，离线照样开得起来 */
    const key = new Request(u.origin + (u.pathname === '/' ? '/index.html' : u.pathname));
    try {
      const r = await fetch(req, { cache: 'no-cache' });
      if (r && r.ok) cache.put(key, r.clone());
      return r;
    } catch (err) {
      const hit = (await cache.match(key, { ignoreSearch: true })) ||
                  (await cache.match('./index.html', { ignoreSearch: true }));
      if (hit) return hit;
      throw err;
    }
  })());
});
