// Rem装机参谋 Service Worker：离线缓存外壳与静态数据（配置生成引擎可纯本地在浏览器运行）
const CACHE = 'pcb-shell-v8';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/perf.js', '/manifest.webmanifest',
  '/ui/brands.js', '/ui/components.js', '/ui/shell.css',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png',
  '/images/rem.png', '/images/douyin-avatar.jpg',
  '/engine/parser.mjs', '/engine/compat.mjs', '/engine/recommend.mjs', '/engine/fps.mjs', '/engine/diy.mjs', '/engine/xianyu.mjs',
  '/api/parts', '/api/meta', '/api/quotes', '/api/reference', '/api/saved',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map(async (url) => {
      try { const r = await fetch(url, { cache: 'no-cache' }); if (r.ok) await cache.put(url, r.clone()); } catch { /* offline first run */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    // 网络优先，失败读缓存（离线时仍可读上次的目录/报价）
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh.ok) {
          const cache = await caches.open(CACHE);
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        const cached = await caches.match(req);
        if (cached) return cached;
        return new Response(JSON.stringify({ ok: false, offline: true, error: '离线模式：无网络连接' }), {
          status: 503, headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }
    })());
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(req); }
      catch { return (await caches.match('/index.html')) || (await caches.match('/')) || Response.error(); }
    })());
    return;
  }

  // 代码/样式走「网络优先」：升级后立即生效；断网再退回缓存（旧策略是缓存优先，升级后页面仍是老代码）
  const isCode = /\.(?:js|mjs|css|html|webmanifest)$/.test(url.pathname) || url.pathname === '/';
  if (isCode) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh.ok) (await caches.open(CACHE)).put(req, fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        return (await caches.match(req)) || new Response('', { status: 504 });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh.ok) (await caches.open(CACHE)).put(req, fresh.clone()).catch(() => {});
      return fresh;
    } catch {
      return new Response('', { status: 504 });
    }
  })());
});
