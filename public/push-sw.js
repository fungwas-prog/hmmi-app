// Push notifications for the web app (imported into the service worker).
self.addEventListener('push', (event) => {
  let msg;
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { notification: { title: 'HMMI', body: event.data ? event.data.text() : '' } };
  }
  const n = msg.notification || {};
  const tab = (msg.data && msg.data.tab) || 'home';
  event.waitUntil(
    self.registration.showNotification(n.title || 'HMMI', {
      body: n.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon-32.png',
      // (A notice about one event or card opens the app at it.)
      data: {
        url:
          `/?tab=${encodeURIComponent(tab)}` +
          (msg.data && msg.data.plan ? `&plan=${encodeURIComponent(msg.data.plan)}` : '') +
          (msg.data && msg.data.card ? `&card=${encodeURIComponent(msg.data.card)}` : ''),
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
