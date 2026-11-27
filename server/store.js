import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const SEED_FILE = path.join(__dirname, '..', 'seed', 'demo-data.json');

const DEFAULT_DATA = {
  users: [],
  games: {},
};

function normalize(parsed) {
  const games = parsed.games && typeof parsed.games === 'object' ? parsed.games : {};
  // Reprise après redémarrage : les chronos de sortie de zone sont suspendus, le palier est conservé.
  // Sans cela, un serveur arrêté quelques minutes éliminerait en trois ticks des joueurs rentrés depuis.
  for (const game of Object.values(games)) {
    if (game?.status !== 'running') continue;
    for (const p of Object.values(game.players || {})) {
      p.zoneDeadlineAt = null;
      p.zoneFrozen = false;
    }
  }
  return {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    games,
  };
}

// Charge les données. Un fichier illisible fait échouer le démarrage plutôt que
// de repartir d'un store vide qui écraserait tout à la première sauvegarde.
export function loadStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  if (!fs.existsSync(DATA_FILE)) {
    if (process.env.SEED_DEMO === 'true' && fs.existsSync(SEED_FILE)) {
      fs.copyFileSync(SEED_FILE, DATA_FILE);
      console.log('data.json absent : données de démo chargées depuis seed/demo-data.json');
    } else {
      return structuredClone(DEFAULT_DATA);
    }
  }

  const raw = fs.readFileSync(DATA_FILE, 'utf-8');
  try {
    return normalize(JSON.parse(raw));
  } catch (err) {
    console.error(`data.json est corrompu (${DATA_FILE}). Restaurez une sauvegarde avant de redémarrer.`);
    throw err;
  }
}

// Les clés internes préfixées par "_" (ex. _nearState) ne sont pas persistées.
function replacer(key, value) {
  return key.startsWith('_') ? undefined : value;
}

// Écriture atomique : fichier temporaire puis rename, pour ne jamais laisser
// un data.json à moitié écrit en cas de crash ou d'arrêt brutal.
export function saveStore(store) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, replacer, 2), 'utf-8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('Erreur sauvegarde data.json:', err);
  }
}

export function generateGameCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
