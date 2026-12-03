import { useCallback, useEffect, useState } from 'react';
import AccountScreen from './components/AccountScreen.jsx';
import AdminClaimsScreen from './components/AdminClaimsScreen.jsx';
import { AlertProvider } from './components/AlertProvider.jsx';
import AuthForms from './components/AuthForms.jsx';
import DashboardScreen from './components/DashboardScreen.jsx';
import GameRoom from './components/GameRoom.jsx';
import GmWorkspace from './components/gm/GmWorkspace.jsx';
import LandingScreen from './components/LandingScreen.jsx';
import LegalScreen from './components/LegalScreen.jsx';
import { useWakeLock } from './hooks/useWakeLock.js';
import { registerServiceWorker } from './pwa.js';

const AUTH_PATH_TO_MODE = {
  '/connexion': 'login',
  '/inscription': 'register',
  '/mot-de-passe-oublie': 'forgot',
  '/reinitialisation': 'reset',
  '/rejoindre': 'guest',
};

const MODE_TO_AUTH_PATH = {
  login: '/connexion',
  register: '/inscription',
  forgot: '/mot-de-passe-oublie',
  reset: '/reinitialisation',
  guest: '/rejoindre',
};

function parseRoute() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const q = new URLSearchParams(window.location.search);
  const join = q.get('join') ? q.get('join').toUpperCase() : '';
  const reset = q.get('reset') || '';
  const captureCode = q.get('capture');
  const capture = captureCode
    ? { code: captureCode.toUpperCase(), gameId: (q.get('game') || '').toUpperCase() }
    : null;
  const gameMatch = path.match(/^\/partie\/([a-zA-Z0-9]+)$/);

  return {
    path,
    join,
    reset,
    capture,
    routeGameId: gameMatch ? gameMatch[1].toUpperCase() : null,
    authMode: reset ? 'reset' : join ? 'guest' : AUTH_PATH_TO_MODE[path] || null,
  };
}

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
  const [initialRoute] = useState(() => parseRoute());
  const [activeGameId, setActiveGameId] = useState(() => initialRoute.routeGameId);
  const [activeGameIsGm, setActiveGameIsGm] = useState(false);
  const [dashboardTab, setDashboardTab] = useState('home');
  const [view, setView] = useState(() => {
    if (initialRoute.path === '/compte') return 'account';
    if (initialRoute.path === '/admin') return 'admin';
    return 'dashboard';
  });
  const [authMode, setAuthMode] = useState(() => initialRoute.authMode);
  const [legalTab, setLegalTab] = useState(() => {
    if (initialRoute.path === '/mentions-legales') return 'legal';
    if (initialRoute.path === '/confidentialite') return 'privacy';
    return null;
  });
  const [captureNotice, setCaptureNotice] = useState(null);
  const [joinNotice, setJoinNotice] = useState('');
  const [applyUpdate, setApplyUpdate] = useState(null);

  // Maintient l'écran allumé tant que le joueur ou le GM est dans une partie
  useWakeLock(Boolean(activeGameId));

  const navigate = useCallback((nextPath, { replace = false } = {}) => {
    if (window.location.pathname !== nextPath) {
      if (replace) window.history.replaceState(null, '', nextPath);
      else window.history.pushState(null, '', nextPath);
    }
  }, []);

  useEffect(() => {
    function onPopState() {
      const r = parseRoute();
      setAuthMode(r.authMode);
      setActiveGameId(r.routeGameId);
      if (!r.routeGameId) setActiveGameIsGm(false);
      if (r.path === '/mentions-legales') setLegalTab('legal');
      else if (r.path === '/confidentialite') setLegalTab('privacy');
      else setLegalTab(null);
      if (r.path === '/compte') setView('account');
      else if (r.path === '/admin') setView('admin');
      else setView('dashboard');
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Service worker : installé une fois, il ne reprend la main que sur demande.
  useEffect(() => {
    registerServiceWorker((apply) => setApplyUpdate(() => apply));
  }, []);

  // La session vit dans un cookie httpOnly : on demande au serveur qui on est.
  useEffect(() => {
    const { join, capture, routeGameId } = initialRoute;
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then(async (d) => {
        const current = d.user || null;
        if (current && join) {
          try {
            const res = await fetch(`/api/games/${encodeURIComponent(join)}/join`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: '{}',
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
              setActiveGameId(data.gameId);
              navigate(`/partie/${data.gameId}`, { replace: true });
            } else {
              setJoinNotice(data.error || `Impossible de rejoindre la partie ${join}.`);
            }
          } catch {
            setJoinNotice(`Impossible de rejoindre la partie ${join} : réseau indisponible.`);
          }
        }
        if (current && routeGameId) {
          try {
            const res = await fetch(`/api/games/${encodeURIComponent(routeGameId)}`);
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.game?.gmUserId === current.id) {
              setActiveGameIsGm(true);
            }
          } catch {
            // ignore
          }
        }
        if (capture) {
          if (!current) {
            setCaptureNotice({
              ok: false,
              text: 'Ouvre ce QR avec le téléphone qui a rejoint la partie (appareil photo du téléphone connecté), ou saisis le code dans la partie.',
            });
          } else {
            try {
              const res = await fetch('/api/capture', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(capture),
              });
              const data = await res.json().catch(() => ({}));
              setCaptureNotice({
                ok: res.ok,
                text: res.ok
                  ? data.capturedName
                    ? `${data.capturedName} est capturé !`
                    : 'Capture validée !'
                  : data.error || 'Capture refusée.',
              });
              const targetGame = data.gameId || capture.gameId;
              if (targetGame) {
                setActiveGameId(targetGame);
                navigate(`/partie/${targetGame}`, { replace: true });
              }
            } catch {
              setCaptureNotice({ ok: false, text: 'Capture impossible : réseau indisponible.' });
            }
          }
        }
        setUser(current);
      })
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, [initialRoute, navigate]);

  function openLegal(tab) {
    setLegalTab(tab);
    navigate(tab === 'privacy' ? '/confidentialite' : '/mentions-legales');
  }

  function closeLegal() {
    setLegalTab(null);
    if (user && view === 'account') navigate('/compte');
    else if (authMode) navigate(MODE_TO_AUTH_PATH[authMode] || '/connexion');
    else navigate('/');
  }

  function openAuthMode(mode) {
    setAuthMode(mode);
    navigate(MODE_TO_AUTH_PATH[mode] || '/connexion');
  }

  function enterGame(code, isGm = false) {
    setActiveGameIsGm(Boolean(isGm));
    setActiveGameId(code);
    navigate(`/partie/${code}`);
  }

  function leaveGame() {
    setActiveGameId(null);
    setActiveGameIsGm(false);
    setView('dashboard');
    navigate('/');
  }

  function handleAuthenticated(u, gameId) {
    setUser(u);
    setAuthMode(null);
    if (gameId) {
      enterGame(gameId, false);
    } else {
      setActiveGameId(null);
      setActiveGameIsGm(false);
      setView('dashboard');
      navigate('/', { replace: true });
    }
  }

  function handleExpressCreated(gameId, createdUser) {
    if (createdUser) setUser(createdUser);
    setAuthMode(null);
    enterGame(gameId, false);
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setActiveGameId(null);
    setActiveGameIsGm(false);
    setView('dashboard');
    setAuthMode(null);
    navigate('/', { replace: true });
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center font-tech text-sm text-muted tracking-widest">
        Chargement...
      </div>
    );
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

  const banner = (captureNotice || joinNotice) && (
    <div className="fixed top-3 inset-x-3 z-[2200] mx-auto max-w-md space-y-2">
      {captureNotice && (
        <div
          onClick={() => setCaptureNotice(null)}
          className={`animate-fade-in rounded-xl px-4 py-3 text-sm font-medium text-ink shadow-lg cursor-pointer backdrop-blur-md border ${
            captureNotice.ok ? 'bg-cyan/15 border-cyan/60' : 'bg-danger/15 border-danger/60'
          }`}
        >
          <span className={`font-display text-xs tracking-widest mr-2 ${captureNotice.ok ? 'text-cyan' : 'text-danger'}`}>
            {captureNotice.ok ? 'CAPTURÉ' : 'ÉCHEC'}
          </span>
          {captureNotice.text}
        </div>
      )}
      {joinNotice && (
        <div
          role="alert"
          onClick={() => setJoinNotice('')}
          className="animate-fade-in rounded-xl px-4 py-3 text-sm font-medium text-ink shadow-lg cursor-pointer backdrop-blur-md border bg-danger/15 border-danger/60 flex items-center justify-between gap-3"
        >
          <div>
            <span className="font-display text-xs tracking-widest mr-2 text-danger">
              ÉCHEC
            </span>
            {joinNotice}
          </div>
          <span className="text-xs text-muted shrink-0">Fermer</span>
        </div>
      )}
    </div>
  );

  if (legalTab) {
    return (
      <>
        {banner}
        {updateBanner}
        <LegalScreen tab={legalTab} onSwitchTab={openLegal} onBack={closeLegal} />
      </>
    );
  }

  if (!user || (user.guest && authMode)) {
    if (!authMode) {
      return (
        <>
          {banner}
          {updateBanner}
          <LandingScreen
            onSelectMode={openAuthMode}
            onOpenLegal={openLegal}
            onExpressCreated={handleExpressCreated}
          />
        </>
      );
    }
    return (
      <>
        {banner}
        {updateBanner}
        <AuthForms
          initialMode={authMode}
          initialJoinCode={user ? '' : initialRoute.join}
          initialResetToken={initialRoute.reset}
          onAuthenticated={handleAuthenticated}
          onModeChange={(next) => {
            setAuthMode(next);
            navigate(MODE_TO_AUTH_PATH[next] || '/connexion', { replace: true });
          }}
          onOpenLegal={openLegal}
          onBack={
            initialRoute.reset && !user
              ? undefined
              : () => {
                  setAuthMode(null);
                  navigate(user?.guest && activeGameId ? `/partie/${activeGameId}` : '/');
                }
          }
        />
      </>
    );
  }

  if (user.isAdmin) {
    return (
      <>
        {banner}
        {updateBanner}
        <AdminClaimsScreen
          user={user}
          onUserUpdated={(next) => setUser(next)}
          onLogout={handleLogout}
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
          <GmWorkspace key={activeGameId} gameId={activeGameId} user={user} onLeave={leaveGame} />
        </>
      );
    }
    return (
      <>
        {banner}
        {updateBanner}
        <GameRoom
          key={activeGameId}
          gameId={activeGameId}
          user={user}
          onBecomeGm={() => setActiveGameIsGm(true)}
          onJoinGame={enterGame}
          onCreateAccount={() => openAuthMode('register')}
          onLeave={leaveGame}
        />
      </>
    );
  }

  if (view === 'account' && !user.guest) {
    return (
      <>
        {banner}
        {updateBanner}
        <AccountScreen
          user={user}
          onUserUpdated={(next) => setUser(next)}
          onOpenLegal={openLegal}
          onAccountDeleted={() => {
            setUser(null);
            setActiveGameId(null);
            setView('dashboard');
            setAuthMode(null);
            navigate('/', { replace: true });
          }}
          onBack={(nextTab) => {
            if (typeof nextTab === 'string') setDashboardTab(nextTab);
            setView('dashboard');
            navigate('/');
          }}
        />
      </>
    );
  }

  return (
    <>
      {banner}
      {updateBanner}
      <DashboardScreen
        user={user}
        onUserUpdated={(next) => next && setUser(next)}
        onLogout={handleLogout}
        onJoinGame={enterGame}
        onOpenAccount={() => {
          setView('account');
          navigate('/compte');
        }}
        onOpenAdminClaims={() => {
          setView('admin');
          navigate('/admin');
        }}
        initialJoinCode={initialRoute.join}
        initialTab={dashboardTab}
      />
    </>
  );
}
