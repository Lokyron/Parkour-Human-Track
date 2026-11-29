// Pilote l'animation de l'écran de chargement #pht-splash (externalisé hors de index.html
// pour respecter la CSP `script-src 'self'` en production).
export function runSplashSequence() {
  const splash = document.getElementById('pht-splash');
  if (!splash) return;

  let alreadyBooted = false;
  try {
    alreadyBooted = sessionStorage.getItem('pht:booted') === '1';
    sessionStorage.setItem('pht:booted', '1');
  } catch {
    // sessionStorage indisponible (navigation privée stricte)
  }

  const totalMs = alreadyBooted ? 550 : 1400 + Math.random() * 4800;
  const onlineOk = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const gpsOk = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  const swOk = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const audioOk =
    typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);

  const checks = [
    { id: 'pht-chk-0', active: 'TEST…', done: onlineOk ? 'EN LIGNE' : 'HORS LIGNE', msg: 'Liaison serveur vérifiée…' },
    { id: 'pht-chk-1', active: 'CALIBRAGE…', done: gpsOk ? 'PRÊT' : 'INDISP.', msg: 'Module GPS prêt…' },
    { id: 'pht-chk-2', active: 'SYNCHRO…', done: swOk ? 'SYNCHRO' : 'ACTIF', msg: 'Cache PWA prêt…' },
    { id: 'pht-chk-3', active: 'ARMEMENT…', done: audioOk ? 'ACTIF' : 'OK', msg: 'Système armé…' },
  ];

  const fill = document.getElementById('pht-sp-fill');
  const pct = document.getElementById('pht-sp-pct');
  const stepEl = document.getElementById('pht-sp-step');
  const headline = document.getElementById('pht-sp-headline');
  const skipBtn = document.getElementById('pht-sp-skip');
  let closed = false;

  function closeSplash() {
    if (closed) return;
    closed = true;
    splash.classList.add('pht-fade');
    setTimeout(() => {
      if (splash.parentNode) splash.parentNode.removeChild(splash);
    }, 380);
  }

  if (skipBtn) {
    setTimeout(() => {
      if (!closed) skipBtn.classList.add('visible');
    }, 1000);
    skipBtn.addEventListener('click', closeSplash);
  }

  const start = performance.now();
  function tick(now) {
    if (closed) return;
    const p = Math.min(1, (now - start) / totalMs);
    if (fill) fill.style.width = `${Math.round(p * 100)}%`;
    if (pct) pct.textContent = `${Math.round(p * 100)}%`;

    const idx = Math.min(checks.length - 1, Math.floor(p * checks.length));
    for (let i = 0; i < checks.length; i += 1) {
      const c = checks[i];
      const row = document.getElementById(c.id);
      if (!row) continue;
      const st = row.querySelector('.pht-sp-state');
      if (i < idx || p >= 1) {
        row.classList.remove('active');
        row.classList.add('done');
        if (st) st.textContent = c.done;
      } else if (i === idx) {
        row.classList.add('active');
        row.classList.remove('done');
        if (st) st.textContent = c.active;
        if (stepEl) stepEl.textContent = c.msg;
      }
    }

    if (p < 1) {
      requestAnimationFrame(tick);
    } else {
      if (headline) headline.textContent = 'SYSTÈME OPÉRATIONNEL';
      if (stepEl) stepEl.textContent = 'Ouverture…';
      setTimeout(closeSplash, 180);
    }
  }

  requestAnimationFrame(tick);
}
