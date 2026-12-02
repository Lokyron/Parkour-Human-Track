// Règles de jeu pures (sans I/O) : réglages, zone qui rétrécit, points aléatoires,
// sorties de zone et conditions de victoire.
import crypto from 'node:crypto';
import { haversineMeters } from './store.js';

// Règle quand le temps est écoulé sans extraction : les chassés encore en jeu gagnent.
// Valeurs possibles : 'draw' (personne), 'hunted' (les chassés encore en jeu gagnent), 'hunters'.
export const TIMEOUT_RULE = process.env.TIMEOUT_RULE || 'hunted';

export const LIVES = 2;

// Nombre minimum de joueurs connectés pour lancer une partie. En dessous, une chasse
// à l'homme n'a pas de sens : il faut au moins un chassé et deux chasseurs.
export const MIN_PLAYERS = 3;

export const BOOST_CATALOG = {
  ghost: { kind: 'ghost', category: 'bonus', role: 'hunted', label: 'Brouilleur', desc: 'Annule ton prochain ping GPS.' },
  decoy: { kind: 'decoy', category: 'bonus', role: 'hunted', label: 'Leurre', desc: 'Pose un faux ping de chassé ici pendant 60 s.' },
  radar_reverse: { kind: 'radar_reverse', category: 'bonus', role: 'hunted', label: '6e Sens', desc: 'Révèle les chasseurs en direct pendant 15 s.' },
  zone_shield: { kind: 'zone_shield', category: 'bonus', role: 'hunted', label: 'Passe-muraille', desc: 'Gèle ton chrono hors-zone pendant 45 s.' },
  quick_scan: { kind: 'quick_scan', category: 'bonus', role: 'hunter', label: 'Scan Rapide', desc: 'Déclenche un ping immédiat sur les chassés.' },
  compass: { kind: 'compass', category: 'bonus', role: 'hunter', label: 'Piste Chaude', desc: 'Indique distance et cap du chassé le plus proche (20 s).' },
  spotlight: { kind: 'spotlight', category: 'malus', role: 'any', label: 'Balise Active', desc: 'Révèle ta position GPS en direct pendant 25 s.' },
  blackout: { kind: 'blackout', category: 'malus', role: 'any', label: 'Blackout Radar', desc: 'Masque la carte et les pings pendant 20 s.' },
  siren: { kind: 'siren', category: 'malus', role: 'any', label: 'Sirène', desc: 'Fait sonner une alerte sonore sur ton téléphone (10 s).' },
};

export const DEFAULT_SETTINGS = {
  durationSeconds: 1800,
  pingIntervalSeconds: 180,
  nearMissRadiusMeters: 50,
  huntedCount: 1,
  organizerPlays: true,
  zoneToleranceMeters: 20,
  pointToleranceMeters: 25,
  rallySeconds: 180,
  shrinkSteps: 3,
  finalRadiusMeters: 100,
  shrinkSeconds: 120,
  holdSeconds: 300,
  extractionEnabled: true,
  extractionLeadSeconds: 300,
  gameMode: 'classic', // 'classic' | 'zombie'
  rallyMode: 'shared', // 'shared' | 'individual'
  reunionMode: 'random', // 'random' | 'manual' | 'gm'
  spectatorEnabled: false,
  boostsEnabled: false,
  boostDropCount: 4,
  autoRevealStats: false,
  enableComms: false,
};

const LIMITS = {
  durationSeconds: [60, 6 * 3600],
  pingIntervalSeconds: [15, 3600],
  nearMissRadiusMeters: [2, 1000],
  huntedCount: [1, 50],
  zoneToleranceMeters: [0, 500],
  pointToleranceMeters: [3, 500],
  rallySeconds: [0, 3600],
  shrinkSteps: [0, 10],
  finalRadiusMeters: [10, 20000],
  shrinkSeconds: [10, 3600],
  holdSeconds: [0, 3600],
  extractionLeadSeconds: [30, 3600],
  boostDropCount: [0, 20],
};

