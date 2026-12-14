/* HMMI Activity Book has moved to https://hmmi-activity-book.web.app.
   This replaces the old offline copy on phones: it takes over at once, deletes the old
   app's stored files, sends any open window to the new address, then removes itself. */
const LIVE = 'https://hmmi-activity-book.web.app/';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) await caches.delete(k);
      await self.clients.claim();
      for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(LIVE);
      await self.registration.unregister();
    })(),
  );
});
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') e.respondWith(Response.redirect(LIVE, 302));
});
