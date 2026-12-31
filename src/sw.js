/* 해자레이더 서비스워커. 버전과 앱 파일 목록은 scripts/build-sw.ts 가 채운다. */
const V = '__VERSION__', SHELL = 'hr-shell-' + V, DATA = 'hr-data';
const FILES = __SHELL__;
const CORE = ['./data/home.json', './data/index.json', './data/market.json', './data/quality.json', './data/status.json'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    await (await caches.open(SHELL)).addAll(FILES.map((u) => new Request(u, { cache: 'reload' })));
    const d = await caches.open(DATA);
    await Promise.all(CORE.map((u) => fetch(u).then((r) => (r.ok ? d.put(u, r) : null)).catch(() => null)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('hr-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms));
/** 새 자료를 먼저 찾고, 느리거나 끊기면 저장된 마지막 자료를 준다 */
async function fresh(req, name, ms) {
  const c = await caches.open(name), net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; });
  net.catch(() => {});
  try {
    const r = await Promise.race([net, timeout(ms)]);
    if (r.ok) return r;
    return (await c.match(req)) || r;
  } catch {
    return (await c.match(req)) || net;
  }
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      try { const r = await Promise.race([fetch(e.request), timeout(3000)]); if (r.ok) return r; } catch { /* 저장본으로 */ }
      return (await caches.match('./index.html')) || fetch(e.request);
    })());
  } else if (u.pathname.includes('/data/')) e.respondWith(fresh(e.request, DATA, 5000));
  else e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'save') return;
  e.waitUntil((async () => {
    const c = await caches.open(DATA), urls = e.data.urls; let done = 0;
    const work = async () => { for (let u = urls.shift(); u; u = urls.shift()) { try { const r = await fetch(u); if (r.ok) await c.put(u, r); } catch { /* 다음에 다시 */ } done++; if (done % 10 === 0 || done === total) e.ports[0]?.postMessage({ done, total }); } };
    const total = urls.length;
    await Promise.all(Array.from({ length: 4 }, work));
  })());
});
