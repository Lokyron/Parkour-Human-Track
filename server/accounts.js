import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import util from 'node:util';
import { DATA_DIR } from './store.js';

// Paramètres scrypt stockés par enregistrement pour pouvoir les durcir plus tard
// sans invalider les mots de passe existants.
const DEFAULT_SCRYPT = { N: 32768, r: 8, p: 1, keylen: 64 };
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const RESET_TTL_MS = 60 * 60 * 1000;
const scryptAsync = util.promisify(crypto.scrypt);

// 200 mots de passe les plus courants (vérification insensible à la casse).
const COMMON_PASSWORDS = new Set([
  '123456', 'password', '12345678', 'qwerty', '123456789', '12345', '1234', '111111',
  '1234567', 'dragon', '123123', 'baseball', 'abc123', 'football', 'monkey', 'letmein',
  '696969', 'shadow', 'master', '666666', 'qwertyuiop', '123321', 'mustang', '1234567890',
  'michael', '654321', 'pussy', 'superman', '1qaz2wsx', '7777777', 'fuckyou', '121212',
  '000000', 'qazwsx', '123qwe', 'killer', 'trustno1', 'jordan', 'jennifer', 'zxcvbnm',
  'asdfgh', 'hunter', 'buster', 'soccer', 'harley', 'batman', 'andrew', 'tigger',
  'sunshine', 'iloveyou', 'fuckme', '2000', 'charlie', 'robert', 'thomas', 'hockey',
  'ranger', 'daniel', 'starwars', 'klaster', '112233', 'george', 'asshole', 'computer',
  'michelle', 'jessica', 'pepper', '1111', 'zxcvbn', '555555', '11111111', '131313',
  'freedom', '777777', 'pass', 'fuck', 'maggie', '159753', 'aaaaaa', 'ginger',
  'princess', 'joshua', 'cheese', 'amanda', 'summer', 'love', 'ashley', '6969',
  'nicole', 'chelsea', 'biteme', 'matthew', 'access', 'yankees', '987654321', 'dallas',
  'austin', 'thunder', 'taylor', 'matrix', 'azerty', 'azertyuiop', 'motdepasse',
  'bonjour', 'soleil', 'marseille', 'paris', 'france', 'loulou', 'chocolat', 'camille',
  'nicolas', 'antoine', 'alexandre', 'maxime', 'claire', 'thomas123', 'admin', 'admin123',
  'administrator', 'root', 'toor', 'passw0rd', 'password1', 'password123', 'qwerty123',
  'azerty123', 'welcome', 'welcome1', 'changeme', 'default', 'guest', 'test1234',
  'testing', '123456789a', 'a123456789', 'qwerty12345', 'azerty12345', '00000000',
  '12341234', '99999999', '88888888', '77777777', '66666666', '55555555', '44444444',
  '33333333', '22222222', 'aaaaaaaa', 'password!', 'Password1', 'Password123',
  'Qwerty123', 'Azerty123', 'Letmein1', 'Welcome1', 'Football1', 'Baseball1',
  'Superman1', 'Dragon123', 'Monkey123', 'Shadow123', 'Master123', 'Sunshine1',
  'Princess1', 'Iloveyou1', 'Computer1', 'Parkour123', 'Parkour1234', 'HumanTrack',
  '1q2w3e4r', '1q2w3e4r5t', 'q1w2e3r4', 'zaq12wsx', 'xsw23edc', 'vfr45tgb',
  '12345qwert', '12345azert', 'pass1234', 'pass12345', 'secret123', 'secret1234',
  'monmotdepasse', 'jetaime', 'liberté', 'etoile', 'lapin', 'tigrou', 'voiture',
  'football123', 'olympique', 'psg12345', 'om123456', 'lyon1234', 'bordeaux',
  'toulouse', 'nantes12', 'strasbourg', 'rennes12', 'montpellier', 'grenoble',
].map((p) => p.toLowerCase()));

let db = null;

