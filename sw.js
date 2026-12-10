/* HMMI Activity Book — offline shell.
   The app page and its icons are kept on the phone so the app opens with no signal.
   Server calls are POST and are never cached; the app's own offline queue handles those. */
const V = 'hmmi-5';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png',
  './icons/icon-512.png', './icons/maskable-192.png', './icons/maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // server calls: straight to the network
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;             // Apps Script: straight to the network
  // Serve from the phone at once, then fetch a fresh copy for next time.
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(r => {
      if (r && r.status === 200) { const c = r.clone(); caches.open(V).then(x => x.put(req, c)); }
      return r;
    }).catch(() => hit || caches.match('./index.html'));
    return hit || net;
  }));
});
