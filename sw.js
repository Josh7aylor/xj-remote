// Cache only this app's shell. Network first, with offline fallback.
const NAME = 'xj-remote-2';
const SHELL = ['./', './bluetooth-link.js'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(NAME).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys
    .filter(k => k.startsWith('xj-remote-') && k !== NAME)
    .map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(NAME);
    try {
      const response = await fetch(e.request);
      if (response.ok) {
        try { await cache.put(e.request, response.clone()); } catch {}
      }
      return response;
    } catch {
      return await cache.match(e.request) ||
        (e.request.mode === 'navigate' && await cache.match('./')) || Response.error();
    }
  })());
});
