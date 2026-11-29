const CACHE_NAME = 'crave-recipes-pwa-v2';
const PRECACHE_URLS = [
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.webmanifest',
  '/recipes-data/notifications-feed.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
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
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

async function pickAndShowRandomRecipeNotification() {
  try {
    const res = await fetch('/recipes-data/notifications-feed.json');
    if (!res.ok) return;
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) return;

    const recipe = list[Math.floor(Math.random() * list.length)];
    const tagPrefix = recipe.zeroRefinedSugar ? '🌿 Zero-Sugar Craving' : '🍫 Daily Crave Pick';
    const imgPath = recipe.heroImage ? `/${recipe.heroImage.replace(/^\.?\//, '')}` : '/icon-512.png';

    await self.registration.showNotification(`${tagPrefix}: ${recipe.title}`, {
      body: `${recipe.hookLine} (Ready in ${recipe.totalMin} mins)`,
      icon: '/icon-192.png',
      badge: '/favicon-32x32.png',
      image: imgPath,
      tag: 'crave-daily-recipe',
      renotify: true,
      data: {
        url: `/recipes/${recipe.slug}/`
      }
    });
  } catch {
    // Offline or notification permission revoked
  }
}

// Background daily trigger (supported on Android Chrome for installed PWAs)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'daily-recipe-craving') {
    event.waitUntil(pickAndShowRandomRecipeNotification());
  }
});

// Triggered from client scheduler during eating-time windows or test button
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_DAILY_RECIPE') {
    event.waitUntil(pickAndShowRandomRecipeNotification());
  }
});

// Future-ready Web Push listener (for VAPID/OneSignal/FCM if added later)
self.addEventListener('push', (event) => {
  if (!event.data) {
    event.waitUntil(pickAndShowRandomRecipeNotification());
    return;
  }
  try {
    const payload = event.data.json();
    event.waitUntil(
      self.registration.showNotification(payload.title || 'Crave Recipes', {
        body: payload.body || 'Tap to view today’s dessert recipe!',
        icon: '/icon-192.png',
        badge: '/favicon-32x32.png',
        image: payload.image,
        data: { url: payload.url || '/' }
      })
    );
  } catch {
    event.waitUntil(pickAndShowRandomRecipeNotification());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
