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
