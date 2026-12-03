import { useEffect, useState } from 'react';
import { ScanButton } from './QrScanner.jsx';
import { AvatarBadge } from './AvatarBadge.jsx';
import { ExpressPresetGrid, createExpressGame } from './ExpressGameCreator.jsx';
import MobileBottomNav from './MobileBottomNav.jsx';
import { getThemePreference, resolveTheme, setThemePreference } from '../theme.js';
import {
  Plus,
  LogIn,
  Shield,
  User,
  LogOut,
  ArrowRight,
  Play,
  Trash2,
  Sun,
  Moon,
  Camera,
  Zap,
} from 'lucide-react';

function formatDistance(meters) {
  const m = Math.round(Number(meters) || 0);
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${m} m`;
}

const GAME_PRESETS = [
  {
    id: 'sprint',
    label: 'Sprint 15 min',
    hint: '15 min • Ping 2 min',
    settings: {
      durationSeconds: 15 * 60,
      pingIntervalSeconds: 2 * 60,
      nearMissRadiusMeters: 50,
      huntedCount: 1,
    },
  },
  {
    id: 'urbain',
    label: 'Urbain 30 min',
    hint: '30 min • Ping 3 min',
    settings: {
      durationSeconds: 30 * 60,
      pingIntervalSeconds: 3 * 60,
      nearMissRadiusMeters: 50,
      huntedCount: 1,
    },
  },
  {
    id: 'endurance',
    label: 'Endurance 60 min',
    hint: '60 min • Ping 5 min',
    settings: {
      durationSeconds: 60 * 60,
      pingIntervalSeconds: 5 * 60,
      nearMissRadiusMeters: 75,
      huntedCount: 1,
    },
  },
];

export default function DashboardScreen({
  user,
  onUserUpdated,
  onLogout,
  onJoinGame,
  onOpenAccount,
  onOpenAdminClaims,
  initialJoinCode = '',
  initialTab = 'home',
}) {
  const [mobileTab, setMobileTab] = useState(initialJoinCode ? 'join' : initialTab);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [gameName, setGameName] = useState('');
  const [presetId, setPresetId] = useState('urbain');
  const [organizerPlays, setOrganizerPlays] = useState(true);
  const [expressPreset, setExpressPreset] = useState('parc');
  const [expressLoading, setExpressLoading] = useState(false);
  const [games, setGames] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');
  const [stats, setStats] = useState(null);
  const [theme, setTheme] = useState(() => resolveTheme(getThemePreference()));
  const [gamesFilter, setGamesFilter] = useState('all');

  const isOrganizer = !user.guest && user.platformRole === 'organizer';
  const [consoleTab, setConsoleTab] = useState(() => (isOrganizer && !initialJoinCode ? 'create' : 'join'));
  const effectiveConsoleTab = isOrganizer ? consoleTab : 'join';

  const activeGame = games.find((g) => g.status === 'running') || games.find((g) => g.status === 'lobby');
  const activeGamesCount = games.filter((g) => g.status === 'running' || g.status === 'lobby').length;
  const finishedGamesCount = games.filter((g) => g.status === 'finished').length;
  const filteredGamesCount =
    gamesFilter === 'all'
      ? games.length
      : gamesFilter === 'active'
        ? activeGamesCount
        : finishedGamesCount;

  function handleToggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    const resolved = setThemePreference(next);
    setTheme(resolved);
  }

  async function refreshData() {
    try {
      const gRes = await fetch('/api/games');
      if (gRes.ok) {
        const gData = await gRes.json();
        setGames(gData.games || []);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    refreshData();
  }, [user.id]);

  useEffect(() => {
    if (user.guest) {
      setStats(null);
      return undefined;
    }
    let cancelled = false;
    fetch('/api/me/history')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.stats) setStats(data.stats);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [user.id, user.guest]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  function askDelete(id) {
    setDeleteError('');
    setNotice('');
    setConfirmDeleteId(id);
  }

  function cancelDelete() {
    setDeleteError('');
    setConfirmDeleteId(null);
  }

  async function handleDeleteGame(g) {
    setDeleteError('');
    setDeletingId(g.id);
    try {
      const res = await fetch(`/api/games/${g.id}`, { method: 'DELETE' });
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        if (res.status === 404) {
          refreshData();
          throw new Error(data.error || 'Partie introuvable.');
        }
        throw new Error(data.error || 'Suppression impossible.');
      }
      setGames((prev) => prev.filter((x) => x.id !== g.id));
      setConfirmDeleteId(null);
      setNotice(`Partie « ${g.name} » supprimée.`);
    } catch (err) {
      setDeleteError(
        err instanceof TypeError
          ? 'Connexion au serveur impossible. Réessaie dans un instant.'
          : err.message
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCreateGame(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    const preset = GAME_PRESETS.find((p) => p.id === presetId) || GAME_PRESETS[1];
    try {
      const res = await fetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: gameName || undefined,
          ...preset.settings,
          organizerPlays,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur création partie');
      onJoinGame(data.game.id, data.game.gmUserId === user.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateExpress() {
    setError('');
    setExpressLoading(true);
    try {
      const displayPseudo = (user.pseudo || user.firstName || '').trim();
      const data = await createExpressGame({
        pseudo: displayPseudo,
        preset: expressPreset,
      });
      if (data.user) onUserUpdated?.(data.user);
      onJoinGame(data.game.id, Boolean(data.game.gmUserId && data.game.gmUserId === user.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setExpressLoading(false);
    }
  }

  async function joinByCode(rawCode) {
    setError('');
    const clean = String(rawCode || '').trim().toUpperCase();
    if (!clean) return;
    setJoining(true);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(clean)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Partie introuvable');
      onJoinGame(data.gameId, Boolean(data.isGm));
    } catch (err) {
      setError(err.message);
    } finally {
      setJoining(false);
    }
  }

  function handleJoinByCode(e) {
    e.preventDefault();
    joinByCode(joinCode);
  }

  return (
    <div className="min-h-screen max-w-2xl lg:max-w-[1440px] mx-auto px-4 lg:px-6 py-6 pb-24 md:pb-8 space-y-6 lg:space-y-4 animate-screen-in">
      <header className="panel flex items-center justify-between gap-3 px-4 lg:px-5 py-3">
        <div className="flex items-center gap-3">
          <AvatarBadge
            avatarId={user.avatarId}
            guest={Boolean(user.guest)}
            initials={(user.pseudo || user.firstName || '?').slice(0, 2)}
            size="md"
          />
          <div>
            <p className="brand-title text-sm font-semibold">
              {user.pseudo || `${user.firstName} ${user.lastName}`.trim()}
            </p>
            <p className="text-xs text-muted">
              {user.guest ? 'Invité' : isOrganizer ? 'Compte joueur / organisateur' : 'Participant'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button
            type="button"
            onClick={handleToggleTheme}
            title={theme === 'light' ? 'Passer en mode nuit (Sombre)' : 'Passer en mode soleil (Clair)'}
            aria-label={theme === 'light' ? 'Passer en mode sombre' : 'Passer en mode clair'}
            className="btn-cyber btn-ghost inline-flex items-center gap-1.5 text-xs min-h-[44px] px-2.5 sm:px-3 cursor-pointer"
          >
            {theme === 'light' ? <Moon className="w-3.5 h-3.5 shrink-0" /> : <Sun className="w-3.5 h-3.5 shrink-0" />}
            <span>{theme === 'light' ? 'Sombre' : 'Clair'}</span>
          </button>
          {user.isAdmin && onOpenAdminClaims && (
            <button
              type="button"
              onClick={onOpenAdminClaims}
              className="btn-cyber btn-admin inline-flex items-center gap-1.5 text-xs min-h-[44px] px-3 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              Dashboard Admin
            </button>
          )}
          {!user.guest && !user.isAdmin && onOpenAccount && (
            <button
              type="button"
              onClick={onOpenAccount}
              className="btn-cyber btn-ghost inline-flex items-center gap-1.5 text-xs min-h-[44px] px-3 cursor-pointer"
            >
              <User className="w-3.5 h-3.5" />
              Mon compte
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="btn-cyber btn-ghost inline-flex items-center gap-1.5 text-xs min-h-[44px] px-3 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion
          </button>
        </div>
      </header>

      {user.guest && (
        <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3.5 py-2.5">
          Mode invité{'\u00a0'}: ton historique de parties n’est pas conservé. Déconnecte-toi et crée un compte pour garder tes statistiques ou organiser des parties.
        </div>
      )}

      {error && (
        <div role="alert" className="text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-3.5 py-2.5">
          {error}
        </div>
      )}

      <main className="space-y-6 lg:space-y-0 lg:grid lg:grid-cols-[1fr_400px] lg:gap-4 lg:items-start">
        {/* Colonne gauche : QG Activité, Stats & Parties */}
        <div className="lg:col-start-1 space-y-6 lg:space-y-4 min-w-0">
          {activeGame && (
            <section className={`${mobileTab === 'home' ? 'block' : 'hidden'} md:block panel panel-cyan p-4 sm:p-5 space-y-3 animate-fade-in`}>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-tech text-[11px] uppercase tracking-wider text-cyan flex items-center gap-1.5">
                    <span className="hidden lg:inline-block w-2 h-2 rounded-full bg-cyan shadow-[0_0_10px_var(--cyan)] animate-pulse" />
                    Partie en cours — Reprendre
                  </p>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="font-tech text-xs font-bold tracking-widest text-cyan bg-cyan/10 border border-cyan/30 px-2 py-0.5 rounded-md">
                      {activeGame.id}
                    </span>
                    <h2 className="text-base font-semibold text-ink truncate">{activeGame.name}</h2>
                  </div>
                  <p className="text-xs text-muted mt-1">
                    {activeGame.status === 'running' ? 'En cours' : 'En attente'} • {activeGame.playerCount} joueur(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onJoinGame(activeGame.id, activeGame.gmUserId === user.id)}
                  className="btn-cyber btn-primary min-h-[44px] px-5 text-sm shrink-0"
                >
                  <Play className="w-4 h-4" />
                  Reprendre
                </button>
              </div>
            </section>
          )}

          {/* Partie Express : accessible à tous (y compris invités et non-organisateurs) */}
          <section
            aria-label="Partie Express"
            className={`${mobileTab === 'home' || (isOrganizer && mobileTab === 'create') ? 'block' : 'hidden'} md:block panel p-4 sm:p-5 space-y-3.5 border-cyan/35 animate-fade-in`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-base font-semibold text-ink flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan shrink-0" />
                  Partie Express
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Duel dès 2 joueurs • ralliement 0 s • stats immédiates sans Game Master
                </p>
              </div>
              <span className="badge badge-cyan">2 taps</span>
            </div>

            <ExpressPresetGrid
              value={expressPreset}
              onChange={setExpressPreset}
              disabled={expressLoading}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
              <p className="text-[11px] text-muted">
                Zone centrée automatiquement sur ta position GPS (si autorisée), modifiable dans le lobby.
              </p>
              <button
                type="button"
                disabled={expressLoading}
                onClick={handleCreateExpress}
                className="btn-cyber btn-primary min-h-[44px] px-5 text-sm shrink-0"
              >
                <Zap className="w-4 h-4 shrink-0" />
                {expressLoading ? 'Création du salon...' : 'Créer le salon maintenant'}
              </button>
            </div>
          </section>

          {/* Vue mobile/tablette (< lg) : Rejoindre une partie */}
          <section className={`${mobileTab === 'home' || mobileTab === 'join' ? 'block' : 'hidden'} md:block lg:hidden panel p-5 space-y-3 animate-fade-in`}>
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <LogIn className="w-4 h-4 text-cyan" />
              Rejoindre une partie
            </h2>
            <form onSubmit={handleJoinByCode} className="space-y-2">
              <label htmlFor="dashboard-join-code" className="hud-label block">
                Code de la partie
              </label>
              <div className="flex gap-2">
                <input
                  id="dashboard-join-code"
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Ex : A7K9M2"
                  maxLength={8}
                  autoComplete="off"
                  className="neon-input flex-1 min-h-[44px] px-3.5 py-2.5 text-sm font-tech uppercase tracking-wider"
                />
                <button
                  type="submit"
                  disabled={joining || !joinCode.trim()}
                  className="btn-cyber btn-primary min-h-[44px] px-4 text-sm cursor-pointer disabled:opacity-50"
                >
                  {joining ? 'Connexion...' : 'Rejoindre'}
                </button>
              </div>
            </form>
            <ScanButton
              className="w-full"
              onResult={(r) => {
                if (r.type === 'capture') {
                  setError('Ce QR sert à capturer un chassé, pas à rejoindre une partie.');
                } else if (r.code) {
                  setJoinCode(r.code);
                  joinByCode(r.code);
                }
              }}
            />
          </section>

          {/* Vue mobile/tablette (< lg) : Créer une nouvelle partie */}
          {isOrganizer && (
            <section className={`${mobileTab === 'create' ? 'block' : 'hidden'} md:block lg:hidden panel p-5 space-y-4 animate-fade-in`}>
              <h2 className="text-base font-semibold text-ink flex items-center gap-2">
                <Plus className="w-4 h-4 text-violet" />
                Créer une nouvelle partie
              </h2>
              <form onSubmit={handleCreateGame} className="space-y-4">
                <div>
                  <label htmlFor="dashboard-game-name" className="hud-label block mb-1">
                    Nom de la session
                  </label>
                  <input
                    id="dashboard-game-name"
                    type="text"
                    value={gameName}
                    onChange={(e) => setGameName(e.target.value)}
                    placeholder="Ex: Chasse en ville - Centre-ville"
                    className="neon-input w-full px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div>
                  <span id="dashboard-preset-label" className="hud-label block mb-1.5">
                    Format de partie (Preset)
                  </span>
                  <div
                    role="group"
                    aria-labelledby="dashboard-preset-label"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  >
                    {GAME_PRESETS.map((preset) => {
                      const selected = presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setPresetId(preset.id)}
                          className={`card-sub px-3.5 py-2.5 text-left transition cursor-pointer ${
                            selected
                              ? 'border-cyan bg-cyan/10 shadow-[0_0_12px_rgba(0,229,255,0.18)]'
                              : 'hover:border-violet/50'
                          }`}
                        >
                          <span className={`block text-xs font-semibold ${selected ? 'text-cyan' : 'text-ink'}`}>
                            {preset.label}
                          </span>
                          <span className="block font-tech text-[11px] text-muted mt-0.5">
                            {preset.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label htmlFor="dashboard-organizer-plays" className="flex items-center gap-2.5 text-xs text-ink cursor-pointer">
                  <input
                    id="dashboard-organizer-plays"
                    type="checkbox"
                    checked={organizerPlays}
                    onChange={(e) => setOrganizerPlays(e.target.checked)}
                    className="w-4 h-4 accent-violet"
                  />
                  Je joue aussi (sinon je reste Game Master sur la carte)
                </label>

                <p className="card-sub text-[11px] text-muted px-3 py-2">
                  Le périmètre sur carte, le nombre de chassés et les options avancées se règlent ensuite directement dans le lobby.
                </p>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-cyber btn-admin w-full min-h-[44px] text-sm cursor-pointer"
                >
                  {loading ? 'Création...' : 'Créer la partie'}
                </button>
              </form>
            </section>
          )}

          {/* Statistiques QG (accueil mobile + desktop) */}
          {!user.guest && stats && (
            <section className={`${mobileTab === 'home' ? 'block' : 'hidden'} md:block panel p-4 space-y-3 animate-fade-in`} aria-label="Statistiques du compte">
              <div className="flex items-center justify-between gap-2.5 flex-wrap">
                <span className="hud-label">Statistiques du compte — QG</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan/10 border border-cyan/30 text-[11px] text-ink">
                    Chasseur <strong className="font-tech text-cyan">{stats.asHunter ?? 0}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet/15 border border-violet/35 text-[11px] text-ink">
                    Chassé <strong className="font-tech text-violet">{stats.asHunted ?? 0}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-400/30 text-[11px] text-ink">
                    Extractions <strong className="font-tech text-emerald-400">{stats.extractions ?? 0}</strong>
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="hud-box flex flex-col gap-1 border-cyan/30">
                  <span className="hud-label">Parties jouées</span>
                  <span className="font-tech text-xl font-bold text-cyan leading-tight">
                    {stats.totalGames ?? 0}
                  </span>
                </div>
                <div className="hud-box flex flex-col gap-1 border-violet/30">
                  <span className="hud-label">Victoires</span>
                  <span className="font-tech text-xl font-bold text-violet leading-tight">
                    {stats.wins ?? 0}
                  </span>
                  <span className="text-[11px] text-muted">
                    {stats.totalGames ? Math.round(((stats.wins ?? 0) / stats.totalGames) * 100) : 0}% de réussite
                  </span>
                </div>
                <div className="hud-box flex flex-col gap-1">
                  <span className="hud-label">Captures</span>
                  <span className="font-tech text-xl font-bold text-ink leading-tight">
                    {stats.captures ?? 0}
                  </span>
                </div>
                <div className="hud-box flex flex-col gap-1">
                  <span className="hud-label">Distance</span>
                  <span className="font-tech text-xl font-bold text-ink leading-tight">
                    {formatDistance(stats.distanceMeters)}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Parties actives & récentes */}
          <section
            className={`${
              games.length > 0 || notice
                ? `${mobileTab === 'home' ? 'block' : 'hidden'} md:block`
                : 'hidden lg:block'
            } space-y-2.5 lg:panel lg:p-4 lg:space-y-3 animate-fade-in`}
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="hud-label px-1 lg:px-0">
                Parties actives & récentes
              </h3>
              <div
                className="hidden lg:inline-flex gap-1 p-1 rounded-[10px] bg-deep/70 border border-slate-400/20"
                role="tablist"
                aria-label="Filtrer les parties"
              >
                {[
                  { id: 'all', label: 'Toutes', count: games.length },
                  { id: 'active', label: 'En cours', count: activeGamesCount },
                  { id: 'finished', label: 'Terminées', count: finishedGamesCount },
                ].map((tab) => {
                  const active = gamesFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setGamesFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-[7px] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                        active
                          ? 'bg-cyan/15 text-cyan'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                      <span className="font-tech text-[10px] px-1.5 py-0.5 rounded-full bg-slate-400/15">
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            {notice && (
              <div
                role="status"
                className="text-xs text-cyan bg-cyan/10 border border-cyan/40 rounded-xl px-3.5 py-2.5"
              >
                {notice}
              </div>
            )}
            <div className="space-y-2 animate-fade-in lg:max-h-[480px] lg:overflow-y-auto lg:pr-1">
              {games.map((g) => {
                const running = g.status === 'running';
                const confirming = confirmDeleteId === g.id;
                const deleting = deletingId === g.id;
                const matchesDesktopFilter =
                  gamesFilter === 'all' ||
                  (gamesFilter === 'active' && (g.status === 'running' || g.status === 'lobby')) ||
                  (gamesFilter === 'finished' && g.status === 'finished');
                return (
                  <div
                    key={g.id}
                    className={`card-sub transition ${confirming ? 'border-danger/50' : 'hover:border-cyan/50'} ${
                      matchesDesktopFilter ? '' : 'lg:hidden'
                    }`}
                  >
                    <div className="flex items-center gap-1 pr-2">
                      <button
                        type="button"
                        onClick={() => onJoinGame(g.id, g.gmUserId === user.id)}
                        className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-4 pr-2 py-3 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-tech text-sm font-bold tracking-widest text-cyan bg-cyan/10 border border-cyan/30 px-2 py-0.5 rounded-md">
                              {g.id}
                            </span>
                            <span className="text-sm font-medium text-ink truncate">
                              {g.name}
                            </span>
                          </div>
                          <p className="text-xs text-muted mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span
                              className={`badge ${
                                g.status === 'running'
                                  ? 'badge-violet'
                                  : g.status === 'finished'
                                    ? 'badge-muted'
                                    : 'badge-cyan'
                              }`}
                            >
                              {g.status === 'running'
                                ? 'En cours'
                                : g.status === 'finished'
                                  ? 'Terminée'
                                  : 'En attente'}
                            </span>
                            <span className="font-tech text-ink">{g.playerCount} joueur(s)</span>
                            <span>
                              • {Math.round((g.durationSeconds || 1800) / 60)} min • Ping{' '}
                              {Math.round(g.pingIntervalSeconds / 60)} min
                            </span>
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-cyan shrink-0" />
                      </button>
                      {isOrganizer && (g.organizerId ? g.organizerId === user.id || g.gmUserId === user.id : !g.gmUserId || g.gmUserId === user.id) && (
                        <button
                          type="button"
                          onClick={() => askDelete(g.id)}
                          disabled={running || confirming}
                          title={running ? 'Termine la partie avant de la supprimer' : 'Supprimer la partie'}
                          aria-label={`Supprimer la partie ${g.name}`}
                          className="shrink-0 w-11 h-11 inline-flex items-center justify-center rounded-lg text-muted transition hover:text-danger hover:bg-danger/10 disabled:opacity-30 disabled:hover:text-muted disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {confirming && (
                      <div className="border-t border-danger/40 bg-danger/10 px-4 py-3 space-y-2.5 rounded-b-xl animate-slide-down">
                        <p className="text-xs text-danger">
                          <strong>{g.name}</strong> et son tracé GPS seront définitivement supprimés.
                          Cette action est irréversible.
                        </p>
                        {deleteError && (
                          <p role="alert" className="text-xs text-danger font-semibold">
                            {deleteError}
                          </p>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={cancelDelete}
                            disabled={deleting}
                            className="btn-cyber btn-ghost flex-1 min-h-[44px] text-xs cursor-pointer"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGame(g)}
                            disabled={deleting}
                            className="btn-cyber btn-danger flex-1 min-h-[44px] text-xs cursor-pointer"
                          >
                            {deleting ? 'Suppression...' : 'Supprimer définitivement'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredGamesCount === 0 && (
                <p className="hidden lg:block text-xs text-muted text-center py-6">
                  {games.length === 0
                    ? 'Aucune partie active ou récente pour le moment.'
                    : 'Aucune partie dans cette catégorie.'}
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Colonne droite (lg:) : Salon (400px) */}
        <aside
          className="hidden lg:flex lg:col-start-2 lg:flex-col panel overflow-hidden animate-fade-in"
          aria-label="Salon"
        >
          <div className="px-4 pt-3.5 pb-3 border-b border-slate-400/15 bg-deep/50 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xs uppercase tracking-wider text-violet">
                Salon
              </h2>
              <span className="font-tech text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan/15 border border-cyan/35 text-cyan uppercase">
                {user.guest ? 'Invité' : isOrganizer ? 'Organisateur' : 'Participant'}
              </span>
            </div>
            <div
              className={
                isOrganizer
                  ? 'relative grid grid-cols-2 p-1 rounded-xl bg-deep/90 border border-slate-400/20'
                  : 'grid grid-cols-1 gap-1.5 bg-deep p-1 rounded-xl border border-slate-400/20'
              }
              role="tablist"
            >
              {isOrganizer && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[9px] bg-cyan/20 border border-cyan/40 shadow-[0_0_12px_rgba(0,229,255,0.18)] transition-transform duration-300 ease-[cubic-bezier(0.34,1.42,0.64,1)] motion-reduce:transition-none"
                  style={{
                    transform: effectiveConsoleTab === 'join' ? 'translateX(100%)' : 'translateX(0)',
                  }}
                />
              )}
              {isOrganizer && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveConsoleTab === 'create'}
                  onClick={() => setConsoleTab('create')}
                  className={`relative z-10 min-h-[36px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 bg-transparent transition-colors cursor-pointer ${
                    effectiveConsoleTab === 'create'
                      ? 'text-cyan'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Créer une partie
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={effectiveConsoleTab === 'join'}
                onClick={() => setConsoleTab('join')}
                className={`min-h-[36px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  isOrganizer
                    ? `relative z-10 bg-transparent transition-colors ${
                        effectiveConsoleTab === 'join'
                          ? 'text-cyan'
                          : 'text-muted hover:text-ink'
                      }`
                    : `transition ${
                        effectiveConsoleTab === 'join'
                          ? 'bg-cyan/15 text-cyan'
                          : 'text-muted hover:text-ink'
                      }`
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Rejoindre
              </button>
            </div>
          </div>

          {effectiveConsoleTab === 'create' && isOrganizer ? (
            <form key={effectiveConsoleTab} onSubmit={handleCreateGame} className="flex flex-col flex-1 animate-tab-slide-left">
              <div className="p-4 space-y-3.5 flex-1">
                <div>
                  <label htmlFor="desktop-game-name" className="hud-label block mb-1.5">
                    Nom de la session
                  </label>
                  <input
                    id="desktop-game-name"
                    type="text"
                    value={gameName}
                    onChange={(e) => setGameName(e.target.value)}
                    placeholder="Ex: Chasse en ville - Centre-ville"
                    className="neon-input w-full px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <span id="desktop-preset-label" className="hud-label block mb-1.5">
                    Format de partie (Preset)
                  </span>
                  <div
                    role="group"
                    aria-labelledby="desktop-preset-label"
                    className="flex flex-col gap-2"
                  >
                    {GAME_PRESETS.map((preset) => {
                      const selected = presetId === preset.id;
                      const badgeInfo =
                        preset.id === 'sprint'
                          ? { label: 'Rapide', cls: 'badge-muted' }
                          : preset.id === 'urbain'
                            ? { label: 'Recommandé', cls: 'badge-cyan' }
                            : { label: 'Longue', cls: 'badge-violet' };
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setPresetId(preset.id)}
                          className={`card-sub px-3 py-2.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                            selected
                              ? 'border-cyan bg-cyan/10 shadow-[0_0_14px_rgba(0,229,255,0.16)]'
                              : 'hover:border-violet/50'
                          }`}
                        >
                          <div>
                            <span className={`block text-xs font-semibold ${selected ? 'text-cyan' : 'text-ink'}`}>
                              {preset.label}
                            </span>
                            <span className="block font-tech text-[11px] text-muted mt-0.5">
                              {preset.hint}
                            </span>
                          </div>
                          <span className={`badge ${badgeInfo.cls}`}>{badgeInfo.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label
                  htmlFor="desktop-organizer-plays"
                  className="flex items-center gap-2.5 text-xs text-ink cursor-pointer px-2.5 py-2 rounded-xl bg-deep/60 border border-slate-400/20"
                >
                  <input
                    id="desktop-organizer-plays"
                    type="checkbox"
                    checked={organizerPlays}
                    onChange={(e) => setOrganizerPlays(e.target.checked)}
                    className="w-4 h-4 accent-violet"
                  />
                  <span>Je joue aussi (sinon je reste Game Master sur la carte)</span>
                </label>

                <p className="card-sub text-[11px] text-muted px-3 py-2">
                  Le périmètre sur carte, le nombre de chassés et les options avancées se règlent ensuite directement dans le lobby.
                </p>
              </div>

              <div className="px-4 py-3 border-t border-slate-400/15 bg-cyan/5">
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-cyber btn-admin w-full min-h-[44px] text-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {loading ? 'Création...' : 'Créer la partie'}
                </button>
              </div>
            </form>
          ) : (
            <div key={effectiveConsoleTab} className="p-4 space-y-4 animate-tab-slide-right">
              <form onSubmit={handleJoinByCode} className="space-y-2">
                <label htmlFor="desktop-join-code" className="hud-label block">
                  Code de la partie
                </label>
                <div className="flex gap-2">
                  <input
                    id="desktop-join-code"
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Ex : A7K9M2"
                    maxLength={8}
                    autoComplete="off"
                    className="neon-input flex-1 min-h-[44px] px-3 py-2 text-sm font-tech uppercase tracking-wider"
                  />
                  <button
                    type="submit"
                    disabled={joining || !joinCode.trim()}
                    className="btn-cyber btn-primary min-h-[44px] px-4 text-sm cursor-pointer disabled:opacity-50"
                  >
                    {joining ? 'Connexion...' : 'Rejoindre'}
                  </button>
                </div>
              </form>

              <div className="p-3.5 rounded-[13px] border border-dashed border-cyan/35 bg-cyan/5 flex flex-col items-center text-center gap-2.5">
                <Camera className="w-6 h-6 text-cyan" />
                <div>
                  <strong className="block text-xs text-ink">Scanner un QR Code d’invitation</strong>
                  <span className="text-[11px] text-muted">
                    Rejoins instantanément le lobby affiché sur l’écran de l’organisateur.
                  </span>
                </div>
                <ScanButton
                  className="w-full"
                  onResult={(r) => {
                    if (r.type === 'capture') {
                      setError('Ce QR sert à capturer un chassé, pas à rejoindre une partie.');
                    } else if (r.code) {
                      setJoinCode(r.code);
                      joinByCode(r.code);
                    }
                  }}
                />
              </div>
            </div>
          )}
        </aside>
      </main>

      <MobileBottomNav
        activeTab={mobileTab}
        isOrganizer={isOrganizer}
        isGuest={Boolean(user.guest)}
        onSelect={(tab) => {
          if (tab === 'account') onOpenAccount?.();
          else setMobileTab(tab);
        }}
      />
    </div>
  );
}
