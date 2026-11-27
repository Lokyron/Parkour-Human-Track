// Tracés GPS : ajout en fichier JSONL par partie, hors de data.json (voir docs/decisions/0001-traces-hors-data-json.md).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';

const TRACES_DIR = path.join(DATA_DIR, 'traces');
const RETENTION_MS = 365 * 24 * 3600 * 1000;
const GAME_ID_RE = /^[A-Z0-9]{1,16}$/; // l'id vient d'un paramètre d'URL : pas de traversée de dossier

const MAX_PENDING_PER_GAME = 5000; // plafond mémoire si le disque refuse les écritures

const pending = new Map(); // gameId -> lignes JSONL en attente

function fileOf(gameId) {
  if (!GAME_ID_RE.test(gameId)) return null;
  return path.join(TRACES_DIR, `${gameId}.jsonl`);
}

// Met un point en file d'attente ; il est écrit au prochain flushTraces().
export function appendTracePoint(gameId, userId, point) {
  if (!fileOf(gameId)) return;
  const line = JSON.stringify({ u: userId, t: point.t, lat: point.lat, lng: point.lng });
  const lines = pending.get(gameId);
  if (lines) lines.push(line);
  else pending.set(gameId, [line]);
  capPending(gameId);
}

// Jette les points les plus anciens au-delà du plafond, en le journalisant.
function capPending(gameId) {
  const lines = pending.get(gameId);
  if (!lines || lines.length <= MAX_PENDING_PER_GAME) return;
  const dropped = lines.length - MAX_PENDING_PER_GAME;
  lines.splice(0, dropped);
  console.error(`Tracé ${gameId} : ${dropped} point(s) ancien(s) abandonné(s) (écriture impossible).`);
}

// Écrit en ajout les points en attente (un seul appendFileSync par partie).
export function flushTraces(gameId = null) {
  const ids = gameId ? [gameId] : [...pending.keys()];
  for (const id of ids) {
    const lines = pending.get(id);
    const file = fileOf(id);
    if (!lines || !lines.length || !file) continue;
    pending.delete(id);
    try {
      fs.mkdirSync(TRACES_DIR, { recursive: true });
      // Le \n initial isole le lot d'une éventuelle ligne partielle laissée par une écriture interrompue.
      fs.appendFileSync(file, `\n${lines.join('\n')}\n`, 'utf-8');
    } catch (err) {
      console.error(`Erreur écriture tracé ${id}:`, err);
      // On remet les lignes en attente pour retenter au prochain lot (plafonné).
      pending.set(id, [...lines, ...(pending.get(id) || [])]);
      capPending(id);
    }
  }
}

function parseTraces(raw) {
  const byUser = {};
  const seen = new Set(); // (userId, t) : une écriture partielle puis rejouée ne doit pas dupliquer de point
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      const o = JSON.parse(line);
      if (typeof o.u !== 'string' || !Number.isFinite(o.t) || !Number.isFinite(o.lat) || !Number.isFinite(o.lng)) continue;
      const key = `${o.u}\u0000${o.t}`;
      if (seen.has(key)) continue;
      seen.add(key);
      (byUser[o.u] ||= []).push({ t: o.t, lat: o.lat, lng: o.lng });
    } catch {
      // Ligne tronquée (arrêt brutal pendant l'écriture) : ignorée.
    }
  }
  return byUser;
}

// Relit les tracés d'une partie : { userId: [{ t, lat, lng }] }.
export async function readTraces(gameId) {
  flushTraces(gameId);
  const file = fileOf(gameId);
  if (!file) return {};
  try {
    return parseTraces(await fs.promises.readFile(file, 'utf-8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

// Version synchrone, pour recharger en mémoire les parties en cours au démarrage.
export function readTracesSync(gameId) {
  flushTraces(gameId);
  const file = fileOf(gameId);
  if (!file) return {};
  try {
    return parseTraces(fs.readFileSync(file, 'utf-8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

// Conservation un an : supprime les fichiers des parties terminées depuis plus de 365 jours.
// Les statistiques chiffrées restent dans data.json.
export function purgeOldTraces(games, now = Date.now()) {
  let removed = 0;
  for (const game of Object.values(games)) {
    if (game.status !== 'finished') continue;
    const endedAt = game.finishedAt || game.endsAt || game.createdAt || 0;
    if (!endedAt || now - endedAt <= RETENTION_MS) continue;
    const file = fileOf(game.id);
    if (!file) continue;
    try {
      fs.unlinkSync(file);
      removed++;
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`Erreur suppression tracé ${game.id}:`, err);
    }
  }
  // Fichiers orphelins (partie retirée du store) : purge sur la date de dernière modification.
  let names = [];
  try {
    names = fs.readdirSync(TRACES_DIR);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('Erreur lecture du dossier des tracés:', err);
  }
  for (const name of names) {
    const m = /^([A-Z0-9]{1,16})\.jsonl$/.exec(name);
    if (!m || games[m[1]]) continue;
    const file = path.join(TRACES_DIR, name);
    try {
      if (now - fs.statSync(file).mtimeMs <= RETENTION_MS) continue;
      fs.unlinkSync(file);
      removed++;
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`Erreur suppression tracé orphelin ${name}:`, err);
    }
  }
  return removed;
}

// Suppression explicite du tracé d'une partie, quand l'organisateur supprime la partie.
// C'est son droit sur ses propres données : la conservation d'un an est un plafond,
// pas une obligation de garder.
export function deleteTraces(gameId) {
  pending.delete(gameId);
  const file = fileOf(gameId);
  if (!file) return false;
  try {
    fs.unlinkSync(file);
    return true;
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Erreur suppression tracé ${gameId}:`, err);
    return false;
  }
}