// Valide et fusionne des réglages partiels dans les réglages existants.
export function mergeSettings(current, patch = {}) {
  const out = { ...DEFAULT_SETTINGS, ...(current || {}) };
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    if (patch[key] === undefined) continue;
    const n = Number(patch[key]);
    if (Number.isFinite(n)) out[key] = Math.round(Math.min(max, Math.max(min, n)));
  }
  if (typeof patch.organizerPlays === 'boolean') out.organizerPlays = patch.organizerPlays;
  if (typeof patch.extractionEnabled === 'boolean') out.extractionEnabled = patch.extractionEnabled;
  if (typeof patch.spectatorEnabled === 'boolean') out.spectatorEnabled = patch.spectatorEnabled;
  if (typeof patch.boostsEnabled === 'boolean') out.boostsEnabled = patch.boostsEnabled;
  if (typeof patch.autoRevealStats === 'boolean') out.autoRevealStats = patch.autoRevealStats;
  if (typeof patch.enableComms === 'boolean') out.enableComms = patch.enableComms;
  if (patch.gameMode === 'classic' || patch.gameMode === 'zombie') out.gameMode = patch.gameMode;
  if (patch.rallyMode === 'shared' || patch.rallyMode === 'individual') out.rallyMode = patch.rallyMode;
  else if (patch.rallyMode === 'common') out.rallyMode = 'shared';
  else if (patch.rallyMode === 'separate') out.rallyMode = 'individual';
  if (patch.reunionMode === 'random' || patch.reunionMode === 'manual' || patch.reunionMode === 'gm') {
    out.reunionMode = patch.reunionMode;
  }
  return out;
}

export function randomCode(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[crypto.randomInt(0, chars.length)];
  return s;
}

// Point aléatoire uniforme dans un disque (rayon en mètres).
export function randomPointInCircle(centerLat, centerLng, radiusMeters) {
  const r = radiusMeters * Math.sqrt(crypto.randomInt(0, 1_000_000) / 1_000_000);
  const theta = (crypto.randomInt(0, 1_000_000) / 1_000_000) * 2 * Math.PI;
  const dLat = (r * Math.cos(theta)) / 111_320;
  const dLng = (r * Math.sin(theta)) / (111_320 * Math.cos((centerLat * Math.PI) / 180));
  return { lat: centerLat + dLat, lng: centerLng + dLng };
}

// Tire count points aléatoires dans radiusMeters * 0.75 en maximisant leur distance minimale (best-of-k).
export function spreadRandomPointsInCircle(centerLat, centerLng, radiusMeters, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) return [];
  const effectiveRadius = Math.max(0, Number(radiusMeters) || 0) * 0.75;
  const points = [randomPointInCircle(centerLat, centerLng, effectiveRadius)];
  const k = 30;
  for (let i = 1; i < n; i++) {
    let bestPoint = null;
    let bestMinDist = -1;
    for (let j = 0; j < k; j++) {
      const candidate = randomPointInCircle(centerLat, centerLng, effectiveRadius);
      let minDist = Infinity;
      for (const existing of points) {
        const d = haversineMeters(candidate.lat, candidate.lng, existing.lat, existing.lng);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestPoint = candidate;
      }
    }
    points.push(bestPoint);
  }
  return points;
}

// Zone à l'instant t. Après le ralliement : plateau, rétrécissement progressif vers le
// palier suivant, plateau, etc., jusqu'au rayon final.
export function zoneAt(game, t = Date.now()) {
  const z = game.zone;
  if (!z) return null;
  const effectiveT = game.paused && Number.isFinite(game.pausedAt) ? Math.min(t, game.pausedAt) : t;
  const s = game.settings || DEFAULT_SETTINGS;
  const base = { centerLat: z.centerLat, centerLng: z.centerLng };
  const R0 = z.radiusMeters;
  const Rf = Math.min(s.finalRadiusMeters, R0);
  const steps = s.shrinkSteps;

  if (game.status !== 'running' || !game.huntStartsAt || steps === 0 || Rf >= R0) {
    return { ...base, radiusMeters: R0, phase: 'static', nextRadiusMeters: null, nextChangeAt: null };
  }

  const radiusOf = (i) => R0 - ((R0 - Rf) * i) / steps;
  let cursor = game.huntStartsAt;
  if (effectiveT < cursor) {
    return { ...base, radiusMeters: R0, phase: 'hold', nextRadiusMeters: radiusOf(1), nextChangeAt: cursor + s.holdSeconds * 1000 };
  }
  for (let i = 0; i < steps; i++) {
    const holdEnd = cursor + s.holdSeconds * 1000;
    if (effectiveT < holdEnd) {
      return { ...base, radiusMeters: radiusOf(i), phase: 'hold', nextRadiusMeters: radiusOf(i + 1), nextChangeAt: holdEnd };
    }
    const shrinkEnd = holdEnd + s.shrinkSeconds * 1000;
    if (effectiveT < shrinkEnd) {
      const f = (effectiveT - holdEnd) / (shrinkEnd - holdEnd);
      const r = radiusOf(i) + (radiusOf(i + 1) - radiusOf(i)) * f;
      return { ...base, radiusMeters: r, phase: 'shrink', nextRadiusMeters: radiusOf(i + 1), nextChangeAt: shrinkEnd };
    }
    cursor = shrinkEnd;
  }
  return { ...base, radiusMeters: Rf, phase: 'final', nextRadiusMeters: null, nextChangeAt: null };
}

