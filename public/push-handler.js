// This file is loaded into the PWA service worker by Workbox importScripts.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  const title = typeof data.title === 'string' ? data.title : 'LIFE OS';
  const body = typeof data.body === 'string' ? data.body : 'Новое напоминание';
  const url = typeof data.url === 'string' && data.url.startsWith('./') ? data.url : './?tab=notifications';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    icon: './favicon.svg',
    badge: './favicon.svg',
    data: { url }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './?tab=notifications', self.registration.scope);
  if (target.origin !== self.location.origin || !target.href.startsWith(self.registration.scope)) return;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients => {
    for (const client of clients) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target.href);
        return;
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(target.href);
  }));
});