function ensureDb(dbPath) {
  if (db) return db;
  const target = dbPath || path.join(DATA_DIR, 'accounts.db');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  db = new DatabaseSync(target);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      firstName TEXT NOT NULL,
      lastName TEXT NOT NULL DEFAULT '',
      pseudo TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      phone TEXT NOT NULL DEFAULT '',
      platformRole TEXT NOT NULL DEFAULT 'organizer',
      isAdmin INTEGER NOT NULL DEFAULT 0,
      passwordHash TEXT,
      passwordSalt TEXT,
      passwordParams TEXT,
      mustResetPassword INTEGER NOT NULL DEFAULT 0,
      emailVerifiedAt INTEGER,
      tokenVersion INTEGER NOT NULL DEFAULT 0,
      lastTotpStep INTEGER,
      createdAt INTEGER NOT NULL
    );
  `);
  // Migration douce : ajouter avatarId et colonnes TOTP / tokenVersion si la base existait déjà.
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (!cols.some((c) => c.name === 'avatarId')) {
    db.exec("ALTER TABLE users ADD COLUMN avatarId TEXT NOT NULL DEFAULT 'ghost'");
  }
  if (!cols.some((c) => c.name === 'totpSecret')) {
    db.exec('ALTER TABLE users ADD COLUMN totpSecret TEXT');
  }
  if (!cols.some((c) => c.name === 'totpEnabled')) {
    db.exec('ALTER TABLE users ADD COLUMN totpEnabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.some((c) => c.name === 'lastTotpStep')) {
    db.exec('ALTER TABLE users ADD COLUMN lastTotpStep INTEGER');
  }
  if (!cols.some((c) => c.name === 'tokenVersion')) {
    db.exec('ALTER TABLE users ADD COLUMN tokenVersion INTEGER NOT NULL DEFAULT 0');
  }
  db.exec(`

    CREATE TABLE IF NOT EXISTS password_resets (
      tokenHash TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      expiresAt INTEGER NOT NULL,
      usedAt INTEGER,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS game_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gameId TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      userId TEXT NOT NULL,
      role TEXT NOT NULL,
      gameRole TEXT,
      outcome TEXT NOT NULL,
      startedAt INTEGER,
      finishedAt INTEGER NOT NULL,
      statsJson TEXT NOT NULL DEFAULT '{}',
      UNIQUE (gameId, userId)
    );

    CREATE INDEX IF NOT EXISTS idx_game_history_user ON game_history (userId, finishedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (userId);

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      gameId TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      adminNote TEXT NOT NULL DEFAULT '',
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_claims_status ON claims (status, createdAt DESC);

    CREATE TABLE IF NOT EXISTS claim_messages (
      id TEXT PRIMARY KEY,
      claimId TEXT NOT NULL,
      senderId TEXT NOT NULL,
      senderRole TEXT NOT NULL,
      body TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      FOREIGN KEY (claimId) REFERENCES claims(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_claim_messages_claim ON claim_messages (claimId, createdAt ASC);
  `);
  return db;
}

export function initAccountsDb(customPath) {
  return ensureDb(customPath);
}

export function closeAccountsDb() {
  if (db) {
    db.close();
    db = null;
  }
}

export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 10) {
    return 'Le mot de passe doit contenir au moins 10 caractères.';
  }
  if (password.length > 128) {
    return 'Le mot de passe est trop long (128 caractères maximum).';
  }
  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/[0-9]/.test(password)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(password)) classes += 1;
  if (classes < 3) {
    return 'Le mot de passe doit combiner au moins 3 types de caractères parmi : minuscules, majuscules, chiffres, caractères spéciaux.';
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return 'Ce mot de passe est trop courant. Choisis-en un plus personnel.';
  }
  return null;
}

async function hashPassword(password, params = DEFAULT_SCRYPT) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, params.keylen, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: SCRYPT_MAXMEM,
  });
  return {
    hash: derived.toString('hex'),
    salt,
    params: JSON.stringify(params),
  };
}

async function verifyPassword(password, row) {
  if (typeof password !== 'string' || !password || !row?.passwordHash || !row?.passwordSalt) return false;
  let params = DEFAULT_SCRYPT;
  try {
    if (row.passwordParams) params = JSON.parse(row.passwordParams);
  } catch {
    params = DEFAULT_SCRYPT;
  }
  const derived = await scryptAsync(password, row.passwordSalt, params.keylen || 64, {
    N: params.N || DEFAULT_SCRYPT.N,
    r: params.r || DEFAULT_SCRYPT.r,
    p: params.p || DEFAULT_SCRYPT.p,
    maxmem: SCRYPT_MAXMEM,
  });
  const expected = Buffer.from(row.passwordHash, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function rowToUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName || '',
    pseudo: row.pseudo,
    email: row.email,
    phone: row.phone || '',
    platformRole: row.platformRole || 'organizer',
    isAdmin: Boolean(row.isAdmin),
    mustResetPassword: Boolean(row.mustResetPassword),
    emailVerifiedAt: row.emailVerifiedAt || null,
    avatarId: row.avatarId || 'ghost',
    totpEnabled: Boolean(row.totpEnabled),
    tokenVersion: Number(row.tokenVersion || 0),
    createdAt: row.createdAt,
    guest: false,
  };
}

export function getUserById(id) {
  if (!id) return null;
  const row = ensureDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
  return rowToUser(row);
}

export function getUserByIdentifier(identifier) {
  const clean = String(identifier || '').trim();
  if (!clean) return null;
  const row = ensureDb()
    .prepare('SELECT * FROM users WHERE email = ? OR pseudo = ?')
    .get(clean, clean);
  return row || null;
}

export function getUserByEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return null;
  return ensureDb().prepare('SELECT * FROM users WHERE email = ?').get(clean) || null;
}

export function listRegisteredUsers() {
  const rows = ensureDb().prepare('SELECT * FROM users ORDER BY createdAt DESC').all();
  return rows.map(rowToUser);
}

export const ALLOWED_AVATARS = new Set([
  'ghost', 'viper', 'falcon', 'phantom', 'cyber', 'scout', 'radar', 'nova',
]);

export async function createAccount({ firstName, lastName, pseudo, email, phone, password, avatarId = 'ghost' }) {
  const d = ensureDb();
  const cleanFirst = String(firstName || '').trim().slice(0, 40);
  const cleanLast = String(lastName || '').trim().slice(0, 40);
  const cleanPseudo = String(pseudo || '').trim().slice(0, 30);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 120);
  const cleanPhone = String(phone || '').trim().slice(0, 30);

  if (!cleanFirst || !cleanLast || !cleanPseudo || !cleanEmail) {
    return { error: 'Tous les champs obligatoires doivent être remplis.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { error: 'Adresse e-mail invalide.' };
  }
  if (!/^[a-zA-Z0-9À-ÿ_.-]{2,30}$/.test(cleanPseudo)) {
    return { error: 'Le pseudo doit contenir 2 à 30 caractères (lettres, chiffres, _ . -).' };
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) return { error: strengthError };

  const existingEmail = d.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existingEmail) return { error: 'Cette adresse e-mail est déjà utilisée.' };

  const existingPseudo = d.prepare('SELECT id FROM users WHERE pseudo = ?').get(cleanPseudo);
  if (existingPseudo) return { error: 'Ce pseudo est déjà pris.' };

  const id = crypto.randomUUID();
  const now = Date.now();
  const cleanAvatar = ALLOWED_AVATARS.has(avatarId) ? avatarId : 'ghost';
  const { hash, salt, params } = await hashPassword(password);

  try {
    d.prepare(`
      INSERT INTO users (
        id, firstName, lastName, pseudo, email, phone, platformRole, isAdmin,
        passwordHash, passwordSalt, passwordParams, mustResetPassword, avatarId, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, 'organizer', 0, ?, ?, ?, 0, ?, ?)
    `).run(id, cleanFirst, cleanLast, cleanPseudo, cleanEmail, cleanPhone, hash, salt, params, cleanAvatar, now);
  } catch (err) {
    if (String(err?.message || '').includes('UNIQUE constraint failed')) {
      if (String(err.message).includes('users.email')) return { error: 'Cette adresse e-mail est déjà utilisée.' };
      if (String(err.message).includes('users.pseudo')) return { error: 'Ce pseudo est déjà pris.' };
    }
    throw err;
  }

  return { user: getUserById(id) };
}

export function updateUserAvatar(userId, avatarId) {
  if (!ALLOWED_AVATARS.has(avatarId)) return { error: 'Avatar invalide.' };
  ensureDb().prepare('UPDATE users SET avatarId = ? WHERE id = ?').run(avatarId, userId);
  return { user: getUserById(userId) };
}

export function updateUserProfile(userId, { pseudo, firstName, lastName, phone } = {}) {
  const d = ensureDb();
  const existing = d.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!existing) return { error: 'Compte introuvable.' };

  const strip = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
  const cleanFirst = firstName !== undefined ? strip(firstName, 40) : existing.firstName;
  const cleanLast = lastName !== undefined ? strip(lastName, 40) : existing.lastName || '';
  const cleanPseudo = pseudo !== undefined ? strip(pseudo, 30) : existing.pseudo;
  const cleanPhone = phone !== undefined ? strip(phone, 30) : existing.phone || '';

  if (!cleanFirst || !cleanPseudo) {
    return { error: 'Le prénom et le pseudo sont obligatoires.' };
  }
  if (!/^[a-zA-Z0-9À-ÿ_.-]{2,30}$/.test(cleanPseudo)) {
    return { error: 'Le pseudo doit contenir 2 à 30 caractères (lettres, chiffres, _ . -).' };
  }

  const dupPseudo = d.prepare('SELECT id FROM users WHERE pseudo = ? AND id != ?').get(cleanPseudo, userId);
  if (dupPseudo) {
    return { error: 'Ce pseudo est déjà pris.' };
  }

  d.prepare(`
    UPDATE users
    SET firstName = ?, lastName = ?, pseudo = ?, phone = ?
    WHERE id = ?
  `).run(cleanFirst, cleanLast, cleanPseudo, cleanPhone, userId);

  return { user: getUserById(userId) };
}

export async function changeUserPassword({ userId, currentPassword, newPassword }) {
  const row = ensureDb().prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) return { error: 'Compte introuvable.' };
  if (!(await verifyPassword(currentPassword, row))) {
    return { error: 'Mot de passe actuel incorrect.' };
  }
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) return { error: strengthError };

  const { hash, salt, params } = await hashPassword(newPassword);
  ensureDb()
    .prepare('UPDATE users SET passwordHash = ?, passwordSalt = ?, passwordParams = ?, mustResetPassword = 0, tokenVersion = tokenVersion + 1 WHERE id = ?')
    .run(hash, salt, params, userId);
  return { user: getUserById(userId) };
}

export async function verifyUserPassword(userId, password) {
  const row = getRawUserById(userId);
  if (!row) return false;
  return verifyPassword(password, row);
}

export async function authenticateAccount(identifier, password) {
  const row = getUserByIdentifier(identifier);
  if (!row) return { error: 'Identifiant ou mot de passe incorrect.' };
  if (row.mustResetPassword || !row.passwordHash) {
    return { error: 'Ce compte doit réinitialiser son mot de passe avant de se connecter.' };
  }
  if (!(await verifyPassword(password, row))) {
    return { error: 'Identifiant ou mot de passe incorrect.' };
  }
  return { user: rowToUser(row) };
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function createPasswordResetToken(email) {
  const row = getUserByEmail(email);
  if (!row) return null;
  return createPasswordResetForUserId(row.id);
}

export function createPasswordResetForUserId(userId) {
  const user = getUserById(userId);
  if (!user) return null;
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + RESET_TTL_MS;
  ensureDb()
    .prepare('INSERT INTO password_resets (tokenHash, userId, expiresAt, usedAt) VALUES (?, ?, ?, NULL)')
    .run(tokenHash, user.id, expiresAt);
  return { token: rawToken, user, expiresAt };
}

export async function consumePasswordResetToken(rawToken, newPassword) {
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) return { error: strengthError };

  const d = ensureDb();
  const tokenHash = hashToken(rawToken);
  const entry = d.prepare('SELECT * FROM password_resets WHERE tokenHash = ?').get(tokenHash);
  if (!entry || entry.usedAt !== null || entry.expiresAt < Date.now()) {
    return { error: 'Ce lien de réinitialisation est invalide ou expiré.' };
  }

  const { hash, salt, params } = await hashPassword(newPassword);
  const now = Date.now();
  const claimReset = d
    .prepare('UPDATE password_resets SET usedAt = ? WHERE tokenHash = ? AND usedAt IS NULL AND expiresAt >= ?')
    .run(now, tokenHash, now);
  if (!claimReset.changes) {
    return { error: 'Ce lien de réinitialisation est invalide ou expiré.' };
  }
  d.prepare(`
    UPDATE users
    SET passwordHash = ?, passwordSalt = ?, passwordParams = ?, mustResetPassword = 0, tokenVersion = tokenVersion + 1
    WHERE id = ?
  `).run(hash, salt, params, entry.userId);

  return { user: getUserById(entry.userId) };
}

// Migration au premier démarrage : les comptes non-invités présents dans data.json
// sont copiés dans SQLite sans mot de passe et marqués à réinitialiser.
export function migrateFromStore(store) {
  if (!store || !Array.isArray(store.users)) return 0;
  const d = ensureDb();
  let migrated = 0;
  const insert = d.prepare(`
    INSERT OR IGNORE INTO users (
      id, firstName, lastName, pseudo, email, phone, platformRole, isAdmin,
      passwordHash, passwordSalt, passwordParams, mustResetPassword, createdAt
    ) VALUES (?, ?, ?, ?, ?, '', ?, ?, NULL, NULL, NULL, 1, ?)
  `);

  for (const u of store.users) {
    if (!u || u.guest || u.isAdmin) continue;
    const exists = d.prepare('SELECT id FROM users WHERE id = ?').get(u.id);
    if (exists) continue;
    const pseudoBase = (u.pseudo || u.firstName || 'joueur').replace(/[^a-zA-Z0-9À-ÿ_.-]/g, '').slice(0, 20) || 'joueur';
    const pseudo = `${pseudoBase}_${String(u.id).slice(0, 6)}`;
    const email = (u.email && String(u.email).trim().toLowerCase()) || `${u.id}@migrated.local`;
    insert.run(
      u.id,
      u.firstName || pseudoBase,
      u.lastName || '',
      pseudo,
      email,
      u.platformRole || 'organizer',
      u.isAdmin ? 1 : 0,
      u.createdAt || Date.now()
    );
    migrated += 1;
  }
  return migrated;
}

export function recordGameHistory(game, accountLookup) {
  if (!game || !game.id) return;
  const d = ensureDb();
  const stmt = d.prepare(`
    INSERT OR IGNORE INTO game_history (
      gameId, code, name, userId, role, gameRole, outcome, startedAt, finishedAt, statsJson
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const finishedAt = game.finishedAt || Date.now();
  const startedAt = game.startedAt || null;
  const seen = new Set();

  for (const p of Object.values(game.players || {})) {
    if (!p?.userId) continue;
    const acc = accountLookup ? accountLookup(p.userId) : getUserById(p.userId);
    if (!acc || acc.guest) continue;
    seen.add(p.userId);

    const initialRole = p.initialGameRole || p.gameRole || null;
    const playerWon =
      game.winner === p.gameRole ||
      (game.winner === 'hunters' && p.gameRole === 'hunter');

    let outcome = 'finished';
    if (p.extracted) outcome = 'extracted';
    else if (p.captured) outcome = 'captured';
    else if (p.eliminated) outcome = 'eliminated';
    else if (p.infected) outcome = 'infected';
    else if (playerWon) outcome = 'won';
    else if (game.winner && game.winner !== 'draw' && game.winner !== 'none') outcome = 'lost';

    const normalizedStats = {
      ...(p.stats || {}),
      infected: Boolean(p.infected),
      initialGameRole: initialRole,
      capturesCount: Number(p.captures || p.stats?.capturesCount || 0),
      distanceMeters: Math.round(Number(p.distanceMeters || p.stats?.distanceM || p.stats?.distanceMeters || 0)),
      movingSeconds: Math.round(Number(p.stats?.movingSeconds || (p.stats?.movingMs || 0) / 1000)),
    };
    const role = (game.gmUserId || game.organizerId) === p.userId ? 'organizer' : 'player';
    stmt.run(
      game.id,
      game.id,
      game.name || game.id,
      p.userId,
      role,
      initialRole,
      outcome,
      startedAt,
      finishedAt,
      JSON.stringify(normalizedStats)
    );
  }

  const gmId = game.gmUserId || game.organizerId;
  if (gmId && !seen.has(gmId)) {
    const gmAcc = accountLookup ? accountLookup(gmId) : getUserById(gmId);
    if (gmAcc && !gmAcc.guest) {
      stmt.run(
        game.id,
        game.id,
        game.name || game.id,
        gmId,
        'gm',
        null,
        'finished',
        startedAt,
        finishedAt,
        '{}'
      );
    }
  }
}

export function getUserHistory(userId, limit = 50) {
  const rows = ensureDb()
    .prepare('SELECT * FROM game_history WHERE userId = ? ORDER BY finishedAt DESC LIMIT ?')
    .all(userId, limit);

  return rows.map((r) => {
    let stats = {};
    try {
      stats = JSON.parse(r.statsJson || '{}');
    } catch {
      stats = {};
    }
    return {
      id: r.id,
      gameId: r.gameId,
      code: r.code,
      name: r.name,
      role: r.role,
      gameRole: r.gameRole,
      outcome: r.outcome,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      stats,
    };
  });
}

export function getUserAggregateStats(userId) {
  const history = getUserHistory(userId, 500);
  const summary = {
    totalGames: history.length,
    wins: 0,
    extractions: 0,
    captures: 0,
    distanceMeters: 0,
    movingSeconds: 0,
    asHunter: 0,
    asHunted: 0,
    asGm: 0,
  };
  for (const h of history) {
    if (h.outcome === 'won' || h.outcome === 'extracted') summary.wins += 1;
    if (h.outcome === 'extracted') summary.extractions += 1;
    if (h.role === 'gm') summary.asGm += 1;
    if (h.gameRole === 'hunter') summary.asHunter += 1;
    if (h.gameRole === 'hunted') summary.asHunted += 1;
    summary.captures += Number(h.stats?.capturesCount || 0);
    summary.distanceMeters += Number(h.stats?.distanceMeters || 0);
    summary.movingSeconds += Number(h.stats?.movingSeconds || 0);
  }
  return summary;
}

export async function ensureGlobalAdmin({
  email = process.env.ADMIN_EMAIL || 'admin@humantrack.local',
  pseudo = process.env.ADMIN_PSEUDO || 'Admin',
  password = process.env.ADMIN_PASSWORD || '',
} = {}) {
  const d = ensureDb();
  const existing = d.prepare('SELECT * FROM users WHERE isAdmin = 1 LIMIT 1').get();
  if (existing) {
    if (!existing.passwordHash && password && String(password).trim()) {
      const { hash, salt, params } = await hashPassword(String(password));
      d.prepare('UPDATE users SET passwordHash = ?, passwordSalt = ?, passwordParams = ?, mustResetPassword = 0 WHERE id = ?')
        .run(hash, salt, params, existing.id);
    }
    return getUserById(existing.id);
  }
  if (!password || !String(password).trim()) return null;

  const cleanEmail = String(email).trim().toLowerCase();
  const cleanPseudo = String(pseudo).trim();
  const id = crypto.randomUUID();
  const now = Date.now();
  const { hash, salt, params } = await hashPassword(String(password));

  d.prepare(`
    INSERT INTO users (
      id, firstName, lastName, pseudo, email, phone, platformRole, isAdmin,
      passwordHash, passwordSalt, passwordParams, mustResetPassword, createdAt
    ) VALUES (?, 'Admin', 'Human Track', ?, ?, '', 'organizer', 1, ?, ?, ?, 0, ?)
  `).run(id, cleanPseudo, cleanEmail, hash, salt, params, now);

  return getUserById(id);
}

export function createClaim({ userId, gameId = '', subject, message }) {
  const cleanSubject = String(subject || '').trim().slice(0, 120);
  const cleanMessage = String(message || '').trim().slice(0, 2000);
  const cleanGame = String(gameId || '').trim().toUpperCase().slice(0, 12);
  if (!cleanSubject || !cleanMessage) {
    return { error: 'Le sujet et le message sont obligatoires.' };
  }
  const d = ensureDb();
  const id = crypto.randomUUID();
  const now = Date.now();
  d.prepare(`
      INSERT INTO claims (id, userId, gameId, subject, message, status, adminNote, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, 'open', '', ?, ?)
    `)
    .run(id, userId, cleanGame, cleanSubject, cleanMessage, now, now);

  d.prepare(`
      INSERT INTO claim_messages (id, claimId, senderId, senderRole, body, createdAt)
      VALUES (?, ?, ?, 'user', ?, ?)
    `)
    .run(crypto.randomUUID(), id, userId, cleanMessage, now);

  return { claim: getClaimById(id) };
}

export function getClaimById(id) {
  const claim = ensureDb()
    .prepare(`
      SELECT c.*, u.pseudo AS authorPseudo, u.email AS authorEmail, u.avatarId AS authorAvatarId
      FROM claims c
      JOIN users u ON u.id = c.userId
      WHERE c.id = ?
    `)
    .get(id);
  if (!claim) return null;
  const messages = ensureDb()
    .prepare('SELECT * FROM claim_messages WHERE claimId = ? ORDER BY createdAt ASC')
    .all(id);
  return { ...claim, messages };
}

export function addClaimMessage({ claimId, senderId, senderRole, body }) {
  const cleanBody = String(body || '').trim().slice(0, 2000);
  if (!cleanBody) return { error: 'Le message ne peut pas être vide.' };
  const d = ensureDb();
  const existing = d.prepare('SELECT * FROM claims WHERE id = ?').get(claimId);
  if (!existing) return { error: 'Conversation introuvable.' };

  const now = Date.now();
  d.prepare(`
      INSERT INTO claim_messages (id, claimId, senderId, senderRole, body, createdAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(crypto.randomUUID(), claimId, senderId, senderRole === 'admin' ? 'admin' : 'user', cleanBody, now);

  const nextStatus = senderRole === 'admin' && existing.status === 'open' ? 'in_review' : existing.status;
  d.prepare('UPDATE claims SET updatedAt = ?, status = ? WHERE id = ?').run(now, nextStatus, claimId);

  return { claim: getClaimById(claimId) };
}

export function listUserClaims(userId) {
  const rows = ensureDb()
    .prepare('SELECT id FROM claims WHERE userId = ? ORDER BY updatedAt DESC LIMIT 50')
    .all(userId);
  return rows.map((r) => getClaimById(r.id)).filter(Boolean);
}

export function listAllClaims() {
  const rows = ensureDb()
    .prepare(`
      SELECT id FROM claims
      ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END, updatedAt DESC
      LIMIT 200
    `)
    .all();
  return rows.map((r) => getClaimById(r.id)).filter(Boolean);
}

export function updateClaim({ id, status, adminNote }) {
  const allowed = new Set(['open', 'in_review', 'resolved']);
  const nextStatus = allowed.has(status) ? status : 'in_review';
  const note = String(adminNote || '').trim().slice(0, 1000);
  const now = Date.now();
  const res = ensureDb()
    .prepare('UPDATE claims SET status = ?, adminNote = ?, updatedAt = ? WHERE id = ?')
    .run(nextStatus, note, now, id);
  if (!res.changes) return null;
  return getClaimById(id);
}

export function deleteUserHistoryEntry(userId, historyId) {
  const res = ensureDb()
    .prepare('DELETE FROM game_history WHERE id = ? AND userId = ?')
    .run(Number(historyId), userId);
  return res.changes > 0;
}

export function deleteAllUserHistory(userId) {
  const res = ensureDb()
    .prepare('DELETE FROM game_history WHERE userId = ?')
    .run(userId);
  return res.changes;
}

export function purgeOldGameHistory(maxAgeMs = 365 * 24 * 3600 * 1000) {
  const cutoff = Date.now() - maxAgeMs;
  const res = ensureDb()
    .prepare('DELETE FROM game_history WHERE finishedAt < ?')
    .run(cutoff);
  return res.changes;
}

export function exportUserData(userId) {
  const user = getUserById(userId);
  if (!user) return null;
  return {
    exportedAt: new Date().toISOString(),
    account: user,
    gameHistory: getUserHistory(userId, 1000),
    claims: listUserClaims(userId),
  };
}

export function getRawUserById(userId) {
  if (!userId) return null;
  return ensureDb().prepare('SELECT * FROM users WHERE id = ?').get(userId) || null;
}

export function setPendingTotpSecret(userId, secret) {
  ensureDb()
    .prepare('UPDATE users SET totpSecret = ?, totpEnabled = 0, lastTotpStep = NULL WHERE id = ?')
    .run(secret, userId);
}

export function enableTotp(userId) {
  ensureDb()
    .prepare('UPDATE users SET totpEnabled = 1 WHERE id = ?')
    .run(userId);
  return getUserById(userId);
}

export function disableTotp(userId) {
  ensureDb()
    .prepare('UPDATE users SET totpSecret = NULL, totpEnabled = 0, lastTotpStep = NULL WHERE id = ?')
    .run(userId);
  return getUserById(userId);
}

export function consumeTotpStep(userId, step) {
  if (!userId || !Number.isInteger(step)) return false;
  const res = ensureDb()
    .prepare('UPDATE users SET lastTotpStep = ? WHERE id = ? AND (lastTotpStep IS NULL OR lastTotpStep < ?)')
    .run(step, userId, step);
  return res.changes > 0;
}

export function deleteUserAccount(userId) {
  const d = ensureDb();
  d.prepare('DELETE FROM game_history WHERE userId = ?').run(userId);
  d.prepare('DELETE FROM password_resets WHERE userId = ?').run(userId);
  d.prepare('DELETE FROM claims WHERE userId = ?').run(userId);
  const res = d.prepare('DELETE FROM users WHERE id = ?').run(userId);
  return res.changes > 0;
}
