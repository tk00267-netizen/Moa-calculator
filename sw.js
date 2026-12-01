const CACHE_NAME = 'moa-counter-pwa-v5-icon';
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/notif-icon-192.png',
  '/badge-96.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/index.html')))
  );
});

// Real Web Push handler (colorful rounded app icon + transparent speech-bubble badge!)
self.addEventListener('push', (event) => {
  let payload = {
    title: '💬 모아스터디카페 새 알림',
    body: '새로운 메신저 소식이 도착했습니다.',
    tab: 'posts',
    url: '/?open=feed&tab=posts',
    tag: 'moa-msg'
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    }
  } catch (e) {
    try {
      const txt = event.data ? event.data.text() : '';
      if (txt) payload.body = txt;
    } catch (e2) {}
  }

  const options = {
    body: payload.body,
    icon: '/notif-icon-192.png',
    badge: '/badge-96.png',
    vibrate: [180, 70, 180],
    tag: payload.tag || 'moa-msg',
    renotify: true,
    requireInteraction: false,
    data: {
      url: payload.url || `/?open=feed&tab=${payload.tab || 'posts'}`,
      tab: payload.tab || 'posts'
    }
  };

  event.waitUntil(
    self.registration.showNotification(payload.title, options)
  );
});

// Tap notification popup -> focus existing app window or open straight into Messenger
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/?open=feed&tab=posts';
  const targetTab = data.tab || 'posts';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && 'focus' in client) {
          client.postMessage({ type: 'OPEN_FEED', tab: targetTab });
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
