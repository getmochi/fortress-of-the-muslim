// Offline support for the phone/web version (the Windows app doesn't use this file).
//
// The whole app is kept on the phone as one complete version and is always opened from that
// copy, so it opens at once and can never hang on a slow or stalled connection.
// When a new version is published this file changes (VERSION below), the browser downloads the
// complete new version in the background, and only when every file has arrived does it replace
// the old one. A half-downloaded update is never used.
//
// VERSION and FILES are written by tools/stamp_sw.py — don't edit them by hand.
const VERSION = '99f2b2328cfa';
const FILES = ['./', 'adhkar.json', 'app.js', 'apple-touch-icon.png', 'fonts/indopak.woff2', 'fonts/inter-400.woff2', 'fonts/inter-600.woff2', 'fonts/inter-700.woff2', 'fonts/inter-800.woff2', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'icon.png', 'index.html', 'manifest.json', 'styles.css'];
const CACHE = 'fortress-' + VERSION;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))   // 'reload': skip the browser's own cache, get the real new files
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('fortress-') && k !== CACHE).map(k => caches.delete(k))))   // old versions don't pile up
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? await c.match('./') : undefined);
    return hit || fetch(e.request);
  }));
});
