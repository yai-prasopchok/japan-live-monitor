const VERSION = '4';
const CACHE = `japan-live-v${VERSION}`;
const STATIC = [
  './',
  './index.html',
  './style.css',
  './areas.js',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
];

// live / dynamic sources — never cache
const PASSTHROUGH = [
  'youtube.com',
  'ytimg.com',
  'script.google.com',
  'script.googleusercontent.com',
  'open-meteo.com',
  'openstreetmap.org',
  'fonts.googleapis.com',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(STATIC))
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function putInCache(req, res) {
  if (res && res.status === 200) {
    const clone = res.clone();
    caches.open(CACHE).then(c => c.put(req, clone));
  }
  return res;
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (PASSTHROUGH.some(h => url.hostname.includes(h))) return;

  // Our own files (page, CSS, JS, icons): network first, so a new deploy shows
  // up on the next visit. Fall back to the cached copy only when offline.
  if (e.request.mode === 'navigate' || url.origin === self.location.origin) {
    e.respondWith(
      fetch(e.request)
        .then(res => putInCache(e.request, res))
        .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // Third-party static files (Leaflet, font files): cache first.
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request).then(res => putInCache(e.request, res)))
  );
});
