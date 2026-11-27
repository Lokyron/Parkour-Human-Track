import { Eye, EyeOff, Activity } from 'lucide-react';

// Une couleur par joueur, attribuée selon l'ordre de la liste des joueurs.
export const TRACE_COLORS = [
  '#00e5ff', '#ff2a5f', '#a855f7', '#f59e0b', '#34d399', '#f472b6',
  '#60a5fa', '#facc15', '#fb923c', '#2dd4bf', '#c084fc', '#f87171',
];

export function traceColor(index) {
  return TRACE_COLORS[index % TRACE_COLORS.length];
}

// Accepte { traces: { userId: points } }, { traces: [{ userId, points }] } ou la variante sans enveloppe.
// Retourne [{ userId, points: [[lat, lng], ...] }].
export function normalizeTraces(data) {
  const raw = data && typeof data === 'object' && 'traces' in data ? data.traces : data;
  const entries = Array.isArray(raw)
    ? raw.map((t) => [t?.userId, t?.points])
    : raw && typeof raw === 'object'
      ? Object.entries(raw)
      : [];
  const result = [];
  for (const [userId, pts] of entries) {
    if (!userId || !Array.isArray(pts)) continue;
    const points = pts
      .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => [p.lat, p.lng]);
    result.push({ userId, points });
  }
  return result;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '--';
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}

function formatDistance(m) {
  if (!Number.isFinite(m)) return '--';
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}

function formatSpeed(kmh) {
  return Number.isFinite(kmh) ? `${kmh.toFixed(1)} km/h` : '--';
}

// players : joueurs de la partie, chacun avec `color`. hidden : Set de userId masqués sur la carte.
export default function EndStats({ players, outcomeOf, tracesStatus, hidden, onToggle, onSolo, onShowAll, onRetry }) {
  return (
    <div className="space-y-4">
      {/* Interrupteurs des parcours */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="hud-label text-violet">Parcours sur la carte</p>
          {tracesStatus === 'ready' && hidden.size > 0 && (
            <button type="button" onClick={onShowAll} className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px]">
              Tout afficher
            </button>
          )}
        </div>
        {tracesStatus === 'loading' && <p className="text-[11px] text-muted font-tech">Chargement des tracés…</p>}
        {tracesStatus === 'error' && (
          <div className="flex items-center gap-2">
            <p className="text-[11px] text-danger">Impossible de charger les tracés.</p>
            <button type="button" onClick={onRetry} className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px]">
              Réessayer
            </button>
          </div>
        )}
        {tracesStatus === 'ready' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {players.map((p) => {
              const on = !hidden.has(p.userId);
              return (
                <div key={p.userId} className="card-sub flex items-center justify-between gap-2 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => onToggle(p.userId)}
                    className="flex min-w-0 flex-1 items-center gap-2 min-h-[36px] text-left cursor-pointer"
                    aria-pressed={on}
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ background: p.color, opacity: on ? 1 : 0.25 }}
                    />
                    <span className={`truncate text-xs ${on ? 'text-ink' : 'text-muted'}`}>
                      {p.firstName} {p.lastName}
                    </span>
                    {on ? <Eye className="w-3.5 h-3.5 text-cyan shrink-0" /> : <EyeOff className="w-3.5 h-3.5 text-muted shrink-0" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSolo(p.userId)}
                    className="btn-cyber btn-ghost min-h-[36px] px-2 text-[11px] shrink-0"
                    title="Afficher uniquement ce parcours"
                  >
                    Seul
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tableau des statistiques */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-muted border-b border-violet/25 whitespace-nowrap">
              <th className="py-2 pr-3">Joueur</th>
              <th className="py-2 px-2">Rôle</th>
              <th className="py-2 px-2">Distance</th>
              <th className="py-2 px-2">Déplacement</th>
              <th className="py-2 px-2">Immobile</th>
              <th className="py-2 px-2">Hors zone</th>
              <th className="py-2 px-2">+ longue immobilité</th>
              <th className="py-2 px-2">Éloignement max</th>
              <th className="py-2 px-2">Vitesse de pointe</th>
              <th className="py-2 px-2">Frôlements</th>
              <th className="py-2 pl-2">Sorties</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-violet/15">
            {players.map((p) => {
              const st = p.stats || {};
              return (
                <tr key={p.userId} className="text-ink whitespace-nowrap">
                  <td className="py-2 pr-3 font-medium">
                    <span className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle" style={{ background: p.color }} />
                    {p.firstName} {p.lastName}
                  </td>
                  <td className="py-2 px-2">
                    {p.gameRole === 'hunter' ? 'Chasseur' : 'Chassé'} • {outcomeOf(p)}
                  </td>
                  {/* Les parties d'avant le traçage n'ont pas de `stats` : on retombe sur
                      `distanceMeters`, qui existe depuis le début, plutôt que d'afficher 0 m. */}
                  <td className="py-2 px-2 font-tech">{formatDistance(st.distanceM || p.distanceMeters || 0)}</td>
                  <td className="py-2 px-2 font-tech">{formatDuration(st.movingMs)}</td>
                  <td className="py-2 px-2 font-tech">{formatDuration(st.stillMs)}</td>
                  <td className="py-2 px-2 font-tech">{formatDuration(st.outOfZoneMs)}</td>
                  <td className="py-2 px-2 font-tech">{formatDuration(st.longestStillMs)}</td>
                  <td className="py-2 px-2 font-tech">{formatDistance(st.maxDistFromCenterM)}</td>
                  <td className="py-2 px-2 font-tech">{formatSpeed(st.topSpeedKmh)}</td>
                  <td className="py-2 px-2 font-tech">{p.nearMissCount ?? 0}</td>
                  <td className="py-2 pl-2 font-tech">{p.outOfZoneCount ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[10px] text-muted flex items-start gap-1.5">
        <Activity className="w-3 h-3 shrink-0 mt-px" />
        Statistiques indicatives : le GPS d’un téléphone en poche est imprécis, et un téléphone en veille peut manquer des points.
      </p>
    </div>
  );
}
