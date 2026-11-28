
const CACHE = 'igtrade-shell-v3';

const CORE = [
  '/',
  '/index.html',
  '/manifest.webmanifest'
];

// Install Service Worker
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(CORE))
  );

  self.skipWaiting();
});

// Activate Service Worker
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(
            key => key.startsWith('igtrade-shell-') && key !== CACHE
          )
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// Fetch requests
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Always fetch latest HTML
  if (
    request.mode === 'navigate' ||
    url.pathname === '/index.html'
  ) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then(response => {
          if (response.ok) {
            const copy = response.clone();

            caches.open(CACHE).then(cache =>
              cache.put('/index.html', copy)
            );
          }

          return response;
        })
        .catch(() => caches.match('/index.html'))
    );

    return;
  }

  // Other files use normal browser network behavior
});

// ========================================
// IGTRADE PUSH NOTIFICATIONS
// ========================================

self.addEventListener("push", (event) => {
  let data = {
    title: "IGtrade",
    body: "You have a new AI trading alert.",
    url: "/"
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: "/igtrade-icon.svg",
    badge: "/igtrade-icon.svg",
    tag: data.tag || "igtrade-alert",
    data: {
      url: data.url || "/"
    }
  };

  event.waitUntil(
    self.registration.showNotification(
      data.title || "IGtrade",
      options
    )
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = new URL(
    event.notification.data?.url || "/",
    self.location.origin
  ).href;

  event.waitUntil(
    clients.matchAll({
      type: "window",
      includeUncontrolled: true
    }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin)) {
          return client.focus().then(() => client.navigate(targetUrl));
        }
      }

      return clients.openWindow(targetUrl);
    })
  );
});
