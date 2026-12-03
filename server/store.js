import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const SEED_FILE = path.join(__dirname, '..', 'seed', 'demo-data.json');
const GUEST_RETENTION_MS = 24 * 3600 * 1000;

const DEFAULT_DATA = {
  users: [],
  games: {},
};

let db = null;
let activeDir = null;
let cacheSynced = false;
const cachedGameJson = new Map();
const cachedUserJson = new Map();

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

// Les clés internes préfixées par "_" (ex. _nearState, _trace) ne sont pas persistées.
function replacer(key, value) {
  return key.startsWith('_') ? undefined : value;
}

function resetDbCache() {
  cacheSynced = false;
  cachedGameJson.clear();
  cachedUserJson.clear();
}

function ensureDb(customDir) {
  const dir = customDir || activeDir || DATA_DIR;
  if (db && activeDir === dir) return db;
  if (db) {
    db.close();
    db = null;
    resetDbCache();
  }
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'games.db');
  db = new DatabaseSync(dbPath);
  activeDir = dir;
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'lobby',
      createdAt INTEGER NOT NULL DEFAULT 0,
      updatedAt INTEGER NOT NULL DEFAULT 0,
      dataJson TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      guest INTEGER NOT NULL DEFAULT 1,
      createdAt INTEGER NOT NULL DEFAULT 0,
      lastActiveAt INTEGER NOT NULL DEFAULT 0,
      dataJson TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_guest_active ON users (guest, lastActiveAt);
  `);
  return db;
}

export function getStoreDb(customDir) {
  return ensureDb(customDir);
}

export function closeStoreDb() {
  if (db) {
    db.close();
    db = null;
    activeDir = null;
  }
  resetDbCache();
}

function readJsonFileStrict(filePath, label) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error(`${label} est corrompu (${filePath}). Restaurez une sauvegarde avant de redémarrer.`);
    throw err;
  }
}

// Purge les invités (guest: true) inactifs depuis > 24 h qui ne sont dans aucune partie active.
export function purgeInactiveGuests(store, { maxAgeMs = GUEST_RETENTION_MS, now = Date.now() } = {}) {
  if (!store || !Array.isArray(store.users)) return 0;

  const activePlayerIds = new Set();
  const latestGameActivity = new Map();
  for (const game of Object.values(store.games || {})) {
    const active = Boolean(game && game.status !== 'finished');
    for (const p of Object.values(game?.players || {})) {
      if (!p?.userId) continue;
      if (active) activePlayerIds.add(p.userId);
      const seen = Number(p.lastSeenAt || 0);
      if (seen > (latestGameActivity.get(p.userId) || 0)) {
        latestGameActivity.set(p.userId, seen);
      }
    }
  }

  const removedIds = [];
  const kept = [];
  for (const u of store.users) {
    if (!u || !u.guest || activePlayerIds.has(u.id)) {
      if (u) kept.push(u);
      continue;
    }
    const lastActive = Math.max(
      Number(u.lastActiveAt || 0),
      Number(u.createdAt || 0),
      latestGameActivity.get(u.id) || 0
    );
    if (now - lastActive > maxAgeMs) {
      removedIds.push(u.id);
    } else {
      kept.push(u);
    }
  }

  if (removedIds.length === 0) return 0;
  store.users = kept;

  if (db) {
    try {
      const delStmt = db.prepare('DELETE FROM users WHERE id = ?');
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const id of removedIds) {
          delStmt.run(id);
          cachedUserJson.delete(id);
        }
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback failure
        }
        throw err;
      }
    } catch (err) {
      console.error('Erreur purge invités SQLite:', err);
    }
  }

  return removedIds.length;
}

// Charge les données depuis DATA_DIR/games.db (avec migration automatique depuis data.json si vide).
export function loadStore(customDir = DATA_DIR) {
  const dir = customDir || DATA_DIR;
  fs.mkdirSync(dir, { recursive: true });
  const database = ensureDb(dir);

  const initialized = database.prepare("SELECT value FROM meta WHERE key = 'initialized'").get();
  const gamesCount = database.prepare('SELECT COUNT(*) AS cnt FROM games').get().cnt;
  const usersCount = database.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  const dataFile = path.join(dir, 'data.json');

  if (!initialized && gamesCount === 0 && usersCount === 0) {
    if (fs.existsSync(dataFile)) {
      const parsed = readJsonFileStrict(dataFile, 'data.json');
      const normalized = normalize(parsed);
      purgeInactiveGuests(normalized);
      saveStore(normalized, dir);
      return normalized;
    }
    if (process.env.SEED_DEMO === 'true' && fs.existsSync(SEED_FILE)) {
      const parsed = readJsonFileStrict(SEED_FILE, 'seed/demo-data.json');
      const normalized = normalize(parsed);
      saveStore(normalized, dir);
      console.log('games.db vide : données de démo chargées depuis seed/demo-data.json');
      return normalized;
    }
    resetDbCache();
    cacheSynced = true;
    return structuredClone(DEFAULT_DATA);
  }

  resetDbCache();
  const games = {};
  for (const row of database.prepare('SELECT id, dataJson FROM games').all()) {
    try {
      games[row.id] = JSON.parse(row.dataJson);
      cachedGameJson.set(row.id, row.dataJson);
    } catch (err) {
      console.error(`games.db corrompu pour la partie ${row.id}:`, err);
      throw err;
    }
  }

  const users = [];
  for (const row of database.prepare('SELECT id, dataJson FROM users').all()) {
    try {
      users.push(JSON.parse(row.dataJson));
      cachedUserJson.set(row.id, row.dataJson);
    } catch (err) {
      console.error(`games.db corrompu pour l'utilisateur ${row.id}:`, err);
      throw err;
    }
  }
  cacheSynced = true;

  const store = normalize({ users, games });
  purgeInactiveGuests(store);
  return store;
}