export function isRallyPhase(game, t = Date.now()) {
  const effectiveT = game.paused && Number.isFinite(game.pausedAt) ? Math.min(t, game.pausedAt) : t;
  return Boolean(game.status === 'running' && game.huntStartsAt && effectiveT < game.huntStartsAt);
}

export function isInPlay(p) {
  return !p.eliminated && !p.extracted;
}

export function eliminate(p, reason, t = Date.now(), by = null) {
  if (p.eliminated) return;
  p.eliminated = true;
  p.eliminationReason = reason; // 'capture' | 'zone' | 'organizer'
  p.eliminatedAt = t;
  p.captured = reason === 'capture';
  p.capturedAt = reason === 'capture' ? t : p.capturedAt || null;
  p.capturedBy = by;
  clearZoneTier(p);
}

// Paliers de sortie de zone : durée du chrono à chaque palier (le palier ne redescend jamais).
export const ZONE_DURATIONS = { 1: 45_000, 2: 30_000, 3: 20_000 };
// Sans position depuis ce délai, l'escalade est gelée (tunnel, PWA en arrière-plan sur iPhone).
// Doit rester **plus court que le plus court des paliers** (20 s au palier 3) : sinon un joueur
// qui perd le signal alors qu'il est déjà au palier 2 ou 3 serait éliminé sur une position
// périmée, avant même que le gel s'applique. Le client émet toutes les 5 s : 15 s, c'est trois
// échantillons manqués.
export const ZONE_FREEZE_AFTER_MS = 15_000;

// Statistiques de fin de partie, à zéro.
export function newStats() {
  return {
    distanceM: 0,
    movingMs: 0,
    stillMs: 0,
    outOfZoneMs: 0,
    longestStillMs: 0,
    maxDistFromCenterM: 0,
    finalSprintM: 0,
    topSpeedKmh: 0,
  };
}

// Précision GPS maximale acceptée pour déclencher une entrée en hors-zone (mètres).
export const MAX_ZONE_ENTRY_ACCURACY_M = 25;

// Champs de suivi d'un joueur (tracé, détresse, paliers de zone).
export function newTrackingState() {
  return {
    _trace: [],
    traceCount: 0,
    lastSeenAt: 0,
    atReunion: false,
    help: null,
    techPause: null,
    paused: false,
    zoneTier: 0,
    zoneDeadlineAt: null,
    zoneRemainingMs: null,
    zoneFrozen: false,
    inventory: [],
    activeEffects: {},
    stats: newStats(),
  };
}

// Remet à zéro le palier (élimination, extraction).
export function clearZoneTier(p) {
  p.zoneTier = 0;
  p.zoneDeadlineAt = null;
  p.zoneRemainingMs = null;
  p.zoneFrozen = false;
}

function freezeZoneTick(p, now, last, events) {
  if (p.outOfZone && p.zoneTier > 0 && p.zoneDeadlineAt) {
    p.zoneDeadlineAt += now - last;
    if (!p.zoneFrozen) {
      p.zoneFrozen = true;
      events.push('tier');
    }
  }
}

