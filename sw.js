// My Garden Tracking v0.2.1 — Network-First Service Worker (MGT-25 / GOV-03)
const CACHE_NAME = 'my-garden-tracker-v0.2.1';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=0.2.1',
  './grid.css?v=0.2.1',
  './app.js?v=0.2.1',
  './db.js?v=0.2.1',
  './media-store.js?v=0.2.1',
  './bed-utils.js?v=0.2.1',
  './plant-data.js?v=0.2.1',
  './bed-wizard.js?v=0.2.1',
  './plantings-ui.js?v=0.2.1',
  './yard-grid-ui.js?v=0.2.1',
  './bed-grid-ui.js?v=0.2.1'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        APP_SHELL.map((url) =>
          fetch(url, { cache: 'no-cache' }).then((res) => (res.ok ? cache.put(url, res) : null))
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request) || await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('./index.html');
        return new Response('Offline — resource not cached locally.', { status: 503 });
      })
  );
});
