// Service worker: makes the app installable, keeps its own files for speed, and shows a
// friendly page when there is no connection. Location data is never kept: nothing under
// /api/ and no page is ever cached, apart from the offline page itself.

// The build replaces this with the name of the app's main file (vite.config.ts).
const BUILD = '__BUILD__';
const CACHE_NAME = 'locations-' + BUILD;
// The whole app is about 100 files. Past this, the oldest go first.
const MAX_ENTRIES = 150;
// Boundary files and rail tiles are versioned in their URL, so they get their
// own long-lived cache that a new app build does not throw away.
const STATIC_CACHE = 'locations-static-v1';
const STATIC_MAX_ENTRIES = 600;
const OFFLINE_PAGE = '/offline';
const OFFLINE_FILES = [OFFLINE_PAGE, '/theme-boot.js'];
const ICONS = ['/favicon.svg', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/icon-512-maskable.png'];

self.addEventListener('install', (event) => {
  // No skipWaiting: the page asks for it, so a new version never swaps in mid-task.
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(OFFLINE_FILES)));
});

self.addEventListener('message', (event) => {
  if (event.data === 'build') event.ports[0].postMessage(BUILD);
  if (event.data === 'activate') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function fromCacheFirst(event, cacheName = CACHE_NAME, maxEntries = MAX_ENTRIES) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  // After a deploy, a file that no longer exists is answered with the home page. Keeping
  // that as if it were the script would break the app until the cache was cleared.
  const isPage = (res.headers.get('content-type') || '').includes('text/html');
  if (res.ok && !isPage) {
    const copy = res.clone();
    event.waitUntil(
      (async () => {
        await cache.put(event.request, copy);
        const kept = (await cache.keys()).filter((r) => !OFFLINE_FILES.includes(new URL(r.url).pathname));
        for (const old of kept.slice(0, Math.max(0, kept.length - maxEntries))) await cache.delete(old);
      })(),
    );
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_PAGE)));
  } else if (url.pathname === '/theme-boot.js') {
    event.respondWith(fetch(req).catch(() => caches.match(url.pathname)));
  } else if (url.pathname.startsWith('/geo/') || url.pathname.startsWith('/assets/rail/')) {
    event.respondWith(fromCacheFirst(event, STATIC_CACHE, STATIC_MAX_ENTRIES));
  } else if (url.pathname.startsWith('/assets/') || ICONS.includes(url.pathname)) {
    event.respondWith(fromCacheFirst(event));
  }
});
