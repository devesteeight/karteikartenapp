// Service Worker: macht die App offline-fähig.
// App-Dateien: erst Netz, bei Offline aus dem Cache. CDN-Bibliotheken: aus dem Cache, sonst Netz.
const CACHE = 'kk-v3';
const APP = ['./', 'index.html', 'style.css', 'app.js', 'parser.js', 'store.js', 'beispiel/01-datenbanken.md', 'beispiel/02-statistik.md', 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const put = res => { if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; };

  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(put)));
  } else if (url.origin === location.origin) {
    // cache: 'no-cache' = beim Server nachfragen, nie eine veraltete Browser-Kopie nehmen
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(put).catch(() => caches.match(req, { ignoreSearch: true })));
  }
});
