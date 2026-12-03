// Enregistrement du service worker.
// La nouvelle version n'est jamais appliquée d'autorité : on prévient la page,
// qui propose de recharger. Recharger au milieu d'une partie couperait le GPS.
export function registerServiceWorker(onUpdateReady) {
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) return; // http simple : pas de PWA, et c'est normal

  // React monte souvent après l'événement « load » : on n'attend que s'il reste à venir.
  const start = () => void register(onUpdateReady);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

async function register(onUpdateReady) {
  {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

      const notify = (worker) => {
        if (!worker) return;
        // Une version en attente n'a de sens que s'il y en avait déjà une installée.
        if (navigator.serviceWorker.controller) onUpdateReady(() => worker.postMessage('skip-waiting'));
      };

      if (reg.waiting) notify(reg.waiting);

      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'installed') notify(installing);
        });
      });

      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });

      // Vérifie les mises à jour au retour sur l'app, sans forcer quoi que ce soit.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    } catch {
      // Pas de service worker : l'app marche exactement pareil, sans hors-ligne.
    }
  }
}

// Vrai quand l'app tourne depuis l'écran d'accueil (utile pour les messages d'aide).
export function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function isWebPushSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String) {
  const normalized = String(base64String || '').trim();
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const base64 = (normalized + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

async function fetchVapidPublicKey() {
  const res = await fetch('/api/push/vapid-public-key', { credentials: 'include' });
  if (!res.ok) return '';
  const contentType = res.headers?.get?.('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json().catch(() => null);
    return data?.publicKey || data?.vapidPublicKey || data?.key || '';
  }
  const text = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(text);
    return parsed?.publicKey || parsed?.vapidPublicKey || parsed?.key || '';
  } catch {
    return text.trim();
  }
}

/**
 * Demande la permission si nécessaire, souscrit au PushManager avec la clé VAPID serveur,
 * et enregistre la souscription auprès de `POST /api/push/subscribe`.
 */
export async function subscribeWebPush({ gameId } = {}) {
  if (!isWebPushSupported()) {
    return { ok: false, reason: 'unsupported' };
  }
  if (!window.isSecureContext) {
    return { ok: false, reason: 'insecure' };
  }
  if (Notification.permission === 'denied') {
    return { ok: false, reason: 'denied' };
  }

  try {
    let permission = Notification.permission;
    if (permission !== 'granted') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      return { ok: false, reason: permission === 'denied' ? 'denied' : 'dismissed' };
    }

    let registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    const readyRegistration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(() => resolve(registration), 5000)),
    ]);
    const activeReg = readyRegistration || registration;
    if (!activeReg?.pushManager) {
      return { ok: false, reason: 'unsupported' };
    }

    const publicKey = await fetchVapidPublicKey();
    if (!publicKey) {
      return { ok: false, reason: 'unavailable' };
    }

    const applicationServerKey = urlBase64ToUint8Array(publicKey);
    let subscription = await activeReg.pushManager.getSubscription();
    if (!subscription) {
      try {
        subscription = await activeReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
      } catch (err) {
        if (err?.name === 'InvalidStateError') {
          const stale = await activeReg.pushManager.getSubscription();
          if (stale) await stale.unsubscribe().catch(() => {});
          subscription = await activeReg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          });
        } else {
          throw err;
        }
      }
    }

    const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
    const subRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        ...subJson,
        subscription: subJson,
        ...(gameId ? { gameId } : {}),
      }),
    });

    if (!subRes.ok) {
      return { ok: false, reason: 'subscribe-failed' };
    }

    return { ok: true, subscription };
  } catch (err) {
    if (err?.name === 'NotAllowedError') {
      return { ok: false, reason: 'denied' };
    }
    return { ok: false, reason: 'error', error: err };
  }
}
