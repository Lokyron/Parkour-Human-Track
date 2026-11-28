import { Eye, EyeOff, Activity, Trophy, Heart, Crosshair } from 'lucide-react';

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

function explicitCapturesOf(p) {
  if (Number.isFinite(p?.captures)) return p.captures;
  if (Number.isFinite(p?.capturesCount)) return p.capturesCount;
  if (Number.isFinite(p?.stats?.capturesCount)) return p.stats.capturesCount;
  return null;
}

function buildCapturesByUser(players) {
  const map = new Map();
  let hasAnyExplicit = false;
  for (const p of players) {
    const explicit = explicitCapturesOf(p);
    if (explicit !== null) {
      hasAnyExplicit = true;
      map.set(p.userId, explicit);
    } else {
      map.set(p.userId, 0);
    }
  }
  if (hasAnyExplicit) return map;

  // Repli si `captures` n'est pas sérialisé sur l'état de jeu : déduction via `capturedByName` si prénom unique.
  const huntersByFirstName = new Map();
  for (const p of players) {
    if (p.gameRole === 'hunter' && p.firstName) {
      const list = huntersByFirstName.get(p.firstName) || [];
      list.push(p.userId);
      huntersByFirstName.set(p.firstName, list);
    }
  }
  for (const p of players) {
    if (p.captured && p.capturedByName) {
      const matches = huntersByFirstName.get(p.capturedByName);
      if (matches && matches.length === 1) {
        const hunterId = matches[0];
        map.set(hunterId, (map.get(hunterId) || 0) + 1);
      }
    }
  }
  return map;
}

function livesOf(p) {
  return Number.isFinite(p?.lives) ? Math.max(0, p.lives) : null;
}

function defaultOutcomeOf(p) {
  if (p.gameRole === 'hunted') {
    if (p.extracted) return 'Extrait (gagnant)';
    if (p.captured) return `Attrapé${p.capturedByName ? ` par ${p.capturedByName}` : ''}`;
    if (p.eliminated) return p.eliminationReason === 'zone' ? 'Éliminé (zone)' : 'Éliminé';
    if (p.infected) return 'Contaminé';
    return 'Non extrait';
  }
  if (p.eliminated) return p.eliminationReason === 'zone' ? 'Éliminé (zone)' : 'Éliminé';
  if (p.infected) return 'Contaminé';
  return 'En jeu';
}

function resolvePlayerOutcome(p, resolveOutcome) {
  const raw = resolveOutcome(p);
  if (p.infected && !p.eliminated && !p.extracted && raw === 'En jeu') {
    return 'Contaminé';
  }
  return raw;
}

function statusBadgeClass(p) {
  if (p.infected && !p.eliminated && !p.extracted) return 'badge-violet';
  if (p.extracted || (!p.eliminated && p.gameRole === 'hunter')) return 'badge-cyan';
  if (p.captured || p.eliminated) return 'badge-danger';
  return 'badge-muted';
}

function podiumTier(p, captures) {
  if (p.gameRole === 'hunted' && p.extracted) return 4;
  if (p.gameRole === 'hunter' && !p.eliminated && captures > 0) return 3;
  if (!p.eliminated) return 2;
  return 1;
}

function rankPlayers(players, capturesByUser) {
  return [...players].sort((a, b) => {
    const capA = capturesByUser.get(a.userId) || 0;
    const capB = capturesByUser.get(b.userId) || 0;
    const tierDiff = podiumTier(b, capB) - podiumTier(a, capA);
    if (tierDiff !== 0) return tierDiff;
    const capDiff = capB - capA;
    if (capDiff !== 0) return capDiff;
    const livesDiff = (livesOf(b) ?? 0) - (livesOf(a) ?? 0);
    if (livesDiff !== 0) return livesDiff;
    const distA = a.stats?.distanceM || a.distanceMeters || 0;
    const distB = b.stats?.distanceM || b.distanceMeters || 0;
    return distB - distA;
  });
}

