import { useEffect, useState } from 'react';
import { ArrowLeft, Award, Compass, Flag, History, Mail, Phone, User } from 'lucide-react';

const OUTCOME_LABEL = {
  won: { label: 'Victoire', cls: 'badge-cyan' },
  extracted: { label: 'Extrait', cls: 'badge-cyan' },
  captured: { label: 'Capturé', cls: 'badge-danger' },
  eliminated: { label: 'Éliminé', cls: 'badge-danger' },
  lost: { label: 'Défaite', cls: 'badge-muted' },
  finished: { label: 'Terminée', cls: 'badge-violet' },
};

function formatDistance(meters) {
  if (!meters) return '0 m';
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

function formatDuration(seconds) {
  const m = Math.floor((seconds || 0) / 60);
  const s = Math.floor((seconds || 0) % 60);
  return `${m} min ${String(s).padStart(2, '0')} s`;
}

export default function AccountScreen({ user, onBack }) {
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState([]);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/me/history')
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (cancelled) return;
        if (!ok) {
          setError(d.error || 'Impossible de charger l’historique.');
          return;
        }
        setHistory(d.history || []);
        setStats(d.stats || null);
      })
      .catch(() => {
        if (!cancelled) setError('Réseau indisponible.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  return (
    <div className="min-h-screen px-4 py-6 max-w-2xl mx-auto space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-h-10 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> Retour au tableau de bord
      </button>

      <section className="panel p-5 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-cyan/10 border border-cyan/30 text-cyan flex items-center justify-center">
            <User className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-ink">{user.pseudo || user.firstName}</h1>
            <p className="text-xs text-muted">
              {user.firstName} {user.lastName}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-muted pt-1">
          {user.email && (
            <div className="flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 text-cyan" />
              <span>{user.email}</span>
            </div>
          )}
          {user.phone && (
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-cyan" />
              <span>{user.phone}</span>
            </div>
          )}
        </div>
      </section>

      {stats && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="hud-box">
            <div className="hud-label">Parties</div>
            <div className="hud-val">{stats.totalGames}</div>
          </div>
          <div className="hud-box">
            <div className="hud-label">Victoires</div>
            <div className="hud-val text-cyan">{stats.wins}</div>
          </div>
          <div className="hud-box">
            <div className="hud-label">Captures</div>
            <div className="hud-val">{stats.captures}</div>
          </div>
          <div className="hud-box">
            <div className="hud-label">Distance</div>
            <div className="hud-val">{formatDistance(stats.distanceMeters)}</div>
          </div>
        </section>
      )}

      <section className="panel p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-cyan" />
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">
            Historique des parties
          </h2>
        </div>

        {loading && <p className="text-xs text-muted">Chargement...</p>}
        {error && <p className="text-xs text-danger">{error}</p>}
        {!loading && !error && history.length === 0 && (
          <p className="text-xs text-muted">Aucune partie terminée enregistrée pour le moment.</p>
        )}

        <div className="space-y-2.5">
          {history.map((item) => {
            const out = OUTCOME_LABEL[item.outcome] || OUTCOME_LABEL.finished;
            return (
              <div key={item.id} className="card-sub p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-ink">{item.name}</span>
                    <span className="font-tech text-[11px] text-muted">{item.code}</span>
                    <span className={`badge ${out.cls}`}>{out.label}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-muted flex-wrap">
                    <span className="inline-flex items-center gap-1">
                      {item.role === 'gm' ? <Flag className="w-3 h-3 text-violet" /> : <Compass className="w-3 h-3 text-cyan" />}
                      {item.role === 'gm'
                        ? 'Game Master'
                        : item.gameRole === 'hunted'
                          ? 'Chassé'
                          : 'Chasseur'}
                    </span>
                    {item.stats?.distanceMeters > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Award className="w-3 h-3" /> {formatDistance(item.stats.distanceMeters)}
                      </span>
                    )}
                    {item.stats?.movingSeconds > 0 && (
                      <span>{formatDuration(item.stats.movingSeconds)}</span>
                    )}
                  </div>
                </div>
                <div className="text-[11px] text-muted">
                  {new Date(item.finishedAt).toLocaleDateString('fr-FR', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
