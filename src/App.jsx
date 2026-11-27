import { useEffect, useState } from 'react';
import AccountScreen from './components/AccountScreen.jsx';
import { AlertProvider } from './components/AlertProvider.jsx';
import AuthForms from './components/AuthForms.jsx';
import DashboardScreen from './components/DashboardScreen.jsx';
import GameRoom from './components/GameRoom.jsx';
import GmWorkspace from './components/gm/GmWorkspace.jsx';
import LandingScreen from './components/LandingScreen.jsx';
import { registerServiceWorker } from './pwa.js';

export default function App() {
  return (
    <AlertProvider>
      <AppContent />
    </AlertProvider>
  );
}

function AppContent() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [activeGameId, setActiveGameId] = useState(null);
  const [activeGameIsGm, setActiveGameIsGm] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [captureNotice, setCaptureNotice] = useState(null);
  const [applyUpdate, setApplyUpdate] = useState(null);
  const [initialCapture] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const code = q.get('capture');
    return code ? { code: code.toUpperCase(), gameId: (q.get('game') || '').toUpperCase() } : null;
  });
  const [initialJoinCode] = useState(() => {
    const join = new URLSearchParams(window.location.search).get('join');
    return join ? join.toUpperCase() : '';
  });
  const [initialResetToken] = useState(() => {
    const reset = new URLSearchParams(window.location.search).get('reset');
    return reset || '';
  });
  const [authMode, setAuthMode] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('reset')) return 'reset';
    if (q.get('join')) return 'guest';
    return null;
  });

  // Service worker : installé une fois, il ne reprend la main que sur demande.
  useEffect(() => {
    registerServiceWorker((apply) => setApplyUpdate(() => apply));
  }, []);

  // La session vit dans un cookie httpOnly : on demande au serveur qui on est.
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then(async (d) => {
        const current = d.user || null;
        // Déjà connecté et arrivé par un QR code : on rejoint directement la partie.
        if (current && initialJoinCode) {
          try {
            const res = await fetch(`/api/games/${encodeURIComponent(initialJoinCode)}/join`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: '{}',
            });
            const data = await res.json();
            if (res.ok) setActiveGameId(data.gameId);
          } catch {
            // ignore : le tableau de bord garde le code pré-rempli
          }
          window.history.replaceState(null, '', '/');
        }
        // Arrivé en scannant le QR de capture d'un chassé.
        if (initialCapture) {
          if (!current) {
            setCaptureNotice({ ok: false, text: 'Ouvre ce QR avec le téléphone qui a rejoint la partie (appareil photo du téléphone connecté), ou saisis le code dans la partie.' });
          } else {
            try {
              const res = await fetch('/api/capture', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(initialCapture),
              });
              const data = await res.json().catch(() => ({}));
              setCaptureNotice({ ok: res.ok, text: res.ok ? (data.capturedName ? `${data.capturedName} est capturé !` : 'Capture validée !') : data.error || 'Capture refusée.' });
              if (data.gameId || initialCapture.gameId) setActiveGameId(data.gameId || initialCapture.gameId);
            } catch {
              setCaptureNotice({ ok: false, text: 'Capture impossible : réseau indisponible.' });
            }
          }
          window.history.replaceState(null, '', '/');
        }
        setUser(current);
      })
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, [initialJoinCode, initialCapture]);

  function handleAuthenticated(u, gameId) {
    setUser(u);
    setAuthMode(null);
    if (gameId) setActiveGameId(gameId);
    if (initialJoinCode || initialResetToken) window.history.replaceState(null, '', '/');
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setActiveGameId(null);
    setShowAccount(false);
    setAuthMode(null);
  }

  if (checking) {
    return <div className="min-h-screen flex items-center justify-center font-tech text-sm text-muted tracking-widest">Chargement…</div>;
  }

  const updateBanner = applyUpdate && (
    <div className="fixed bottom-3 inset-x-3 z-[2200] mx-auto max-w-md panel px-4 py-3 text-sm text-ink flex items-center gap-3">
      <span className="flex-1">Une nouvelle version est prête.</span>
      <button
        type="button"
        onClick={() => setApplyUpdate(null)}
        className="text-muted hover:text-ink cursor-pointer"
      >
        Plus tard
      </button>
      <button
        type="button"
        onClick={() => applyUpdate()}
        className="btn-cyber btn-primary px-3 py-1.5 text-xs cursor-pointer"
      >
        Recharger
      </button>
    </div>
  );

  const banner = captureNotice && (
    <div
      onClick={() => setCaptureNotice(null)}
      className={`animate-fade-in fixed top-3 inset-x-3 z-[2200] mx-auto max-w-md rounded-xl px-4 py-3 text-sm font-medium text-ink shadow-lg cursor-pointer backdrop-blur-md border ${
        captureNotice.ok ? 'bg-cyan/15 border-cyan/60' : 'bg-danger/15 border-danger/60'
      }`}
    >
      <span className={`font-display text-xs tracking-widest mr-2 ${captureNotice.ok ? 'text-cyan' : 'text-danger'}`}>
        {captureNotice.ok ? 'CAPTURÉ' : 'ÉCHEC'}
      </span>
      {captureNotice.text}
    </div>
  );

  if (!user) {
    if (!authMode) {
      return (
        <>
          {banner}
          {updateBanner}
          <LandingScreen onSelectMode={(mode) => setAuthMode(mode)} />
        </>
      );
    }
    return (
      <>
        {banner}
        {updateBanner}
        <AuthForms
          initialMode={authMode}
          initialJoinCode={initialJoinCode}
          initialResetToken={initialResetToken}
          onAuthenticated={handleAuthenticated}
          onBack={initialResetToken ? undefined : () => setAuthMode(null)}
        />
      </>
    );
  }

  if (activeGameId) {
    if (activeGameIsGm) {
      return (
        <>
          {banner}
          {updateBanner}
          <GmWorkspace
            gameId={activeGameId}
            user={user}
            onLeave={() => {
              setActiveGameId(null);
              setActiveGameIsGm(false);
            }}
          />
        </>
      );
    }
    return (
      <>
        {banner}
        {updateBanner}
        <GameRoom
          gameId={activeGameId}
          user={user}
          onBecomeGm={() => setActiveGameIsGm(true)}
          onLeave={() => {
            setActiveGameId(null);
            setActiveGameIsGm(false);
          }}
        />
      </>
    );
  }

  if (showAccount && !user.guest) {
    return (
      <>
        {banner}
        {updateBanner}
        <AccountScreen user={user} onBack={() => setShowAccount(false)} />
      </>
    );
  }

  return (
    <>
      {banner}
      {updateBanner}
      <DashboardScreen
        user={user}
        onLogout={handleLogout}
        onJoinGame={(code, isGm = false) => {
          setActiveGameIsGm(Boolean(isGm));
          setActiveGameId(code);
        }}
        onOpenAccount={() => setShowAccount(true)}
        initialJoinCode={initialJoinCode}
      />
    </>
  );
}
