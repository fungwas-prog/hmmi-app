/* The old test address now sends everyone to the live app (https://hmmi-activity-book.web.app).
   This replaces the test copy installed on phones: it takes over at once, deletes the stored
   files, sends any open window to the live app, then removes itself. */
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
