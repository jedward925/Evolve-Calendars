self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : { title: 'Reminder', body: '' };
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: '/icon-192.png', tag: `alert-${d.id}`, data: { day: d.day } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const day = e.notification.data && e.notification.data.day;
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((list) => {
      if (list[0]) {
        list[0].postMessage({ day });
        return list[0].focus();
      }
      return self.clients.openWindow(day ? `/?day=${day}` : '/');
    }),
  );
});
