/* 由 build_site.py 生成，别手改 */
const CACHE = 'dada-v160-817cc2098e';
const ASSETS = ['./manifest.json', './icon-180.png', './icon-512.png',
  './bg-night.webp?v=919c68', './bg-day.webp', './avatar.webp', './cat-w.webp', './cat-b.webp',
  './index.html', './for-ii/index.html',
  './app.css?v=6a92663e',
  './app.js?v=082171be'];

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
      /* 静态资源：URL 里带 ?v=<内容指纹>，换了版本就是新地址，所以按原样（含查询串）精确匹配。
         以前用 ignoreSearch，旧缓存里那份 app.js 会把新哈希的请求也接走，页面变成「新壳旧芯」 */
      const hit = await cache.match(req);
      if (hit) {
        fetch(req).then(r => { if (r && r.ok) cache.put(req, r.clone()); }).catch(() => {});
        return hit;
      }
      return fetch(req).then(r => {
        if (r && r.ok) cache.put(req, r.clone());
        return r;
      });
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
    const hit = await cache.match(key);
    if (hit) { net.catch(() => {}); return hit; }
    try {
      return await net;
    } catch (err) {
      const old = await cache.match('./index.html');
      if (old) return old;
      throw err;
    }
  })());
});
