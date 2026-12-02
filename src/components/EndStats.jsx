import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Crosshair,
  Eye,
  EyeOff,
  Ghost,
  Heart,
  Hourglass,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Share2,
  Sparkles,
  Trophy,
  UserPlus,
  Zap,
} from 'lucide-react';

// Une couleur par joueur, attribuée selon l'ordre de la liste des joueurs.
export const TRACE_COLORS = [
  '#00e5ff', '#ff2a5f', '#a855f7', '#f59e0b', '#34d399', '#f472b6',
  '#60a5fa', '#facc15', '#fb923c', '#2dd4bf', '#c084fc', '#f87171',
];

export function traceColor(index) {
  return TRACE_COLORS[index % TRACE_COLORS.length];
}

function extractTraceEntries(data) {
  const raw = data && typeof data === 'object' && 'traces' in data ? data.traces : data;
  if (Array.isArray(raw)) return raw.map((t) => [t?.userId, t?.points]);
  if (raw && typeof raw === 'object') return Object.entries(raw);
  return [];
}

// Accepte { traces: { userId: points } }, { traces: [{ userId, points }] } ou la variante sans enveloppe.
// Retourne [{ userId, points: [[lat, lng], ...] }].
export function normalizeTraces(data) {
  const result = [];
  for (const [userId, pts] of extractTraceEntries(data)) {
    if (!userId || !Array.isArray(pts)) continue;
    const points = pts
      .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng))
      .map((p) => [p.lat, p.lng]);
    result.push({ userId, points });
  }
  return result;
}