// Machine à paliers de sortie de zone, appelée chaque seconde par joueur.
// Hystérésis : on sort au-delà de rayon + tolérance, on rentre en revenant sous le rayon.
// Renvoie la liste des évènements : 'tier' | 'safe' | 'eliminated'.
export function tickZone(game, p, now = Date.now()) {
  const events = [];
  const last = p._zoneTickAt ?? now;
  p._zoneTickAt = now;
  if (game.status !== 'running' || !isInPlay(p) || !p.livePos) return events;
  // Pause globale GM ou détresse individuelle : chronos de zone gelés (aucun avancement).
  if (game.paused || p.paused) return events;
  const zone = zoneAt(game, now);
  if (!zone) {
    p.outOfZone = false;
    return events;
  }

  // Gel faute de position fraîche : le palier reste acquis, le chrono n'avance plus.
  if (now - (p.lastSeenAt || 0) > ZONE_FREEZE_AFTER_MS) {
    freezeZoneTick(p, now, last, events);
    return events;
  }

  const tol = game.settings?.zoneToleranceMeters ?? DEFAULT_SETTINGS.zoneToleranceMeters;
  const d = haversineMeters(zone.centerLat, zone.centerLng, p.livePos.lat, p.livePos.lng);
  p.distanceToZoneEdgeMeters = Math.round(d - zone.radiusMeters);

  // Bouclier Passe-muraille : gèle la sortie de zone (retour en zone autorisé, pas d'escalade ni perte de vie).
  if (p.activeEffects?.zoneShieldUntil > now) {
    if (p.outOfZone && d <= zone.radiusMeters) {
      p.outOfZone = false;
      p.zoneFrozen = false;
      if (p.zoneTier > 0) {
        p.zoneDeadlineAt = null;
        events.push('safe');
      }
      return events;
    }
    freezeZoneTick(p, now, last, events);
    return events;
  }

  if (p.zoneFrozen) {
    p.zoneFrozen = false;
    if (p.zoneTier > 0 && p.zoneDeadlineAt) events.push('tier');
  }
  if (!p.stats) p.stats = newStats();

  if (!p.outOfZone && d > zone.radiusMeters + tol) {
    // Ignorer les sauts GPS imprécis (> 25 m) pour éviter de fausses pénalités entre immeubles.
    if (Number.isFinite(p.livePos?.accuracy) && p.livePos.accuracy > MAX_ZONE_ENTRY_ACCURACY_M) {
      return events;
    }
    p.outOfZone = true;
    p.outOfZoneCount = (p.outOfZoneCount || 0) + 1;
    if (!p.zoneTier) p.zoneTier = 1;
    p.zoneDeadlineAt = now + ZONE_DURATIONS[p.zoneTier];
    events.push('tier');
    return events;
  }
  if (p.outOfZone && d <= zone.radiusMeters) {
    p.outOfZone = false;
    if (p.zoneTier > 0) {
      p.zoneDeadlineAt = null;
      events.push('safe');
    }
    return events;
  }
  if (!p.outOfZone) return events;

  // Toujours dehors.
  p.stats.outOfZoneMs += Math.min(now - last, 5000);
  if (!p.zoneTier) {
    p.zoneTier = 1;
    p.zoneDeadlineAt = now + ZONE_DURATIONS[1];
    events.push('tier');
  } else if (!p.zoneDeadlineAt) {
    // Chrono suspendu (redémarrage, fin de pause) : rechargé à plein.
    p.zoneDeadlineAt = now + ZONE_DURATIONS[p.zoneTier];
    events.push('tier');
  } else if (now >= p.zoneDeadlineAt) {
    if (p.zoneTier === 1) {
      p.zoneTier = 2;
      p.lives = Math.max(0, (p.lives ?? LIVES) - 1);
      p.zoneDeadlineAt = now + ZONE_DURATIONS[2];
      if (p.lives <= 0) {
        eliminate(p, 'zone', now);
        events.push('eliminated');
      } else {
        events.push('tier');
      }
    } else if (p.zoneTier === 2) {
      p.zoneTier = 3;
      p.zoneDeadlineAt = now + ZONE_DURATIONS[3];
      events.push('tier');
    } else {
      eliminate(p, 'zone', now);
      events.push('eliminated');
    }
  }
  return events;
}

// Mise en détresse / levée : l'appelant gère l'état, ceci ne fait que le chrono de zone.
// Le temps restant est mémorisé à la pause et restitué tel quel à la levée (jamais rechargé à plein).
export function setPaused(p, paused, now = Date.now()) {
  if (paused) {
    if (!p.paused && p.zoneDeadlineAt) p.zoneRemainingMs = Math.max(0, p.zoneDeadlineAt - now);
    p.zoneDeadlineAt = null;
  } else if (p.paused && p.zoneRemainingMs != null) {
    if (p.outOfZone && p.zoneTier > 0) p.zoneDeadlineAt = now + p.zoneRemainingMs;
    p.zoneRemainingMs = null;
  }
  p.paused = paused;
  p.zoneFrozen = false;
}

const POINT_MIN_INTERVAL_MS = 4500;
const STILL_THRESHOLD_M = 5;
const MAX_STATS_GAP_MS = 60_000; // au-delà : trou de signal, on n'attribue pas le temps à immobile/mouvement

