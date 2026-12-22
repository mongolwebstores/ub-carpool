// Keeps the app opening without internet. The map file is left to the browser; the ride list works without it.
const CACHE = 'ub-carpool-3';
// some hosts label files "Vary: Origin"; without ignoreVary the saved copy would not be found
const saved = (r) => caches.match(r, { ignoreVary: true });
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const page = await fetch('./');
  const files = (await page.clone().text()).match(/\.\/assets\/[^"]+/g) || []; // the app's own code and styles
  await cache.put('./', page);
  await cache.addAll(['./manifest.webmanifest', './data/roads.json', ...files]);
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('ub-carpool') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('.pmtiles')) return;
  const keep = (r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  };
  // built files never change their content; everything else asks the network first
  e.respondWith(u.pathname.includes('/assets/')
    ? saved(e.request).then((hit) => hit || fetch(e.request).then(keep))
    : fetch(e.request).then(keep).catch(() => saved(e.request).then((hit) => hit || saved('./'))));
});
