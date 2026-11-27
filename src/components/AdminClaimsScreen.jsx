import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Gamepad2,
  MessageSquareWarning,
  Send,
  Shield,
  Users,
} from 'lucide-react';
import { AvatarBadge } from './AvatarBadge.jsx';

const STATUS_BADGE = {
  open: { label: 'Ouverte', cls: 'badge-danger' },
  in_review: { label: 'En cours', cls: 'badge-violet' },
  resolved: { label: 'Résolue', cls: 'badge-cyan' },
};

const GAME_STATUS = {
  lobby: { label: 'Salon', cls: 'badge-muted' },
  running: { label: 'En cours', cls: 'badge-cyan' },
  finished: { label: 'Terminée', cls: 'badge-violet' },
};

export default function AdminClaimsScreen({ onBack }) {
  const [tab, setTab] = useState('live'); // 'live' | 'claims'
  const [stats, setStats] = useState(null);
  const [claims, setClaims] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/claims')
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) {
          setError(d.error || 'Chargement impossible.');
          return;
        }
        setClaims(d.claims || []);
        if (d.stats) setStats(d.stats);
        if (d.claims?.[0]) setSelectedId(d.claims[0].id);
      })
      .catch(() => setError('Réseau indisponible.'))
      .finally(() => setLoading(false));

    const s = io({ transports: ['websocket', 'polling'] });
    s.on('connect', () => s.emit('admin:join'));
    s.on('admin:stats', (nextStats) => setStats(nextStats));
    s.on('admin:claim', (updated) => {
      setClaims((prev) => {
        const exists = prev.some((c) => c.id === updated.id);
        return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
      });
    });

    return () => s.disconnect();
  }, []);

  async function sendReply(e) {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    try {
      const res = await fetch(`/api/claims/${encodeURIComponent(selectedId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Envoi impossible.');
      setClaims((prev) => prev.map((c) => (c.id === selectedId ? data.claim : c)));
      setReplyText('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function setStatus(id, status) {
    try {
      const res = await fetch(`/api/admin/claims/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Mise à jour impossible.');
      setClaims((prev) => prev.map((c) => (c.id === id ? data.claim : c)));
    } catch (err) {
      setError(err.message);
    }
  }

  const selectedClaim = claims.find((c) => c.id === selectedId) || claims[0] || null;
  const openCount = claims.filter((c) => c.status !== 'resolved').length;

  return (
    <div className="min-h-screen px-4 py-6 max-w-5xl mx-auto space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-h-10 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> Retour au tableau de bord
      </button>

      <header className="panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-violet/15 border border-violet/40 text-violet flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-ink">
              Dashboard Administrateur
            </h1>
            <p className="text-xs text-muted">
              Supervision temps réel de la plateforme Human Track
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('live')}
            className={`btn-cyber px-4 min-h-10 text-xs inline-flex items-center gap-1.5 ${tab === 'live' ? 'btn-primary' : 'btn-ghost'}`}
          >
            <Activity className="w-4 h-4" /> Temps réel
          </button>
          <button
            type="button"
            onClick={() => setTab('claims')}
            className={`btn-cyber px-4 min-h-10 text-xs inline-flex items-center gap-1.5 ${tab === 'claims' ? 'btn-primary' : 'btn-ghost'}`}
          >
            <MessageSquareWarning className="w-4 h-4" /> Réclamations ({openCount})
          </button>
        </div>
      </header>

      {error && (
        <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {tab === 'live' && (
        <div className="space-y-5">
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="hud-box">
              <div className="hud-label">Parties en cours</div>
              <div className="hud-val text-cyan">{stats?.runningGames ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Salons en attente</div>
              <div className="hud-val">{stats?.lobbyGames ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Joueurs connectés</div>
              <div className="hud-val text-violet">{stats?.connectedPlayers ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Comptes inscrits</div>
              <div className="hud-val">{stats?.registeredUsers ?? 0}</div>
            </div>
          </section>

          <section className="panel p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold tracking-wider text-ink flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-cyan" /> Parties sur la plateforme ({stats?.totalGames ?? 0})
              </h2>
              <span className="font-tech text-[11px] text-cyan">EN DIRECT</span>
            </div>

            {!stats?.games?.length ? (
              <p className="text-xs text-muted">Aucune partie active ou récente en mémoire.</p>
            ) : (
              <div className="space-y-2">
                {stats.games.map((g) => {
                  const st = GAME_STATUS[g.status] || GAME_STATUS.lobby;
                  return (
                    <div key={g.id} className="card-sub p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-tech text-xs text-cyan">{g.id}</span>
                        <span className="text-sm font-medium text-ink">{g.name}</span>
                        <span className={`badge ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-cyan" />
                          {g.connectedCount}/{g.playerCount} connecté(s)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'claims' && (
        <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.3fr] gap-4">
          <section className="panel p-3 space-y-2 max-h-[70vh] overflow-y-auto">
            <h2 className="font-display text-xs font-semibold tracking-wider text-muted uppercase px-1">
              Conversations ({claims.length})
            </h2>
            {loading && <p className="text-xs text-muted px-1">Chargement...</p>}
            {!loading && claims.length === 0 && (
              <p className="text-xs text-muted px-1">Aucune réclamation pour le moment.</p>
            )}
            {claims.map((c) => {
              const st = STATUS_BADGE[c.status] || STATUS_BADGE.open;
              const active = selectedClaim?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                    active ? 'bg-cyan/10 border-cyan/50' : 'card-sub hover:border-violet/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarBadge avatarId={c.authorAvatarId} size="sm" />
                      <span className="text-xs font-semibold text-ink truncate">{c.subject}</span>
                    </div>
                    <span className={`badge ${st.cls} shrink-0`}>{st.label}</span>
                  </div>
                  <p className="text-[11px] text-muted truncate">
                    {c.authorPseudo} {c.gameId ? `• ${c.gameId}` : ''}
                  </p>
                </button>
              );
            })}
          </section>

          <section className="panel p-4 flex flex-col gap-3 min-h-[420px] max-h-[70vh]">
            {!selectedClaim ? (
              <div className="flex-1 flex items-center justify-center text-xs text-muted">
                Sélectionne une réclamation pour lire et répondre en direct.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet/25 pb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-ink">{selectedClaim.subject}</h3>
                    <p className="text-[11px] text-muted">
                      {selectedClaim.authorPseudo} ({selectedClaim.authorEmail})
                      {selectedClaim.gameId ? ` • Partie ${selectedClaim.gameId}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStatus(selectedClaim.id, 'in_review')}
                      className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px] inline-flex items-center gap-1"
                    >
                      <Clock className="w-3 h-3 text-violet" /> En cours
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(selectedClaim.id, 'resolved')}
                      className="btn-cyber btn-primary px-2.5 min-h-8 text-[11px] inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Résolue
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {(selectedClaim.messages || []).map((m) => {
                    const isAdminMsg = m.senderRole === 'admin';
                    return (
                      <div
                        key={m.id}
                        className={`p-3 rounded-xl text-xs max-w-[85%] ${
                          isAdminMsg
                            ? 'ml-auto bg-violet/20 border border-violet/40 text-ink'
                            : 'mr-auto bg-deep/70 border border-cyan/25 text-ink'
                        }`}
                      >
                        <p className="text-[10px] text-muted mb-1">
                          {isAdminMsg ? 'Administrateur' : selectedClaim.authorPseudo} •{' '}
                          {new Date(m.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </p>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={sendReply} className="flex gap-2 pt-2 border-t border-violet/25">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Répondre en direct..."
                    maxLength={2000}
                    className="neon-input flex-1 text-xs"
                  />
                  <button type="submit" className="btn-cyber btn-primary px-4 min-h-10 text-xs inline-flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5" /> Envoyer
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
