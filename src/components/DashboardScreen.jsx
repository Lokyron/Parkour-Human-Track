import { useEffect, useState } from 'react';
import { ScanButton } from './QrScanner.jsx';
import {
  Plus,
  LogIn,
  Shield,
  User,
  LogOut,
  Users,
  Clock,
  ArrowRight,
  Timer,
  Radar,
  Trash2,
} from 'lucide-react';

export default function DashboardScreen({
  user,
  onLogout,
  onJoinGame,
  onOpenAccount,
  onOpenAdminClaims,
  initialJoinCode = '',
}) {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [gameName, setGameName] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [pingMinutes, setPingMinutes] = useState(3);
  const [nearMissMeters, setNearMissMeters] = useState(50);
  const [huntedCount, setHuntedCount] = useState(1);
  const [organizerPlays, setOrganizerPlays] = useState(true);
  const [games, setGames] = useState([]);
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');

  const isOrganizer = !user.guest && user.platformRole === 'organizer';

  async function refreshData() {
    try {
      const [gRes, uRes] = await Promise.all([
        isOrganizer ? fetch('/api/games') : Promise.resolve(null),
        isOrganizer ? fetch('/api/users') : Promise.resolve(null),
      ]);
      if (gRes) {
        const gData = await gRes.json();
        setGames(gData.games || []);
      }
      if (uRes) {
        const uData = await uRes.json();
        setUsers(uData.users || []);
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
    try {
      const res = await fetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: gameName || undefined,
          durationSeconds: Math.max(2, Number(durationMinutes)) * 60,
          pingIntervalSeconds: Math.max(1, Number(pingMinutes)) * 60,
          nearMissRadiusMeters: Math.max(10, Number(nearMissMeters)),
          huntedCount: Math.max(1, Number(huntedCount)),
          organizerPlays,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur création partie');
      onJoinGame(data.game.id, data.game.gmUserId === user.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleJoinByCode(e) {
    e.preventDefault();
    setError('');
    const clean = joinCode.trim().toUpperCase();
    if (!clean) return;
    try {
      const res = await fetch(`/api/games/${clean}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Partie introuvable');
      onJoinGame(data.gameId);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="min-h-screen max-w-2xl mx-auto px-4 py-6 space-y-6 animate-fade-in">
      <header className="panel flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              isOrganizer
                ? 'bg-violet/15 text-violet border border-violet/40'
                : 'bg-cyan/15 text-cyan border border-cyan/40'
            }`}
          >
            {isOrganizer ? (
              <Shield className="w-5 h-5" />
            ) : (
              <User className="w-5 h-5" />
            )}
          </div>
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
              Réclamations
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
        <div className="text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-3.5 py-2.5">
          {error}
        </div>
      )}

      <section className="panel p-5 space-y-3 animate-fade-in">
        <h2 className="text-base font-semibold text-ink flex items-center gap-2">
          <LogIn className="w-4 h-4 text-cyan" />
          Rejoindre une partie
        </h2>
        <form onSubmit={handleJoinByCode} className="flex gap-2">
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Code partie (ex: A7K9M2)"
            maxLength={8}
            className="neon-input flex-1 min-h-[44px] px-3.5 py-2.5 text-sm font-tech uppercase tracking-wider"
          />
          <button
            type="submit"
            className="btn-cyber btn-primary min-h-[44px] px-4 text-sm cursor-pointer"
          >
            Rejoindre
          </button>
        </form>
        <ScanButton
          className="w-full"
          onResult={(r) => {
            if (r.type === 'capture') setError('Ce QR sert à capturer un chassé, pas à rejoindre une partie.');
            else setJoinCode(r.code);
          }}
        />
      </section>

      {isOrganizer && (
        <section className="panel p-5 space-y-4 animate-fade-in">
          <h2 className="text-base font-semibold text-ink flex items-center gap-2">
            <Plus className="w-4 h-4 text-violet" />
            Créer une nouvelle partie
          </h2>
          <form onSubmit={handleCreateGame} className="space-y-3.5">
            <div>
              <label className="hud-label block mb-1">
                Nom de la session
              </label>
              <input
                type="text"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                placeholder="Ex: Atelier Parkour - Promenade du Peyrou"
                className="neon-input w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="hud-label mb-1 flex items-center gap-1">
                  <Timer className="w-3.5 h-3.5 text-cyan" />
                  Durée (min)
                </label>
                <input
                  type="number"
                  min={2}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="neon-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="hud-label mb-1 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-danger" />
                  Ping normal (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={pingMinutes}
                  onChange={(e) => setPingMinutes(e.target.value)}
                  className="neon-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="hud-label mb-1 flex items-center gap-1">
                  <Radar className="w-3.5 h-3.5 text-cyan" />
                  Frôlement (m)
                </label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={nearMissMeters}
                  onChange={(e) => setNearMissMeters(e.target.value)}
                  className="neon-input w-full px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="hud-label mb-1 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-danger" />
                  Nombre de chassés
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={huntedCount}
                  onChange={(e) => setHuntedCount(e.target.value)}
                  className="neon-input w-full px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-ink sm:mt-6 cursor-pointer">
                <input
                  type="checkbox"
                  checked={organizerPlays}
                  onChange={(e) => setOrganizerPlays(e.target.checked)}
                  className="w-4 h-4 accent-violet"
                />
                Je joue aussi
              </label>
            </div>

            <p className="card-sub text-[11px] text-muted px-3 py-2">
              Au lancement, les chassés sont <strong>tirés au sort</strong> parmi les joueurs connectés, tous les autres sont chasseurs. Dans les <strong>5 dernières minutes</strong>, le ping passe automatiquement à <strong>1 minute</strong>. La zone circulaire se configure ensuite sur la carte du lobby.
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
        <section className="space-y-2.5 animate-fade-in">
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
                    {isOrganizer && (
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

      {isOrganizer && (
        <section className="panel p-5 space-y-3 animate-fade-in">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <Users className="w-4 h-4 text-violet" />
              Joueurs enregistrés ({users.length})
            </h2>
          </div>

          <div className="space-y-1.5 max-h-52 overflow-y-auto animate-fade-in">
            {users.map((u) => (
              <div
                key={u.id}
                className="card-sub flex items-center justify-between px-3 py-2"
              >
                <div>
                  <span className="text-xs font-medium text-ink">
                    {u.firstName} {u.lastName}
                  </span>
                </div>
                <span
                  className={`badge ${
                    u.platformRole === 'organizer' ? 'badge-violet' : 'badge-cyan'
                  }`}
                >
                  {u.platformRole === 'organizer' ? 'Organisateur' : 'Participant'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
