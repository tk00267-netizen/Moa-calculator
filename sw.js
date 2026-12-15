const CACHE_NAME = 'moa-counter-pwa-v5.4.3';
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

// Real Web Push handler (supports Messenger + Owner Inventory Alerts)
self.addEventListener('push', (event) => {
  let payload = {
    title: '💬 모아스터디카페 새 알림',
    body: '새로운 소식이 도착했습니다.',
    open: 'feed',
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

  const openTarget = payload.open === 'inv' ? 'inv' : 'feed';
  const defaultUrl = openTarget === 'inv'
    ? '/?open=inv'
    : `/?open=feed&tab=${payload.tab || 'posts'}`;

  const options = {
    body: payload.body,
    icon: '/notif-icon-192.png',
    badge: '/badge-96.png',
    vibrate: [180, 70, 180],
    tag: payload.tag || (openTarget === 'inv' ? 'moa-inv' : 'moa-msg'),
    renotify: true,
    requireInteraction: false,
    data: {
      open: openTarget,
      url: payload.url || defaultUrl,
      tab: payload.tab || 'posts'
    }
  };

  event.waitUntil(
    self.registration.showNotification(payload.title, options)
  );
});

// Tap notification popup -> open Inventory or Messenger directly
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const openTarget = data.open === 'inv' ? 'inv' : 'feed';
  const targetUrl = data.url || (openTarget === 'inv' ? '/?open=inv' : '/?open=feed&tab=posts');
  const targetTab = data.tab || 'posts';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && 'focus' in client) {
          if (openTarget === 'inv') {
            client.postMessage({ type: 'OPEN_INV' });
          } else {
            client.postMessage({ type: 'OPEN_FEED', tab: targetTab });
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
