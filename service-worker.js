const CACHE_NAME = 'fools-calendar-v23';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=23',
  './manifest.json',
  './js/app.js?v=23',
  './js/i18n.js',
  './js/logic.js',
  './js/storage.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Do not cache external API calls (e.g. Supabase)
  if (url.origin !== self.location.origin) return;

  // Network-first for same-origin app assets so updates deploy immediately on GitHub Pages
  // while keeping offline PWA fallback via CacheStorage. Never touches localStorage.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