// Enregistre une position dans le tracé et les statistiques (indépendant de l'état de la partie).
// Renvoie le point retenu, ou null s'il est trop proche du précédent dans le temps.
export function recordTrackPoint(game, p, pos, now = Date.now(), inFinalSprint = false) {
  if (!p._trace) p._trace = [];
  if (!p.stats) p.stats = newStats();
  const prev = p._trace[p._trace.length - 1] || null;
  if (prev && now - prev.t < POINT_MIN_INTERVAL_MS) return null;
  const point = { t: now, lat: pos.lat, lng: pos.lng };
  const st = p.stats;

  if (game.zone) {
    const c = haversineMeters(game.zone.centerLat, game.zone.centerLng, pos.lat, pos.lng);
    st.maxDistFromCenterM = Math.max(st.maxDistFromCenterM, Math.round(c));
  }
  if (prev) {
    const dt = now - prev.t;
    const d = haversineMeters(prev.lat, prev.lng, pos.lat, pos.lng);
    if (dt <= MAX_STATS_GAP_MS) {
      if (d < STILL_THRESHOLD_M) {
        st.stillMs += dt;
        p._stillRunMs = (p._stillRunMs || 0) + dt;
        st.longestStillMs = Math.max(st.longestStillMs, p._stillRunMs);
      } else {
        p._stillRunMs = 0;
        st.movingMs += dt;
        st.distanceM += d;
        if (inFinalSprint) st.finalSprintM += d;
      }
      st.topSpeedKmh = Math.max(st.topSpeedKmh, Math.min(45, (d / dt) * 3.6));
    }
  }
  p._trace.push(point);
  p.traceCount = (p.traceCount || 0) + 1;
  return point;
}

export function isNear(pos, point, tolerance) {
  if (!pos || !point) return false;
  return haversineMeters(pos.lat, pos.lng, point.lat, point.lng) <= tolerance;
}

export function distanceTo(pos, point) {
  if (!pos || !point) return null;
  return Math.round(haversineMeters(pos.lat, pos.lng, point.lat, point.lng));
}

// Conditions de fin. Renvoie null si la partie continue, sinon { winner, reason }.
export function evaluateEnd(game, t = Date.now()) {
  if (game.paused) return null;
  const players = Object.values(game.players || {});
  const hunted = players.filter((p) => p.gameRole === 'hunted');
  const extracted = players.filter((p) => p.extracted);
  if (hunted.length === 0) {
    if (game.status === 'running') {
      if (extracted.length > 0) {
        return {
          winner: 'hunted',
          reason: `${extracted.map((p) => p.firstName).join(', ')} ${extracted.length > 1 ? 'ont' : 'a'} rejoint le point d'extraction !`,
        };
      }
      return { winner: 'hunters', reason: 'Tous les chassés ont été attrapés' };
    }
    return null;
  }
  // Un chassé en détresse est sorti du jeu : il ne compte plus parmi ceux encore en jeu.
  const stillIn = hunted.filter((p) => isInPlay(p) && !p.paused);

  if (stillIn.length === 0) {
    if (extracted.length > 0) {
      return {
        winner: 'hunted',
        reason: `${extracted.map((p) => p.firstName).join(', ')} ${extracted.length > 1 ? 'ont' : 'a'} rejoint le point d'extraction !`,
      };
    }
    // Un chassé qui a appelé à l'aide est sorti du jeu sans avoir été pris : le dire,
    // plutôt que d'annoncer une capture qui n'a pas eu lieu.
    const inDistress = hunted.filter((p) => p.paused && !p.captured && !p.eliminated);
    if (inDistress.length > 0) {
      return {
        winner: 'hunters',
        reason: `Partie interrompue : ${inDistress.map((p) => p.firstName).join(', ')} ${inDistress.length > 1 ? 'ont' : 'a'} demandé de l'aide.`,
      };
    }
    return { winner: 'hunters', reason: 'Tous les chassés ont été attrapés ou éliminés !' };
  }

  if (game.endsAt && t >= game.endsAt) {
    if (extracted.length > 0) {
      return {
        winner: 'hunted',
        reason: `Temps écoulé. ${extracted.map((p) => p.firstName).join(', ')} ${extracted.length > 1 ? 'ont' : 'a'} été extrait(s).`,
      };
    }
    if (TIMEOUT_RULE === 'hunted') return { winner: 'hunted', reason: 'Temps écoulé : les chassés encore en jeu ont survécu.' };
    if (TIMEOUT_RULE === 'hunters') return { winner: 'hunters', reason: 'Temps écoulé : aucun chassé n’a été extrait.' };
    return { winner: 'none', reason: 'Temps écoulé sans extraction : personne ne gagne (règle provisoire).' };
  }
  return null;
}
