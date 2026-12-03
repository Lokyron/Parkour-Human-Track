import crypto from 'node:crypto';

const COOKIE_NAME = 'pht_session';
const IS_PROD = process.env.NODE_ENV === 'production';

// Hôte public servi en https (ex. chase.lokyron.fr), déduit de PUBLIC_ORIGIN.
const PUBLIC_HTTPS_HOST = (() => {
  const raw = (process.env.PUBLIC_ORIGIN || '').trim();
  if (!/^https:/i.test(raw)) return null;
  try {
    return new URL(raw).host.toLowerCase();
  } catch {
    return null;
  }
})();

// Le cookie est posé en Secure si la requête est déjà en https, ou si elle vise le
// domaine public — là, même sans X-Forwarded-Proto, la session ne doit pas partir en clair.
// Un accès direct en http sur l'IP du LXC reste utilisable pour les tests : le cookie
// y serait sinon refusé par le navigateur, et plus personne ne pourrait se connecter.
function isSecureRequest(req) {
  if (req?.secure) return true;
  if (!PUBLIC_HTTPS_HOST) return false;
  const host = String(req?.headers?.host || '').toLowerCase();
  return host === PUBLIC_HTTPS_HOST;
}

function requireEnv(name, devFallback) {
  const value = process.env[name];
  if (value && value.trim()) return value;
  if (IS_PROD) {
    console.error(`Variable d'environnement ${name} manquante : arrêt du serveur.`);
    process.exit(1);
  }
  console.warn(`[dev] ${name} non défini, valeur de développement utilisée.`);
  return devFallback;
}

const SESSION_SECRET = requireEnv('SESSION_SECRET', 'dev-secret-a-ne-pas-utiliser-en-prod');
const ADMIN_PASSWORD = requireEnv('ADMIN_PASSWORD', 'admin');

export const ADMIN_SESSION_MS = 7 * 24 * 3600 * 1000;
export const PLAYER_SESSION_MS = 12 * 3600 * 1000;

function sign(payload) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

export function createToken(userId, ttlMs, tokenVersion = 0) {
  const tv = Number.isInteger(tokenVersion) ? tokenVersion : Number(tokenVersion || 0);
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + ttlMs, tv })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyTokenPayload(token) {
  if (typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!data.uid || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    if (typeof data.tv !== 'number' || !Number.isInteger(data.tv)) return null;
    return { uid: data.uid, tv: data.tv, exp: data.exp };
  } catch {
    return null;
  }
}

export function verifyToken(token) {
  return verifyTokenPayload(token)?.uid || null;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function sessionFromCookieHeader(header) {
  return verifyTokenPayload(parseCookies(header)[COOKIE_NAME]);
}

export function userIdFromCookieHeader(header) {
  return verifyToken(parseCookies(header)[COOKIE_NAME]);
}

export function setSessionCookie(req, res, userId, ttlMs, tokenVersion = 0) {
  const parts = [
    `${COOKIE_NAME}=${createToken(userId, ttlMs, tokenVersion)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(ttlMs / 1000)}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  const parts = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function checkAdminPassword(candidate) {
  if (typeof candidate !== 'string') return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

// Limiteur simple en mémoire : N échecs max par clé sur une fenêtre glissante.
const failures = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;

export function isRateLimited(key, max = MAX_FAILURES) {
  const entry = failures.get(key);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    failures.delete(key);
    return false;
  }
  return entry.count >= max;
}

export function recordFailure(key, windowMs = WINDOW_MS) {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || now > entry.expiresAt) {
    failures.set(key, { first: now, expiresAt: now + windowMs, count: 1 });
  } else {
    entry.count += 1;
  }
}

export function clearFailures(key) {
  failures.delete(key);
}

export function purgeExpiredFailures(now = Date.now()) {
  let purged = 0;
  for (const [key, entry] of failures.entries()) {
    if (now > entry.expiresAt) {
      failures.delete(key);
      purged += 1;
    }
  }
  return purged;
}

export function getFailureMapSize() {
  return failures.size;
}

setInterval(() => {
  purgeExpiredFailures();
}, 5 * 60 * 1000).unref();
