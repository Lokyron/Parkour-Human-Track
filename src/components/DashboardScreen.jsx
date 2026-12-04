import { useEffect, useState } from 'react';
import { ScanButton } from './QrScanner.jsx';
import { AvatarBadge } from './AvatarBadge.jsx';
import { ExpressPresetPills, createExpressGame } from './ExpressGameCreator.jsx';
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
  Award,
  Gamepad2,
  Trophy,
  Crosshair,
  Route,
  Eye,
  Flag,
} from 'lucide-react';

function formatDistance(meters) {
  const m = Math.round(Number(meters) || 0);
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${m} m`;
}

/**
 * Calcule le rang et le style du badge joueur selon son historique.
 */
function getPlayerRank(stats) {
  const totalGames = Number(stats?.totalGames) || 0;
  const wins = Number(stats?.wins) || 0;
  if (totalGames >= 25 || wins >= 10) {
    return {
      label: 'Élite',
      tier: 'Niv. 4',
      badgeClass: 'bg-amber-500/15 border-amber-400/45 text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.16)]',
      iconClass: 'text-amber-400',
    };
  }
  if (totalGames >= 10) {
    return {
      label: 'Traqueur',
      tier: 'Niv. 3',
      badgeClass: 'bg-violet/15 border-violet/45 text-violet shadow-[0_0_14px_rgba(192,132,252,0.16)]',
      iconClass: 'text-violet',
    };
  }
  if (totalGames >= 3) {
    return {
      label: 'Pisteur',
      tier: 'Niv. 2',
      badgeClass: 'bg-cyan/15 border-cyan/40 text-cyan shadow-[0_0_14px_rgba(0,229,255,0.14)]',
      iconClass: 'text-cyan',
    };
  }
  return {
    label: 'Recrue',
    tier: 'Niv. 1',
    badgeClass: 'bg-slate-400/12 border-slate-400/30 text-ink',
    iconClass: 'text-muted',
  };
}

/**
 * Retourne un sous-label motivant adapté à la distance totale parcourue.
 */
function getDistanceHint(meters) {
  const m = Math.round(Number(meters) || 0);
  if (m <= 0) return 'Prêt pour le terrain';
  if (m < 2000) return 'Échauffement actif';
  if (m < 10000) return 'Foulée de pisteur';
  if (m < 25000) return 'Endurance urbaine';
  return 'Infatigable sur zone';
}

const ROLE_STAT_ITEMS = [
  {
    key: 'asHunter',
    label: 'Chasseur',
    icon: Crosshair,
    pillClass: 'bg-cyan/10 border-cyan/30',
    iconClass: 'text-cyan',
    valClass: 'text-cyan',
  },
  {
    key: 'asHunted',
    label: 'Chassé',
    icon: Eye,
    pillClass: 'bg-violet/15 border-violet/35',
    iconClass: 'text-violet',
    valClass: 'text-violet',
  },
  {
    key: 'extractions',
    label: 'Extractions',
    icon: Flag,
    pillClass: 'bg-emerald-500/10 border-emerald-400/30',
    iconClass: 'text-emerald-400',
    valClass: 'text-emerald-400',
  },
];

/**
 * Carte joueur moderne affichant rang dynamique, rôles et 4 KPI enrichis.
 */
function AccountStatsCard({ stats, visibleClass }) {
  const totalGames = Number(stats.totalGames) || 0;
  const wins = Number(stats.wins) || 0;
  const captures = Number(stats.captures) || 0;
  const distanceMeters = Number(stats.distanceMeters) || 0;
  const winRate = totalGames > 0 ? Math.min(100, Math.round((wins / totalGames) * 100)) : 0;
  const capturesAvg = totalGames > 0 ? (captures / totalGames).toFixed(1) : null;
  const rank = getPlayerRank(stats);

  return (
    <section
      className={`${visibleClass} panel relative overflow-hidden p-4 sm:p-5 space-y-4 animate-fade-in`}
      aria-label="Statistiques du compte"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-cyan/8 via-violet/5 to-transparent"
      />

      <div className="relative flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="hud-label font-semibold">Statistiques du compte — QG</span>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tracking-wide ${rank.badgeClass}`}
          >
            <Award className={`w-3.5 h-3.5 shrink-0 ${rank.iconClass}`} aria-hidden="true" />
            <span className="font-tech uppercase text-[10px] opacity-80">{rank.tier}</span>
            <span>{rank.label}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {ROLE_STAT_ITEMS.map((role) => {
            const RoleIcon = role.icon;
            return (
              <span
                key={role.key}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] text-ink ${role.pillClass}`}
              >
                <RoleIcon className={`w-3 h-3 shrink-0 ${role.iconClass}`} aria-hidden="true" />
                <span>{role.label}</span>
                <strong className={`font-tech font-bold ${role.valClass}`}>
                  {stats[role.key] ?? 0}
                </strong>
              </span>
            );
          })}
        </div>
      </div>

      <div className="relative grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
        {/* 1. Parties jouées */}
        <div className="card-sub bg-gradient-to-br from-cyan/12 via-transparent to-transparent border-cyan/30 p-3 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="hud-label !text-[11px] !tracking-[0.04em] leading-tight">
              Parties jouées
            </span>
            <span
              aria-hidden="true"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-cyan/15 border border-cyan/35 text-cyan flex items-center justify-center shrink-0"
            >
              <Gamepad2 className="w-4 h-4" />
            </span>
          </div>
          <div>
            <div className="font-tech text-xl xl:text-2xl font-bold text-cyan leading-none">
              {totalGames}
            </div>
            <p className="text-[11px] text-muted mt-1.5 truncate">
              {totalGames === 0
                ? 'Aucune mission'
                : totalGames === 1
                  ? '1 session jouée'
                  : 'Sessions jouées'}
            </p>
          </div>
        </div>

        {/* 2. Victoires + mini-barre de réussite */}
        <div className="card-sub bg-gradient-to-br from-violet/14 via-transparent to-transparent border-violet/35 p-3 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="hud-label !text-[11px] !tracking-[0.04em] leading-tight">
              Victoires
            </span>
            <span
              aria-hidden="true"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-violet/15 border border-violet/35 text-violet flex items-center justify-center shrink-0"
            >
              <Trophy className="w-4 h-4" />
            </span>
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-1.5">
              <span className="font-tech text-xl xl:text-2xl font-bold text-violet leading-none">
                {wins}
              </span>
              <span className="font-tech text-[11px] font-semibold text-muted">
                {winRate}%
              </span>
            </div>
            <div
              className="mt-2 h-1.5 w-full rounded-full bg-deep/80 border border-slate-400/15 overflow-hidden"
              role="progressbar"
              aria-valuenow={winRate}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Taux de réussite ${winRate}%`}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet to-cyan transition-all duration-500"
                style={{ width: `${winRate}%` }}
              />
            </div>
          </div>
        </div>

        {/* 3. Captures + moyenne par partie */}
        <div className="card-sub bg-gradient-to-br from-emerald-500/12 via-transparent to-transparent border-emerald-400/30 p-3 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="hud-label !text-[11px] !tracking-[0.04em] leading-tight">
              Captures
            </span>
            <span
              aria-hidden="true"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-400 flex items-center justify-center shrink-0"
            >
              <Crosshair className="w-4 h-4" />
            </span>
          </div>
          <div>
            <div className="font-tech text-xl xl:text-2xl font-bold text-emerald-400 leading-none">
              {captures}
            </div>
            <p className="text-[11px] text-muted mt-1.5 truncate">
              {capturesAvg !== null ? `Moy. ${capturesAvg} / partie` : 'Aucune capture'}
            </p>
          </div>
        </div>

        {/* 4. Distance + sous-label motivant */}
        <div className="card-sub bg-gradient-to-br from-amber-500/12 via-transparent to-cyan/5 border-amber-400/30 p-3 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="hud-label !text-[11px] !tracking-[0.04em] leading-tight">
              Distance
            </span>
            <span
              aria-hidden="true"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-400 flex items-center justify-center shrink-0"
            >
              <Route className="w-4 h-4" />
            </span>
          </div>
          <div>
            <div className="font-tech text-xl xl:text-2xl font-bold text-amber-400 leading-none truncate">
              {formatDistance(distanceMeters)}
            </div>
            <p className="text-[11px] text-muted mt-1.5 truncate">
              {getDistanceHint(distanceMeters)}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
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
    <>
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

          {/* Partie Express : lanceur rapide compact accessible à tous (y compris invités et non-organisateurs) */}
          <section
            aria-label="Partie Express"
            className={`${
              mobileTab === 'home' || (isOrganizer && mobileTab === 'create') ? 'block' : 'hidden'
            } md:block panel relative overflow-hidden bg-gradient-to-r from-cyan/10 via-transparent to-violet/10 border-cyan/30 px-3.5 py-2.5 sm:px-4 sm:py-3 animate-fade-in`}
          >
            <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan/20 to-violet/20 border border-cyan/35 text-cyan flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(0,229,255,0.14)]"
                >
                  <Zap className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-ink leading-tight">
                    Partie Express
                  </h2>
                  <p className="text-[11px] text-muted leading-tight mt-0.5 truncate">
                    Duel dès 2 joueurs • sans GM
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between lg:justify-between xl:justify-end gap-2 w-full sm:w-auto lg:w-full xl:w-auto sm:ml-auto xl:ml-auto">
                <ExpressPresetPills
                  value={expressPreset}
                  onChange={setExpressPreset}
                  disabled={expressLoading}
                />
                <button
                  type="button"
                  disabled={expressLoading}
                  onClick={handleCreateExpress}
                  className="btn-cyber btn-primary w-full sm:w-auto min-h-[38px] px-4 py-1.5 text-xs sm:text-sm shrink-0 whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  {expressLoading ? 'Lancement...' : 'Lancer'}
                </button>
              </div>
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
            <AccountStatsCard
              stats={stats}
              visibleClass={`${mobileTab === 'home' ? 'block' : 'hidden'} md:block`}
            />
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

      </div>

      <MobileBottomNav
        activeTab={mobileTab}
        isOrganizer={isOrganizer}
        isGuest={Boolean(user.guest)}
        onSelect={(tab) => {
          if (tab === 'account') onOpenAccount?.();
          else setMobileTab(tab);
        }}
      />
    </>
  );
}
