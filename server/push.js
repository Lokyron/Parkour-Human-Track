import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './store.js';

const DEFAULT_RECORD_SIZE = 4096;
const PUSH_TIMEOUT_MS = 5000;
const DEFAULT_VAPID_SUBJECT = 'mailto:noreply@chase.lokyron.fr';

let db = null;
let activeDir = null;

function toBase64UrlClean(raw) {
  return String(raw || '')
    .trim()
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function ensurePushDb(customDir) {
  const dir = customDir || activeDir || DATA_DIR;
  if (db && activeDir === dir) return db;
  if (db) {
    db.close();
    db = null;
  }
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'games.db');
  db = new DatabaseSync(dbPath);
  activeDir = dir;
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      userId TEXT NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions (userId);
  `);
  return db;
}

export function generateVapidKeys() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  const uncompressedPub = Buffer.concat([Buffer.from([0x04]), x, y]);
  return {
    publicKey: uncompressedPub.toString('base64url'),
    privateKey: jwk.d,
  };
}

export function getVapidKeys(customDir) {
  const envPub = toBase64UrlClean(process.env.VAPID_PUBLIC_KEY);
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return {
      publicKey: envPub,
      privateKey: envPriv.startsWith('-----BEGIN') ? envPriv : toBase64UrlClean(envPriv),
    };
  }

  const dir = customDir || activeDir || DATA_DIR;
  const vapidFile = path.join(dir, 'vapid.json');
  if (fs.existsSync(vapidFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(vapidFile, 'utf-8'));
      if (parsed?.publicKey && parsed?.privateKey) {
        return {
          publicKey: toBase64UrlClean(parsed.publicKey),
          privateKey: String(parsed.privateKey).startsWith('-----BEGIN')
            ? String(parsed.privateKey)
            : toBase64UrlClean(parsed.privateKey),
        };
      }
    } catch (err) {
      console.error('Erreur lecture vapid.json, régénération:', err.message);
    }
  }

  fs.mkdirSync(dir, { recursive: true });
  const keys = generateVapidKeys();
  const tmp = `${vapidFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...keys, createdAt: Date.now() }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, vapidFile);
  return keys;
}

export function getVapidPublicKey(customDir) {
  return getVapidKeys(customDir).publicKey;
}

export function initPush({ dataDir } = {}) {
  const dir = dataDir || DATA_DIR;
  ensurePushDb(dir);
  getVapidKeys(dir);
}

export function closePushDb() {
  if (db) {
    db.close();
    db = null;
    activeDir = null;
  }
}

export function validatePushSubscription(body) {
  const src = body?.subscription && typeof body.subscription === 'object' ? body.subscription : body;
  const endpoint = typeof src?.endpoint === 'string' ? src.endpoint.trim() : '';
  const rawP256dh = src?.keys?.p256dh ?? src?.p256dh ?? '';
  const rawAuth = src?.keys?.auth ?? src?.auth ?? '';

  if (!endpoint || endpoint.length > 2048) {
    return { error: 'Endpoint push invalide.' };
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return { error: 'Endpoint push invalide.' };
  }
  if (url.protocol !== 'https:') {
    return { error: 'L’endpoint push doit utiliser HTTPS.' };
  }

  const p256dh = toBase64UrlClean(rawP256dh);
  const auth = toBase64UrlClean(rawAuth);
  const p256dhBuf = Buffer.from(p256dh, 'base64url');
  const authBuf = Buffer.from(auth, 'base64url');
  if (p256dhBuf.length !== 65 || p256dhBuf[0] !== 0x04) {
    return { error: 'Clé publique p256dh invalide.' };
  }
  if (authBuf.length !== 16) {
    return { error: 'Secret d’authentification push invalide.' };
  }

  return { endpoint, p256dh, auth };
}

export function savePushSubscription({ userId, endpoint, p256dh, auth }) {
  if (!userId || !endpoint || !p256dh || !auth) return false;
  const now = Date.now();
  ensurePushDb()
    .prepare(`
      INSERT INTO push_subscriptions (endpoint, p256dh, auth, userId, updatedAt)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        userId = excluded.userId,
        updatedAt = excluded.updatedAt
    `)
    .run(endpoint, p256dh, auth, userId, now);
  return true;
}

export function deletePushSubscription(endpoint, userId = null) {
  if (!endpoint) return false;
  const d = ensurePushDb();
  const res = userId
    ? d.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND userId = ?').run(endpoint, userId)
    : d.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  return res.changes > 0;
}

export function deletePushSubscriptionsForUser(userId) {
  if (!userId) return 0;
  const res = ensurePushDb()
    .prepare('DELETE FROM push_subscriptions WHERE userId = ?')
    .run(userId);
  return res.changes;
}

