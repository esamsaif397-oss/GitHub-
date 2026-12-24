const CACHE = 'yd3d-v25';
const CORE = [
  './', './index.html', './css/style3d.css',
  './js/main3d.js', './js/audio3d.js', './js/voices-data.js', './js/ai-art.js',
  './js/voices.js', './js/cinematic.js', './js/controls.js', './js/multiplayer.js',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return res;
  }).catch(() => caches.match('./'))));
});
