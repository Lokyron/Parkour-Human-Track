import { useEffect, useState } from 'react';
import AuthScreen from './components/AuthScreen.jsx';
import DashboardScreen from './components/DashboardScreen.jsx';
import GameRoom from './components/GameRoom.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [activeGameId, setActiveGameId] = useState(null);
  const [captureNotice, setCaptureNotice] = useState(null);
  const [initialCapture] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const code = q.get('capture');
    return code ? { code: code.toUpperCase(), gameId: (q.get('game') || '').toUpperCase() } : null;
  });
  const [initialJoinCode] = useState(() => {
    const join = new URLSearchParams(window.location.search).get('join');
    return join ? join.toUpperCase() : '';
  });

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
    if (gameId) setActiveGameId(gameId);
    if (initialJoinCode) window.history.replaceState(null, '', '/');
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setActiveGameId(null);
  }

  if (checking) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">Chargement…</div>;
  }

  const banner = captureNotice && (
    <div
      onClick={() => setCaptureNotice(null)}
      className={`fixed top-3 inset-x-3 z-[2200] mx-auto max-w-md rounded-xl px-4 py-3 text-sm font-medium shadow-lg cursor-pointer ${
        captureNotice.ok ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500 text-white'
      }`}
    >
      {captureNotice.text}
    </div>
  );

  if (!user) {
    return <>{banner}<AuthScreen onAuthenticated={handleAuthenticated} initialJoinCode={initialJoinCode} /></>;
  }

  if (activeGameId) {
    return (
      <>
        {banner}
        <GameRoom gameId={activeGameId} user={user} onLeave={() => setActiveGameId(null)} />
      </>
    );
  }

  return (
    <>
    {banner}
    <DashboardScreen
      user={user}
      onLogout={handleLogout}
      onJoinGame={(code) => setActiveGameId(code)}
      initialJoinCode={initialJoinCode}
    />
    </>
  );
}
