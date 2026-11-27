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
} from 'lucide-react';

export default function DashboardScreen({
  user,
  onLogout,
  onJoinGame,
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

  const isOrganizer = user.platformRole === 'organizer';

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
      onJoinGame(data.game.id);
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
    <div className="min-h-screen max-w-2xl mx-auto px-4 py-6 space-y-6">
      <header className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              isOrganizer
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            }`}
          >
            {isOrganizer ? (
              <Shield className="w-5 h-5" />
            ) : (
              <User className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-white">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-xs text-slate-400">
              {isOrganizer ? 'Organisateur' : 'Participant'}
            </p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Déconnexion
        </button>
      </header>

      {error && (
        <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5">
          {error}
        </div>
      )}

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <LogIn className="w-4 h-4 text-sky-400" />
          Rejoindre une partie
        </h2>
        <form onSubmit={handleJoinByCode} className="flex gap-2">
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Code partie (ex: A7K9M2)"
            maxLength={8}
            className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider text-white focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            className="rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold px-4 py-2.5 text-sm transition cursor-pointer"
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
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-400" />
            Créer une nouvelle partie
          </h2>
          <form onSubmit={handleCreateGame} className="space-y-3.5">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Nom de la session
              </label>
              <input
                type="text"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                placeholder="Ex: Atelier Parkour - Parc Montsouris"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <Timer className="w-3.5 h-3.5 text-amber-400" />
                  Durée (min)
                </label>
                <input
                  type="number"
                  min={2}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-rose-400" />
                  Ping normal (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={pingMinutes}
                  onChange={(e) => setPingMinutes(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <Radar className="w-3.5 h-3.5 text-sky-400" />
                  Frôlement (m)
                </label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={nearMissMeters}
                  onChange={(e) => setNearMissMeters(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-rose-400" />
                  Nombre de chassés
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={huntedCount}
                  onChange={(e) => setHuntedCount(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 sm:mt-6 cursor-pointer">
                <input
                  type="checkbox"
                  checked={organizerPlays}
                  onChange={(e) => setOrganizerPlays(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500"
                />
                Je joue aussi
              </label>
            </div>

            <p className="text-[11px] text-slate-400 bg-slate-950 border border-slate-800/80 rounded-xl px-3 py-2">
              Au lancement, les chassés sont <strong>tirés au sort</strong> parmi les joueurs connectés, tous les autres sont chasseurs. Dans les <strong>5 dernières minutes</strong>, le ping passe automatiquement à <strong>1 minute</strong>. La zone circulaire se configure ensuite sur la carte du lobby.
            </p>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition cursor-pointer"
            >
              {loading ? 'Création...' : 'Créer la partie'}
            </button>
          </form>
        </section>
      )}

      {games.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-xs font-medium text-slate-500 uppercase tracking-wider px-1">
            Parties actives & récentes
          </h3>
          <div className="space-y-2">
            {games.map((g) => (
              <button
                key={g.id}
                onClick={() => onJoinGame(g.id)}
                className="w-full flex items-center justify-between bg-slate-900 hover:bg-slate-800/80 border border-slate-800 rounded-2xl px-4 py-3 text-left transition cursor-pointer"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold bg-slate-800 text-emerald-400 px-2 py-0.5 rounded-md">
                      {g.id}
                    </span>
                    <span className="text-sm font-medium text-white">
                      {g.name}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {g.playerCount} joueur(s) • {Math.round((g.durationSeconds || 1800) / 60)} min • Ping{' '}
                    {Math.round(g.pingIntervalSeconds / 60)} min •{' '}
                    <span
                      className={
                        g.status === 'running'
                          ? 'text-emerald-400'
                          : g.status === 'finished'
                            ? 'text-slate-500'
                            : 'text-amber-400'
                      }
                    >
                      {g.status === 'running'
                        ? 'En cours'
                        : g.status === 'finished'
                          ? 'Terminée'
                          : 'En attente'}
                    </span>
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-500" />
              </button>
            ))}
          </div>
        </section>
      )}

      {isOrganizer && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400" />
              Joueurs enregistrés ({users.length})
            </h2>
          </div>

          <div className="space-y-1.5 max-h-52 overflow-y-auto">
            {users.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2"
              >
                <div>
                  <span className="text-xs font-medium text-slate-200">
                    {u.firstName} {u.lastName}
                  </span>
                </div>
                <span
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${
                    u.platformRole === 'organizer'
                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                      : 'bg-sky-500/15 border-sky-500/30 text-sky-300'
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
