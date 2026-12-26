// Service Worker — Creaciones JJ App Interna v2.3.0 (Security Hardened)
const CACHE_NAME = 'creaciones-jj-interna-v2.3.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './styles-modern-v2.css',
  './firebase-config.js',
  './app-registrar-fix.js',
  './app-modern-v2.js',
  './logo_creaciones_jj.png',
  './manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(STATIC_ASSETS.map((a) => cache.add(a).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.action === 'skipWaiting') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Never cache external dynamic APIs (Google Apps Script, DolarAPI, Gemini)
  if (
    req.url.includes('workers.dev') ||
    req.url.includes('script.google.com') ||
    req.url.includes('script.googleusercontent.com') ||
    req.url.includes('dolarapi.com') ||
    req.url.includes('er-api.com') ||
    req.url.includes('generativelanguage.googleapis.com')
  ) {
    event.respondWith(
      fetch(req).catch(() => new Response(JSON.stringify({ ok: false, offline: true }), {
        headers: { 'Content-Type': 'application/json' }
      }))
    );
    return;
  }

  // Network-First with timeout fallback to cache
  event.respondWith(
    (function () {
      const networkPromise = fetch(req, { cache: 'no-cache' }).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      });

      const timeoutFallback = new Promise((resolve, reject) => {
        setTimeout(() => {
          caches.match(req).then((cached) => {
            if (cached) resolve(cached);
            else reject(new Error('network_timeout_no_cache'));
          });
        }, 6000);
      });

      return Promise.race([networkPromise, timeoutFallback]).catch(() =>
        networkPromise.catch(() => caches.match(req))
      );
    })()
  );
});

self.addEventListener('push', (event) => {
  let data = { title: 'Creaciones JJ', body: 'Tienes actualizaciones en el taller.' };
  if (event.data) {
    try { data = event.data.json(); } catch (e) { data.body = event.data.text(); }
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: './logo_creaciones_jj.png',
      badge: './logo_creaciones_jj.png',
      vibrate: [180, 90, 180]
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      if (list.length > 0 && 'focus' in list[0]) return list[0].focus();
      if (self.clients.openWindow) return self.clients.openWindow('./');
    })
  );
});
