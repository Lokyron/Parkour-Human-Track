// Service worker de Parkour Human Track.
// Règle n°1 : ne jamais s'interposer sur /api ni /socket.io — l'état d'une partie
// est temps réel, une réponse servie depuis un cache serait fausse.

const VERSION = '__BUILD_ID__';
const SHELL_CACHE = `pht-shell-${VERSION}`;
const TILE_CACHE = 'pht-tiles-v1';
const TILE_LIMIT = 400;

// Liste injectée au build par tools/build-sw.mjs.
const SHELL_ASSETS = __SHELL_ASSETS__;

const TILE_HOSTS = ['tile.openstreetmap.org', 'server.arcgisonline.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)),
  );
  // Pas de skipWaiting automatique : on ne recharge pas l'app au milieu d'une partie.
  // La page propose « Nouvelle version » et envoie le message ci-dessous.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('pht-shell-') && k !== SHELL_CACHE)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

async function trimCache(name, limit) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  if (keys.length <= limit) return;
  await Promise.all(keys.slice(0, keys.length - limit).map((k) => cache.delete(k)));
}

// Tuiles de carte : on sert le cache tout de suite et on rafraîchit derrière.
async function tileStrategy(request) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res.ok || res.type === 'opaque') {
        cache.put(request, res.clone()).then(() => trimCache(TILE_CACHE, TILE_LIMIT));
      }
      return res;
    })
    .catch(() => null);
  return hit || (await network) || Response.error();
}

// Navigation : réseau d'abord (pour prendre la dernière version), coquille en secours.
async function navigationStrategy(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    return (await cache.match('/index.html')) || Response.error();
  }
}

// Fichiers versionnés par Vite : le cache fait foi.
async function assetStrategy(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Temps réel et API : on laisse passer sans rien toucher.
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;
  }

  if (TILE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
    event.respondWith(tileStrategy(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigationStrategy(request));
    return;
  }

  if (url.pathname.startsWith('/assets/') || SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(assetStrategy(request));
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      try {
        const text = event.data.text();
        if (text) payload = { body: text };
      } catch {
        payload = {};
      }
    }
  }

  const title = payload.title || 'Parkour Human Track';
  const body = payload.body || '';
  const tag = payload.tag || 'pht-alert';
  const icon = payload.icon || '/icon-192.png';
  const explicitUrl =
    payload.url ||
    payload.data?.url ||
    (payload.gameId ? `/partie/${encodeURIComponent(payload.gameId)}` : null);
  const targetUrl = explicitUrl || '/';

  const options = {
    body,
    tag,
    icon,
    badge: payload.badge || '/icon-192.png',
    renotify: Boolean(payload.renotify ?? true),
    requireInteraction: Boolean(payload.critical || payload.requireInteraction),
    vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [200, 100, 200],
    data: {
      ...(payload.data && typeof payload.data === 'object' ? payload.data : {}),
      url: targetUrl,
      hasExplicitUrl: Boolean(explicitUrl),
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification?.data || {};
  const rawUrl = data.url || '/';
  let targetUrl = `${self.location.origin}/`;
  try {
    targetUrl = new URL(rawUrl, self.location.origin).href;
  } catch {
    targetUrl = `${self.location.origin}/`;
  }

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      let matching = windowClients.find((client) => client.url === targetUrl && 'focus' in client);
      if (!matching) {
        matching = windowClients.find((client) => {
          try {
            return new URL(client.url).origin === self.location.origin && 'focus' in client;
          } catch {
            return false;
          }
        });
      }
      if (matching) {
        await matching.focus();
        if (data.hasExplicitUrl && matching.url !== targetUrl && 'navigate' in matching) {
          await matching.navigate(targetUrl).catch(() => {});
        }
        return;
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
