import crypto from 'node:crypto';

const COOKIE_NAME = 'pht_session';
const IS_PROD = process.env.NODE_ENV === 'production';

// Quand l'app est publiée en https, le cookie de session est toujours posé en Secure :
// même si un en-tête X-Forwarded-Proto manquait, il ne partira jamais en clair.
const HTTPS_PUBLIC = /^https:/i.test((process.env.PUBLIC_ORIGIN || '').trim());

function isSecureRequest(req) {
  return Boolean(req?.secure) || HTTPS_PUBLIC;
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

export function createToken(userId, ttlMs) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + ttlMs })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token) {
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
    return data.uid;
  } catch {
    return null;
  }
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

export function userIdFromCookieHeader(header) {
  return verifyToken(parseCookies(header)[COOKIE_NAME]);
}

export function setSessionCookie(req, res, userId, ttlMs) {
  const parts = [
    `${COOKIE_NAME}=${createToken(userId, ttlMs)}`,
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

// Limiteur simple en mémoire : N échecs max par IP sur une fenêtre glissante.
const failures = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;

export function isRateLimited(ip) {
  const entry = failures.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    failures.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordFailure(ip) {
  const now = Date.now();
  const entry = failures.get(ip);
  if (!entry || now - entry.first > WINDOW_MS) {
    failures.set(ip, { first: now, count: 1 });
  } else {
    entry.count += 1;
  }
}

export function clearFailures(ip) {
  failures.delete(ip);
}
