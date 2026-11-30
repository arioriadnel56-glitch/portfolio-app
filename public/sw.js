const CACHE_NAME = 'adnel-portfolio-v4';
const APP_SHELL = ['/', '/index.html', '/styles.css', '/theme.js', '/app.js', '/manifest.json', '/fonts/manrope-latin-wght-normal.woff2'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Ne met en cache que les pages/fichiers statiques du site lui-même :
// jamais les appels /api/ (données toujours à jour), et jamais les
// ressources externes (comme Google Fonts) — sinon la politique de
// sécurité du site (CSP) bloque la requête et casse le chargement.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // On ne garde en cache que les réponses valides (pas les erreurs 404/500).
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || (event.request.mode === 'navigate' ? caches.match('/') : undefined)))
  );
});