export function listPushSubscriptionsForUsers(userIds) {
  const uniqueIds = [...new Set((Array.isArray(userIds) ? userIds : [...(userIds || [])]).filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const placeholders = uniqueIds.map(() => '?').join(', ');
  return ensurePushDb()
    .prepare(`SELECT endpoint, p256dh, auth, userId, updatedAt FROM push_subscriptions WHERE userId IN (${placeholders})`)
    .all(...uniqueIds);
}

function buildVapidPrivateKeyObject(publicKeyB64, privateKeyRaw) {
  if (privateKeyRaw.startsWith('-----BEGIN')) {
    return crypto.createPrivateKey(privateKeyRaw);
  }
  const pubBuf = Buffer.from(toBase64UrlClean(publicKeyB64), 'base64url');
  if (pubBuf.length !== 65 || pubBuf[0] !== 0x04) {
    throw new Error('Clé publique VAPID invalide.');
  }
  const x = pubBuf.subarray(1, 33).toString('base64url');
  const y = pubBuf.subarray(33, 65).toString('base64url');
  const d = toBase64UrlClean(privateKeyRaw);
  return crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', x, y, d },
    format: 'jwk',
  });
}

export function createVapidJwt({
  endpoint,
  subject = (process.env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT).trim(),
  publicKey,
  privateKey,
  ttlSeconds = 12 * 3600,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  const url = new URL(endpoint);
  const audience = `${url.protocol}//${url.host}`;
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      aud: audience,
      exp: nowSeconds + ttlSeconds,
      sub: subject,
    })
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const keyObj = buildVapidPrivateKeyObject(publicKey, privateKey);
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${sig.toString('base64url')}`;
}

// Chiffrement Web Push aes128gcm conforme RFC 8291 (ECDH P-256 + HKDF-SHA256 + AES-128-GCM).
export function encryptWebPushPayload(payload, p256dh, auth) {
  const plaintext = Buffer.isBuffer(payload)
    ? payload
    : Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf-8');
  const uaPublicKey = Buffer.from(toBase64UrlClean(p256dh), 'base64url');
  const authSecret = Buffer.from(toBase64UrlClean(auth), 'base64url');

  if (uaPublicKey.length !== 65 || uaPublicKey[0] !== 0x04) {
    throw new Error('Clé publique abonné p256dh invalide.');
  }
  if (authSecret.length !== 16) {
    throw new Error('Secret auth abonné invalide.');
  }

  const asEcdh = crypto.createECDH('prime256v1');
  asEcdh.generateKeys();
  const asPublicKey = asEcdh.getPublicKey(null, 'uncompressed');
  const ecdhSecret = asEcdh.computeSecret(uaPublicKey);
  const salt = crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\x00', 'utf8'), uaPublicKey, asPublicKey]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));

  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\x00', 'utf8'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\x00', 'utf8'), 12)
  );

  // RFC 8188 : un unique enregistrement final terminé par le délimiteur 0x02.
  const paddedPlaintext = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(paddedPlaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(16 + 4 + 1 + asPublicKey.length);
  salt.copy(header, 0);
  header.writeUInt32BE(DEFAULT_RECORD_SIZE, 16);
  header.writeUInt8(asPublicKey.length, 20);
  asPublicKey.copy(header, 21);

  return {
    body: Buffer.concat([header, ciphertext, authTag]),
    salt,
    asPublicKey,
  };
}

export async function sendWebPush(subscription, payload, { ttl = 60, urgency = 'high', dataDir } = {}) {
  const { endpoint, p256dh, auth } = subscription;
  const { publicKey, privateKey } = getVapidKeys(dataDir);
  const jwt = createVapidJwt({ endpoint, publicKey, privateKey });
  const { body } = encryptWebPushPayload(payload, p256dh, auth);

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: urgency,
    },
    body,
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  });

  if (res.status === 404 || res.status === 410) {
    deletePushSubscription(endpoint);
    return { ok: false, status: res.status, removed: true };
  }
  return { ok: res.ok, status: res.status, removed: false };
}

export async function sendPushToUsers(userIds, payload, opts = {}) {
  const subs = listPushSubscriptionsForUsers(userIds);
  if (subs.length === 0) return { sent: 0, failed: 0, removed: 0 };

  const results = await Promise.allSettled(subs.map((sub) => sendWebPush(sub, payload, opts)));
  let sent = 0;
  let failed = 0;
  let removed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (r.value.ok) sent += 1;
      else failed += 1;
      if (r.value.removed) removed += 1;
    } else {
      failed += 1;
    }
  }
  return { sent, failed, removed };
}