// players : joueurs de la partie, chacun avec `color`. hidden : Set de userId masqués sur la carte.
export default function EndStats({ players = [], outcomeOf, tracesStatus, hidden, onToggle, onSolo, onShowAll, onRetry }) {
  const resolveOutcome = outcomeOf || defaultOutcomeOf;
  const capturesByUser = buildCapturesByUser(players);
  const ranked = rankPlayers(players, capturesByUser);
  const podium = ranked.slice(0, 3);

  const capturedCount = players.filter((p) => p.captured).length;
  const sumCaptures = [...capturesByUser.values()].reduce((acc, n) => acc + n, 0);
  const totalCaptures = Math.max(capturedCount, sumCaptures);
  const extractedCount = players.filter((p) => p.extracted).length;
  const survivorsCount = players.filter((p) => !p.eliminated).length;
  const eliminatedCount = players.filter((p) => p.eliminated).length;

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

      {/* Podium & Résumé de partie (lisible sur mobile) */}
      {players.length > 0 && (
        <div className="space-y-3">
          <p className="hud-label text-violet flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-cyan" />
            Podium et résumé de partie
          </p>

          <div className="grid grid-cols-3 gap-2">
            <div className="hud-box">
              <p className="hud-label">Captures</p>
              <p className="hud-val text-cyan">{totalCaptures}</p>
            </div>
            <div className="hud-box">
              <p className="hud-label">En jeu / Extraits</p>
              <p className="hud-val text-ink">
                {survivorsCount}
                {extractedCount > 0 ? <span className="text-[11px] text-cyan ml-1">({extractedCount} ext.)</span> : null}
              </p>
            </div>
            <div className="hud-box">
              <p className="hud-label">Éliminés</p>
              <p className="hud-val text-danger">{eliminatedCount}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {podium.map((p, idx) => {
              const rank = idx + 1;
              const captures = capturesByUser.get(p.userId) || 0;
              const lives = livesOf(p);
              const outcome = resolvePlayerOutcome(p, resolveOutcome);
              return (
                <div
                  key={p.userId}
                  className={`card-sub p-3 space-y-2 ${rank === 1 ? 'border-cyan/50 shadow-[0_0_20px_rgba(0,229,255,0.12)]' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-tech text-muted">
                        #{rank} • {p.gameRole === 'hunter' ? 'Chasseur' : 'Chassé'}
                      </p>
                      <p className="text-sm font-semibold text-ink truncate flex items-center gap-1.5 mt-0.5">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: p.color }} />
                        <span className="truncate">{p.firstName} {p.lastName}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap justify-end shrink-0">
                      {p.infected && !/contaminé/i.test(outcome) && (
                        <span className="badge badge-violet">Contaminé</span>
                      )}
                      <span className={`badge ${statusBadgeClass(p)}`}>{outcome}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-violet/15 text-xs">
                    <div className="flex items-center gap-1.5 text-muted">
                      <Crosshair className="w-3.5 h-3.5 text-cyan shrink-0" />
                      <span>Captures :</span>
                      <span className="font-tech font-bold text-ink">{captures}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-muted justify-end">
                      <Heart className="w-3.5 h-3.5 text-danger shrink-0" />
                      <span>Vies :</span>
                      <span className="font-tech font-bold text-ink">{lives !== null ? lives : '--'}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tableau des statistiques */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-muted border-b border-violet/25 whitespace-nowrap">
              <th className="sticky left-0 z-10 bg-panel py-2 pr-3">Joueur</th>
              <th className="py-2 px-2">Rôle • Statut</th>
              <th className="py-2 px-2">Captures</th>
              <th className="py-2 px-2">Vies</th>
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
              const lives = livesOf(p);
              const outcome = resolvePlayerOutcome(p, resolveOutcome);
              return (
                <tr key={p.userId} className="text-ink whitespace-nowrap">
                  <td className="sticky left-0 z-10 bg-panel py-2 pr-3 font-medium">
                    <span className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle" style={{ background: p.color }} />
                    {p.firstName} {p.lastName}
                  </td>
                  <td className="py-2 px-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span>{p.gameRole === 'hunter' ? 'Chasseur' : 'Chassé'}</span>
                      {p.infected && <span className="badge badge-violet">Contaminé</span>}
                      {(!p.infected || !/contaminé/i.test(outcome)) && <span>• {outcome}</span>}
                    </span>
                  </td>
                  <td className="py-2 px-2 font-tech">{capturesByUser.get(p.userId) || 0}</td>
                  <td className="py-2 px-2 font-tech">{lives !== null ? lives : '--'}</td>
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