// Sauvegarde incrémentale des enregistrements games et users dans une transaction SQLite rapide.
export function saveStore(store, customDir) {
  if (!store) return;
  try {
    const database = ensureDb(customDir);
    const now = Date.now();

    database.exec('BEGIN IMMEDIATE');
    try {
      if (!cacheSynced) {
        for (const r of database.prepare('SELECT id FROM games').all()) {
          if (!cachedGameJson.has(r.id)) cachedGameJson.set(r.id, '');
        }
        for (const r of database.prepare('SELECT id FROM users').all()) {
          if (!cachedUserJson.has(r.id)) cachedUserJson.set(r.id, '');
        }
        cacheSynced = true;
      }

      const upsertGame = database.prepare(`
        INSERT OR REPLACE INTO games (id, status, createdAt, updatedAt, dataJson)
        VALUES (?, ?, ?, ?, ?)
      `);
      const deleteGame = database.prepare('DELETE FROM games WHERE id = ?');

      const gamesObj = store.games && typeof store.games === 'object' ? store.games : {};
      for (const [id, game] of Object.entries(gamesObj)) {
        if (!game) continue;
        const json = JSON.stringify(game, replacer);
        if (cachedGameJson.get(id) !== json) {
          upsertGame.run(id, String(game.status || 'lobby'), Number(game.createdAt || 0), now, json);
          cachedGameJson.set(id, json);
        }
      }
      for (const id of [...cachedGameJson.keys()]) {
        if (!Object.hasOwn(gamesObj, id)) {
          deleteGame.run(id);
          cachedGameJson.delete(id);
        }
      }

      const upsertUser = database.prepare(`
        INSERT OR REPLACE INTO users (id, guest, createdAt, lastActiveAt, dataJson)
        VALUES (?, ?, ?, ?, ?)
      `);
      const deleteUser = database.prepare('DELETE FROM users WHERE id = ?');

      const seenUsers = new Set();
      for (const user of Array.isArray(store.users) ? store.users : []) {
        if (!user?.id) continue;
        seenUsers.add(user.id);
        const json = JSON.stringify(user, replacer);
        if (cachedUserJson.get(user.id) !== json) {
          upsertUser.run(
            user.id,
            user.guest ? 1 : 0,
            Number(user.createdAt || 0),
            Number(user.lastActiveAt || user.createdAt || 0),
            json
          );
          cachedUserJson.set(user.id, json);
        }
      }
      for (const id of [...cachedUserJson.keys()]) {
        if (!seenUsers.has(id)) {
          deleteUser.run(id);
          cachedUserJson.delete(id);
        }
      }

      database.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('initialized', '1')").run();
      database.exec('COMMIT');
    } catch (err) {
      try {
        database.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  } catch (err) {
    console.error('Erreur sauvegarde games.db:', err);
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
