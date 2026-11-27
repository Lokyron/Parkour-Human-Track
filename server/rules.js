// Règles de jeu pures (sans I/O) : réglages, zone qui rétrécit, points aléatoires,
// sorties de zone et conditions de victoire.
import crypto from 'node:crypto';
import { haversineMeters } from './store.js';

// Règle provisoire quand le temps est écoulé sans extraction : personne ne gagne.
// Valeurs possibles : 'draw' (personne), 'hunted' (les chassés encore en jeu gagnent), 'hunters'.
export const TIMEOUT_RULE = process.env.TIMEOUT_RULE || 'draw';

export const LIVES = 2;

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
  reunionMode: 'random', // 'random' | 'manual'
};

const LIMITS = {
  durationSeconds: [60, 6 * 3600],
  pingIntervalSeconds: [15, 3600],
  nearMissRadiusMeters: [10, 1000],
  huntedCount: [1, 50],
  zoneToleranceMeters: [0, 500],
  pointToleranceMeters: [3, 500],
  rallySeconds: [0, 3600],
  shrinkSteps: [0, 10],
  finalRadiusMeters: [10, 20000],
  shrinkSeconds: [10, 3600],
  holdSeconds: [0, 3600],
  extractionLeadSeconds: [30, 3600],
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
  if (patch.reunionMode === 'random' || patch.reunionMode === 'manual') out.reunionMode = patch.reunionMode;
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

// Zone à l'instant t. Après le ralliement : plateau, rétrécissement progressif vers le
// palier suivant, plateau, etc., jusqu'au rayon final.
export function zoneAt(game, t = Date.now()) {
  const z = game.zone;
  if (!z) return null;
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
  if (t < cursor) {
    return { ...base, radiusMeters: R0, phase: 'hold', nextRadiusMeters: radiusOf(1), nextChangeAt: cursor + s.holdSeconds * 1000 };
  }
  for (let i = 0; i < steps; i++) {
    const holdEnd = cursor + s.holdSeconds * 1000;
    if (t < holdEnd) {
      return { ...base, radiusMeters: radiusOf(i), phase: 'hold', nextRadiusMeters: radiusOf(i + 1), nextChangeAt: holdEnd };
    }
    const shrinkEnd = holdEnd + s.shrinkSeconds * 1000;
    if (t < shrinkEnd) {
      const f = (t - holdEnd) / (shrinkEnd - holdEnd);
      const r = radiusOf(i) + (radiusOf(i + 1) - radiusOf(i)) * f;
      return { ...base, radiusMeters: r, phase: 'shrink', nextRadiusMeters: radiusOf(i + 1), nextChangeAt: shrinkEnd };
    }
    cursor = shrinkEnd;
  }
  return { ...base, radiusMeters: Rf, phase: 'final', nextRadiusMeters: null, nextChangeAt: null };
}

export function isRallyPhase(game, t = Date.now()) {
  return game.status === 'running' && game.huntStartsAt && t < game.huntStartsAt;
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
}

// Sortie de zone : 1re = alerte, 2e = une vie perdue, 3e = éliminé (avec 2 vies).
// Hystérésis : on sort au-delà de rayon + tolérance, on rentre en revenant sous le rayon.
// Renvoie l'évènement déclenché ('warning' | 'life' | 'eliminated') ou null.
export function applyZoneRule(game, p, t = Date.now()) {
  if (game.status !== 'running' || !isInPlay(p) || !p.livePos) return null;
  const zone = zoneAt(game, t);
  if (!zone) {
    p.outOfZone = false;
    return null;
  }
  const tol = game.settings?.zoneToleranceMeters ?? DEFAULT_SETTINGS.zoneToleranceMeters;
  const d = haversineMeters(zone.centerLat, zone.centerLng, p.livePos.lat, p.livePos.lng);
  p.distanceToZoneEdgeMeters = Math.round(d - zone.radiusMeters);

  if (!p.outOfZone && d > zone.radiusMeters + tol) {
    p.outOfZone = true;
    p.outOfZoneCount = (p.outOfZoneCount || 0) + 1;
    p.lastZoneEventAt = t;
    if (p.outOfZoneCount === 1) {
      p.lastZoneEvent = 'warning';
    } else {
      p.lives = Math.max(0, LIVES - (p.outOfZoneCount - 1));
      if (p.lives <= 0) {
        p.lastZoneEvent = 'eliminated';
        eliminate(p, 'zone', t);
      } else {
        p.lastZoneEvent = 'life';
      }
    }
    return p.lastZoneEvent;
  }
  if (p.outOfZone && d <= zone.radiusMeters) {
    p.outOfZone = false;
  }
  return null;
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
  const hunted = Object.values(game.players).filter((p) => p.gameRole === 'hunted');
  if (hunted.length === 0) return null;
  const extracted = hunted.filter((p) => p.extracted);
  const stillIn = hunted.filter(isInPlay);

  if (stillIn.length === 0) {
    if (extracted.length > 0) {
      return {
        winner: 'hunted',
        reason: `${extracted.map((p) => p.firstName).join(', ')} ${extracted.length > 1 ? 'ont' : 'a'} rejoint le point d'extraction !`,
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