// Accepte { traces: { userId: points } }, { traces: [{ userId, points }] } ou la variante sans enveloppe.
// Retourne [{ userId, points: [{ lat, lng, t }, ...] }] triés par instant `t` croissant.
export function normalizeTimedTraces(data) {
  const result = [];
  for (const [userId, pts] of extractTraceEntries(data)) {
    if (!userId || !Array.isArray(pts)) continue;
    const points = [];
    for (const p of pts) {
      if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
      const t = Number.isFinite(p.t) ? p.t : typeof p.t === 'string' ? Date.parse(p.t) : NaN;
      if (!Number.isFinite(t)) continue;
      points.push({ lat: p.lat, lng: p.lng, t });
    }
    points.sort((a, b) => a.t - b.t);
    result.push({ userId, points });
  }
  return result;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '--';
  const totalSec = Math.max(0, Math.round(ms / 1000));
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

function formatReplayClock(ms) {
  if (!Number.isFinite(ms)) return '--:--:--';
  return new Date(ms).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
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

function decoysOf(p) {
  const candidates = [p?.decoys, p?.decoysUsed, p?.stats?.decoys, p?.stats?.decoysCount];
  for (const val of candidates) {
    if (Number.isFinite(val)) return Math.max(0, val);
  }
  return 0;
}

function nearMissOf(p) {
  if (Number.isFinite(p?.nearMissCount)) return Math.max(0, p.nearMissCount);
  if (Number.isFinite(p?.stats?.nearMissCount)) return Math.max(0, p.stats.nearMissCount);
  return 0;
}

function playerDisplayName(p) {
  return p?.pseudo || `${p?.firstName || ''} ${p?.lastName || ''}`.trim() || 'Joueur';
}

function pickMaxPlayer(players, scoreFn) {
  let best = null;
  let bestScore = 0;
  for (const p of players) {
    const score = scoreFn(p);
    if (Number.isFinite(score) && score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best ? { player: best, value: bestScore } : null;
}

// Calcule les badges fun de fin de partie à partir des statistiques déjà présentes.
export function computeFunAwards(players, capturesByUser = null) {
  if (!Array.isArray(players) || players.length === 0) return [];
  const capturesMap = capturesByUser || buildCapturesByUser(players);
  const awards = [];

  const rocket = pickMaxPlayer(players, (p) => p.stats?.topSpeedKmh || 0);
  if (rocket && rocket.value > 0) {
    awards.push({
      id: 'rocket',
      title: 'Fusée',
      metric: `Pointe à ${formatSpeed(rocket.value)}`,
      player: rocket.player,
      tone: 'cyan',
    });
  }

  const steelNerves = pickMaxPlayer(players, (p) => nearMissOf(p));
  if (steelNerves && steelNerves.value > 0) {
    awards.push({
      id: 'nerves',
      title: "Nerfs d'acier",
      metric: `${steelNerves.value} frôlement${steelNerves.value > 1 ? 's' : ''}`,
      player: steelNerves.player,
      tone: 'amber',
    });
  }

  const statue = pickMaxPlayer(players, (p) => p.stats?.longestStillMs || 0);
  if (statue && statue.value >= 1000) {
    awards.push({
      id: 'statue',
      title: 'Statue',
      metric: `Immobile ${formatDuration(statue.value)}`,
      player: statue.player,
      tone: 'violet',
    });
  }

  const relentless = pickMaxPlayer(players, (p) => capturesMap.get(p.userId) || 0);
  if (relentless && relentless.value > 0) {
    awards.push({
      id: 'hunter',
      title: 'Chasseur implacable',
      metric: `${relentless.value} capture${relentless.value > 1 ? 's' : ''}`,
      player: relentless.player,
      tone: 'danger',
    });
  }

  const phantom = pickMaxPlayer(players, (p) => {
    const survived = Boolean(p.survived ?? (p.gameRole === 'hunted' && !p.eliminated && !p.captured));
    const decoys = decoysOf(p);
    if (!survived && decoys <= 0) return 0;
    const dist = p.stats?.distanceM || p.distanceMeters || 0;
    return (survived ? 100_000 : 0) + decoys * 1000 + (p.extracted ? 500 : 0) + dist / 1000;
  });
  if (phantom) {
    const decoys = decoysOf(phantom.player);
    const survived = Boolean(
      phantom.player.survived ?? (phantom.player.gameRole === 'hunted' && !phantom.player.eliminated && !phantom.player.captured)
    );
    const metric =
      decoys > 0 && survived
        ? `Survie • ${decoys} leurre${decoys > 1 ? 's' : ''}`
        : decoys > 0
          ? `${decoys} leurre${decoys > 1 ? 's' : ''} posé${decoys > 1 ? 's' : ''}`
          : phantom.player.extracted
            ? 'Extrait sans capture'
            : 'Jamais capturé';
    awards.push({
      id: 'ghost',
      title: 'Fantôme',
      metric,
      player: phantom.player,
      tone: 'emerald',
    });
  }

  return awards;
}

const AWARD_ICON = {
  rocket: Rocket,
  nerves: Zap,
  statue: Hourglass,
  hunter: Crosshair,
  ghost: Ghost,
};

const AWARD_TONE_CLASS = {
  cyan: { border: 'border-cyan/45', text: 'text-cyan' },
  amber: { border: 'border-amber-400/45', text: 'text-amber-300' },
  violet: { border: 'border-violet/45', text: 'text-violet' },
  danger: { border: 'border-danger/45', text: 'text-danger' },
  emerald: { border: 'border-emerald-400/45', text: 'text-emerald-300' },
};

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

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function extractLatLngPairs(traceEntry) {
  if (!traceEntry || !Array.isArray(traceEntry.points)) return [];
  const pairs = [];
  for (const pt of traceEntry.points) {
    if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      pairs.push([pt[0], pt[1]]);
    } else if (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng)) {
      pairs.push([pt.lat, pt.lng]);
    }
  }
  return pairs;
}

// Normalise les coordonnées GPS dans la boîte du canvas (sans fond de carte ni données géographiques privées).
function normalizePointsForCanvas(pairs, box) {
  if (!pairs.length) return [];
  const avgLat = pairs.reduce((acc, [lat]) => acc + lat, 0) / pairs.length;
  const cosLat = Math.max(0.15, Math.cos((avgLat * Math.PI) / 180));
  const projected = pairs.map(([lat, lng]) => [lng * cosLat, lat]);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of projected) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const pad = 74;
  const innerW = box.w - pad * 2;
  const innerH = box.h - pad * 2;

  if (spanX < 1e-7 && spanY < 1e-7) {
    return projected.map(() => [box.x + box.w / 2, box.y + box.h / 2]);
  }
  const scale = Math.min(spanX > 0 ? innerW / spanX : Infinity, spanY > 0 ? innerH / spanY : Infinity);
  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const offsetX = box.x + (box.w - drawW) / 2;
  const offsetY = box.y + (box.h - drawH) / 2;

  return projected.map(([x, y]) => [
    offsetX + (x - minX) * scale,
    offsetY + drawH - (y - minY) * scale,
  ]);
}

function renderStoryCanvas({ player, gameName, outcome, awardTitle, awardMetric, tracePairs }) {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const isHunter = player.gameRole === 'hunter';
  const accent = isHunter ? '#00e5ff' : '#ff2a5f';
  const secondary = '#a855f7';

  // Fond sombre + halo cyber (aucun fond de carte)
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#070a17');
  bg.addColorStop(0.5, '#0f162b');
  bg.addColorStop(1, '#060812');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glowTop = ctx.createRadialGradient(220, 260, 20, 220, 260, 560);
  glowTop.addColorStop(0, isHunter ? 'rgba(0, 229, 255, 0.22)' : 'rgba(255, 42, 95, 0.22)');
  glowTop.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, W, H);

  const glowBottom = ctx.createRadialGradient(880, 1520, 20, 880, 1520, 540);
  glowBottom.addColorStop(0, 'rgba(168, 85, 247, 0.22)');
  glowBottom.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glowBottom;
  ctx.fillRect(0, 0, W, H);

  // Grille discrète
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= W; gx += 72) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 0; gy <= H; gy += 72) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }

  // En-tête HUMAN TRACK
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText('RÉSUMÉ DE PARTIE', W / 2, 130);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 72px "Orbitron", system-ui, sans-serif';
  ctx.fillText('HUMAN TRACK', W / 2, 215);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 34px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(String(gameName || 'Traque GPS grandeur nature').slice(0, 38), W / 2, 275);

  // Carte Joueur + Rôle + Résultat
  drawRoundedRect(ctx, 84, 328, W - 168, 164, 28);
  ctx.fillStyle = 'rgba(21, 29, 54, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 44px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(playerDisplayName(player).slice(0, 26), W / 2, 396);

  const roleText = player.infected
    ? 'CONTAMINÉ (CHASSEUR)'
    : isHunter
      ? 'CHASSEUR'
      : 'CHASSÉ';
  ctx.fillStyle = accent;
  ctx.font = '700 28px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(`${roleText}  •  ${outcome.toUpperCase()}`, W / 2, 452);

  // Boîte Tracé GPS normalisé (fond sombre uniquement)
  const traceBox = { x: 84, y: 534, w: W - 168, h: 660 };
  drawRoundedRect(ctx, traceBox.x, traceBox.y, traceBox.w, traceBox.h, 34);
  ctx.fillStyle = 'rgba(8, 12, 26, 0.92)';
  ctx.fill();
  ctx.strokeStyle = isHunter ? 'rgba(0, 229, 255, 0.42)' : 'rgba(255, 42, 95, 0.42)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Cercles radar décoratifs
  const cx = traceBox.x + traceBox.w / 2;
  const cy = traceBox.y + traceBox.h / 2;
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.14)';
  ctx.lineWidth = 1.5;
  for (const r of [100, 190, 280]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(203, 213, 225, 0.65)';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText('TRACÉ GPS NORMALISÉ', cx, traceBox.y + 44);

  const pts = normalizePointsForCanvas(tracePairs, traceBox);
  if (pts.length >= 2) {
    // Halo du tracé
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isHunter ? 'rgba(0, 229, 255, 0.28)' : 'rgba(255, 42, 95, 0.28)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();

    // Trait net
    ctx.strokeStyle = accent;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.restore();

    // Départ & arrivée
    const [sx, sy] = pts[0];
    const [ex, ey] = pts[pts.length - 1];
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(ex, ey, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.stroke();
  } else if (pts.length === 1) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], 14, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 28px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText('Tracé GPS indisponible', cx, cy + 10);
  }

  // Statistiques clés (3 tuiles)
  const st = player.stats || {};
  const statsCards = [
    { label: 'DISTANCE', value: formatDistance(st.distanceM || player.distanceMeters || 0), color: '#00e5ff' },
    { label: 'VITESSE MAX', value: formatSpeed(st.topSpeedKmh), color: '#c084fc' },
    { label: 'FRÔLEMENTS', value: String(nearMissOf(player)), color: '#f59e0b' },
  ];
  const cardGap = 24;
  const cardW = (W - 168 - cardGap * 2) / 3;
  const cardY = 1236;
  const cardH = 210;

  statsCards.forEach((item, idx) => {
    const x = 84 + idx * (cardW + cardGap);
    drawRoundedRect(ctx, x, cardY, cardW, cardH, 26);
    ctx.fillStyle = 'rgba(21, 29, 54, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.32)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText(item.label, x + cardW / 2, cardY + 64);

    ctx.fillStyle = item.color;
    ctx.font = '800 42px "Orbitron", system-ui, sans-serif';
    ctx.fillText(item.value, x + cardW / 2, cardY + 144);
  });

  // Carte Award
  drawRoundedRect(ctx, 84, 1488, W - 168, 210, 28);
  ctx.fillStyle = 'rgba(30, 39, 66, 0.9)';
  ctx.fill();
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#c084fc';
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText('AWARD DE LA PARTIE', W / 2, 1546);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 46px "Orbitron", system-ui, sans-serif';
  ctx.fillText(awardTitle, W / 2, 1612);

  if (awardMetric) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 28px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(awardMetric, W / 2, 1662);
  }

  // Pied de carte
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillText('HUMAN TRACK  •  TRAQUE GPS GRANDEUR NATURE', W / 2, 1816);

  return canvas;
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const REPLAY_SPEEDS = [1, 2, 5, 10];

