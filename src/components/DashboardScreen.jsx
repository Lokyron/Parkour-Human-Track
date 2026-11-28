import { useEffect, useState } from 'react';
import { ScanButton } from './QrScanner.jsx';
import { AvatarBadge } from './AvatarBadge.jsx';
import MobileBottomNav from './MobileBottomNav.jsx';
import {
  Plus,
  LogIn,
  Shield,
  User,
  LogOut,
  ArrowRight,
  Play,
  Trash2,
} from 'lucide-react';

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
  const [games, setGames] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');

  const isOrganizer = !user.guest && user.platformRole === 'organizer';
  const activeGame = games.find((g) => g.status === 'running') || games.find((g) => g.status === 'lobby');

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
    <div className="min-h-screen max-w-2xl mx-auto px-4 py-6 pb-24 md:pb-8 space-y-6 animate-fade-in">
      <header className="panel flex items-center justify-between gap-3 px-4 py-3">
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

      {activeGame && (
        <section className={`${mobileTab === 'home' ? 'block' : 'hidden'} md:block panel panel-cyan p-4 sm:p-5 space-y-3 animate-fade-in`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <p className="font-tech text-[11px] uppercase tracking-wider text-cyan">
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

      <section className={`${mobileTab === 'home' || mobileTab === 'join' ? 'block' : 'hidden'} md:block panel p-5 space-y-3 animate-fade-in`}>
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

      {isOrganizer && (
        <section className={`${mobileTab === 'create' ? 'block' : 'hidden'} md:block panel p-5 space-y-4 animate-fade-in`}>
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
                placeholder="Ex: Atelier Parkour - Promenade du Peyrou"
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

      {(games.length > 0 || notice) && (
        <section className={`${mobileTab === 'home' ? 'block' : 'hidden'} md:block space-y-2.5 animate-fade-in`}>
          <h3 className="hud-label px-1">
            Parties actives & récentes
          </h3>
          {notice && (
            <div
              role="status"
              className="text-xs text-cyan bg-cyan/10 border border-cyan/40 rounded-xl px-3.5 py-2.5"
            >
              {notice}
            </div>
          )}
          <div className="space-y-2 animate-fade-in">
            {games.map((g) => {
              const running = g.status === 'running';
              const confirming = confirmDeleteId === g.id;
              const deleting = deletingId === g.id;
              return (
                <div
                  key={g.id}
                  className={`card-sub transition ${confirming ? 'border-danger/50' : 'hover:border-cyan/50'}`}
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
                          <span className="text-sm font-medium text-ink">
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
                    <div className="border-t border-danger/40 bg-danger/10 px-4 py-3 space-y-2.5 rounded-b-xl">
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
          </div>
        </section>
      )}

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
