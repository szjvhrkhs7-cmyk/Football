const CACHE = 'pulse-v3.1.3';
const APP_SHELL = ['./pulse3.css?v=3.1.3', './universal.css?v=3.1.3', './repayment.js?v=2.0', './index.html?v=3.1.3', './styles.css?v=2.0', './light.css?v=2.0', './sections.css?v=2.0', './legacy-data.js?v=2.0', './app.js?v=3.1.3', './loans.js?v=2.0', './vendor/supabase-2.45.4.js', './manifest.webmanifest?v=3.1.3', './icon.svg?v=3.0', './logo-mark.svg?v=3.0', './apple-touch-icon-v5.png', './icon-192-v5.png', './icon-512-v5.png'];

self.addEventListener('install', event => {
  // Complete the new offline shell before activating it. Do not reload open forms:
  // existing pages keep their scripts and switch to the new version on navigation.
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('pulse-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL('./', self.location).pathname)) return;

  if (event.request.mode === 'navigate') {
    // An auth callback URL must never enter the cache with its query tokens.
    event.respondWith(caches.match('./index.html?v=3.1.3').then(cached => cached || fetch(event.request)));
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => new Response('Нет подключения', { status: 503 }));
    })
  );
});