// players : joueurs de la partie, chacun avec `color`. hidden : Set de userId masqués sur la carte.
export default function EndStats({
  players = [],
  outcomeOf,
  tracesStatus,
  hidden = new Set(),
  onToggle,
  onSolo,
  onShowAll,
  onRetry,
  currentUserId = null,
  gameName = '',
  isGuest = false,
  onCreateAccount = null,
  traces = null,
  timedTraces = null,
  replayTimeMs: controlledReplayTimeMs = undefined,
  onReplayTimeChange = null,
  canRematch = false,
  onRematch = null,
  rematchPending = false,
}) {
  const resolveOutcome = outcomeOf || defaultOutcomeOf;
  const capturesByUser = useMemo(() => buildCapturesByUser(players), [players]);
  const ranked = useMemo(() => rankPlayers(players, capturesByUser), [players, capturesByUser]);
  const podium = ranked.slice(0, 3);
  const awards = useMemo(() => computeFunAwards(players, capturesByUser), [players, capturesByUser]);

  const [internalReplayMs, setInternalReplayMs] = useState(null);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(2);
  const [storyBusy, setStoryBusy] = useState(false);
  const [storyStatus, setStoryStatus] = useState('');

  const activeReplayMs = controlledReplayTimeMs !== undefined ? controlledReplayTimeMs : internalReplayMs;
  const setActiveReplayMs = (nextVal) => {
    if (onReplayTimeChange) onReplayTimeChange(nextVal);
    else setInternalReplayMs(nextVal);
  };

  const replayBounds = useMemo(() => {
    if (!Array.isArray(timedTraces) || timedTraces.length === 0) return null;
    let minT = Infinity;
    let maxT = -Infinity;
    for (const t of timedTraces) {
      for (const pt of t?.points || []) {
        if (!Number.isFinite(pt?.t)) continue;
        if (pt.t < minT) minT = pt.t;
        if (pt.t > maxT) maxT = pt.t;
      }
    }
    if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT <= minT) return null;
    return { minT, maxT };
  }, [timedTraces]);

  const activeReplayRef = useRef(activeReplayMs);
  activeReplayRef.current = activeReplayMs;
  const onReplayChangeRef = useRef(onReplayTimeChange);
  onReplayChangeRef.current = onReplayTimeChange;

  useEffect(() => {
    if (!replayPlaying || !replayBounds) return undefined;
    const { minT, maxT } = replayBounds;
    let lastTick = performance.now();
    const id = setInterval(() => {
      const nowPerf = performance.now();
      const dt = Math.min(500, Math.max(0, nowPerf - lastTick));
      lastTick = nowPerf;
      const cur = Number.isFinite(activeReplayRef.current) ? activeReplayRef.current : minT;
      const next = Math.min(maxT, cur + dt * replaySpeed);
      if (onReplayChangeRef.current) onReplayChangeRef.current(next);
      else setInternalReplayMs(next);
      if (next >= maxT) setReplayPlaying(false);
    }, 80);
    return () => clearInterval(id);
  }, [replayPlaying, replayBounds, replaySpeed]);

  useEffect(() => {
    if (!replayBounds) {
      setReplayPlaying(false);
    }
  }, [replayBounds]);

  const capturedCount = players.filter((p) => p.captured).length;
  const sumCaptures = [...capturesByUser.values()].reduce((acc, n) => acc + n, 0);
  const totalCaptures = Math.max(capturedCount, sumCaptures);
  const extractedCount = players.filter((p) => p.extracted).length;
  const survivorsCount = players.filter((p) => !p.eliminated).length;
  const eliminatedCount = players.filter((p) => p.eliminated).length;

  const me = useMemo(
    () => (currentUserId ? players.find((p) => p.userId === currentUserId) || null : null),
    [players, currentUserId]
  );

  function handleToggleReplayPlay() {
    if (!replayBounds) return;
    if (replayPlaying) {
      setReplayPlaying(false);
      return;
    }
    const startFrom =
      !Number.isFinite(activeReplayMs) || activeReplayMs >= replayBounds.maxT
        ? replayBounds.minT
        : activeReplayMs;
    setActiveReplayMs(startFrom);
    setReplayPlaying(true);
  }

  function handleResetReplay() {
    setReplayPlaying(false);
    setActiveReplayMs(null);
  }

  async function handleShareStory() {
    if (!me || storyBusy) return;
    setStoryBusy(true);
    setStoryStatus('');
    try {
      const sourceTraces = Array.isArray(timedTraces) && timedTraces.length > 0 ? timedTraces : traces || [];
      const myTraceEntry = sourceTraces.find((t) => t.userId === me.userId);
      const tracePairs = extractLatLngPairs(myTraceEntry);
      const myEarnedAward = awards.find((a) => a.player.userId === me.userId);
      const st = me.stats || {};
      const myCaptures = capturesByUser.get(me.userId) || 0;
      const fallbackAward = myEarnedAward
        ? { title: myEarnedAward.title, metric: myEarnedAward.metric }
        : !me.eliminated && !me.captured && me.gameRole === 'hunted'
          ? { title: 'Survivant', metric: me.extracted ? 'Extraction réussie' : 'A tenu jusqu’au bout' }
          : myCaptures > 0
            ? { title: 'Traqueur', metric: `${myCaptures} capture${myCaptures > 1 ? 's' : ''}` }
            : (st.topSpeedKmh || 0) >= 12
              ? { title: 'Sprinter', metric: `Pointe à ${formatSpeed(st.topSpeedKmh)}` }
              : { title: 'Finisher', metric: `${formatDistance(st.distanceM || me.distanceMeters || 0)} parcourus` };

      const canvas = renderStoryCanvas({
        player: me,
        gameName,
        outcome: resolvePlayerOutcome(me, resolveOutcome),
        awardTitle: fallbackAward.title,
        awardMetric: fallbackAward.metric,
        tracePairs,
      });
      if (!canvas) throw new Error('Canvas indisponible');
      const blob = await canvasToPngBlob(canvas);
      if (!blob) throw new Error('Export PNG impossible');

      const fileName = 'human-track-story.png';
      const pngFile = new File([blob], fileName, { type: 'image/png' });
      const canNativeShare =
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: [pngFile] }));

      if (canNativeShare) {
        try {
          await navigator.share({ files: [pngFile], title: 'Human Track' });
          setStoryStatus('Résumé partagé !');
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
          // Repli vers le téléchargement PNG si le partage natif échoue
        }
      }
      downloadBlob(blob, fileName);
      setStoryStatus('Image Story (1080×1920) téléchargée !');
    } catch {
      setStoryStatus('Impossible de générer la Story.');
    } finally {
      setStoryBusy(false);
    }
  }

  const sliderValue = replayBounds
    ? Number.isFinite(activeReplayMs)
      ? Math.min(replayBounds.maxT, Math.max(replayBounds.minT, activeReplayMs))
      : replayBounds.minT
    : 0;

  return (
    <div className="space-y-4">
      {/* Conversion invité post-match */}
      {isGuest && (
        <div className="card-sub border-cyan/50 bg-cyan/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-cyan shrink-0" />
              <span>Sauvegarde ta course et tes stats</span>
            </p>
            <p className="text-xs text-muted">
              Crée ton compte pour garder ton historique, tes records et tes prochains podiums.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onCreateAccount) onCreateAccount();
              else if (typeof window !== 'undefined') window.location.assign('/inscription');
            }}
            className="btn-cyber btn-primary min-h-[44px] px-4 text-xs shrink-0"
          >
            Créer mon compte
          </button>
        </div>
      )}

      {/* Actions rapides post-match : Story 9:16 + Revanche */}
      {(me || (canRematch && onRematch)) && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {me && (
              <button
                type="button"
                onClick={handleShareStory}
                disabled={storyBusy}
                className="btn-cyber btn-primary flex-1 min-w-[200px] min-h-[46px] px-4 text-xs"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>{storyBusy ? 'Génération Story…' : 'Partager mon résumé (Story)'}</span>
              </button>
            )}
            {canRematch && onRematch && (
              <button
                type="button"
                onClick={onRematch}
                disabled={rematchPending}
                className="btn-cyber btn-admin flex-1 min-w-[200px] min-h-[46px] px-4 text-xs"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>{rematchPending ? 'Création du salon…' : 'Revanche avec ce groupe'}</span>
              </button>
            )}
          </div>
          {storyStatus && <p className="text-[11px] text-cyan font-tech">{storyStatus}</p>}
        </div>
      )}

      {/* Lecteur Replay Timelapse */}
      {replayBounds && (
        <div className="card-sub p-3.5 space-y-2.5 border-cyan/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="hud-label text-cyan flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" />
              Replay Timelapse
            </p>
            <span className="font-tech text-xs text-ink">
              {formatReplayClock(sliderValue)} • {formatDuration(sliderValue - replayBounds.minT)} /{' '}
              {formatDuration(replayBounds.maxT - replayBounds.minT)}
            </span>
          </div>

          <input
            type="range"
            aria-label="Curseur temporel du replay"
            min={replayBounds.minT}
            max={replayBounds.maxT}
            step={Math.max(100, Math.round((replayBounds.maxT - replayBounds.minT) / 500))}
            value={sliderValue}
            onChange={(e) => {
              setReplayPlaying(false);
              setActiveReplayMs(Number(e.target.value));
            }}
            className="w-full accent-[var(--cyan)] cursor-pointer"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleReplayPlay}
                className="btn-cyber btn-primary min-h-[40px] px-3 text-xs"
              >
                {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{replayPlaying ? 'Pause' : Number.isFinite(activeReplayMs) ? 'Reprendre' : 'Lire'}</span>
              </button>
              {Number.isFinite(activeReplayMs) && (
                <button
                  type="button"
                  onClick={handleResetReplay}
                  className="btn-cyber btn-ghost min-h-[40px] px-3 text-xs"
                  title="Revenir aux tracés complets"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Tracé complet</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1" role="group" aria-label="Vitesse du replay">
              {REPLAY_SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  aria-pressed={replaySpeed === spd}
                  onClick={() => setReplaySpeed(spd)}
                  className={`btn-cyber min-h-[36px] px-2.5 text-[11px] font-tech ${
                    replaySpeed === spd ? 'btn-admin' : 'btn-ghost'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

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

      {/* Awards fun */}
      {awards.length > 0 && (
        <div className="space-y-2.5">
          <p className="hud-label text-violet flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-cyan" />
            Awards de la partie
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {awards.map((a) => {
              const Icon = AWARD_ICON[a.id] || Award;
              const toneCls = AWARD_TONE_CLASS[a.tone] || AWARD_TONE_CLASS.cyan;
              return (
                <div key={a.id} className={`card-sub p-3 border space-y-1 ${toneCls.border}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-display font-bold flex items-center gap-1.5 ${toneCls.text}`}>
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {a.title}
                    </span>
                    <span className="font-tech text-[11px] text-muted">{a.metric}</span>
                  </div>
                  <p className="text-xs font-semibold text-ink truncate flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: a.player.color }} />
                    <span className="truncate">{playerDisplayName(a.player)}</span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                  <td className="py-2 px-2 font-tech">{nearMissOf(p)}</td>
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
