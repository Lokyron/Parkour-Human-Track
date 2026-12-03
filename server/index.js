import express from 'express';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import {
  closeStoreDb,
  generateGameCode,
  haversineMeters,
  loadStore,
  purgeInactiveGuests,
  saveStore,
} from './store.js';
import {
  BOOST_CATALOG,
  DEFAULT_SETTINGS,
  LIVES,
  MIN_PLAYERS,
  TIMEOUT_RULE,
  ZONE_DURATIONS,
  clearZoneTier,
  distanceTo,
  eliminate,
  evaluateEnd,
  isInPlay,
  isNear,
  isRallyPhase,
  mergeSettings,
  newTrackingState,
  randomCode,
  randomPointInCircle,
  recordTrackPoint,
  setPaused,
  spreadRandomPointsInCircle,
  tickZone,
  zoneAt,
} from './rules.js';
import { appendTracePoint, deleteTraces, flushTraces, purgeOldTraces, readTraces, readTracesSync } from './traces.js';
import { ackAlert, getPendingAlertsForUser, pushAlert, summarizeAlertsForGm } from './alerts.js';
import { sendMail } from './mailer.js';
import {
  ADMIN_SESSION_MS,
  PLAYER_SESSION_MS,
  clearFailures,
  clearSessionCookie,
  createToken,
  isRateLimited,
  recordFailure,
  sessionFromCookieHeader,
  setSessionCookie,
  verifyTokenPayload,
} from './auth.js';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpStep } from './totp.js';
import {
  addClaimMessage,
  authenticateAccount,
  changeUserPassword,
  consumePasswordResetToken,
  consumeTotpStep,
  createAccount,
  createClaim,
  createPasswordResetForUserId,
  createPasswordResetToken,
  deleteAllUserHistory,
  deleteUserAccount,
  deleteUserHistoryEntry,
  disableTotp,
  enableTotp,
  ensureGlobalAdmin,
  exportUserData,
  getClaimById,
  getRawUserById,
  getUserAggregateStats,
  getUserById,
  getUserHistory,
  initAccountsDb,
  listAllClaims,
  listRegisteredUsers,
  listUserClaims,
  migrateFromStore,
  purgeOldGameHistory,
  recordGameHistory,
  setPendingTotpSecret,
  updateClaim,
  updateUserAvatar,
  updateUserProfile,
  verifyUserPassword,
} from './accounts.js';
import {
  closePushDb,
  deletePushSubscription,
  deletePushSubscriptionsForUser,
  getVapidPublicKey,
  initPush,
  savePushSubscription,
  sendPushToUsers,
  validatePushSubscription,
} from './push.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;
const FINAL_SPRINT_WINDOW_MS = 5 * 60 * 1000; // 5 dernières minutes
const FINAL_SPRINT_PING_SEC = 60; // 1 minute
const UNREACHABLE_AFTER_MS = 45_000; // sous la durée du palier 1 : l'organisateur est prévenu avant toute escalade
const TRACE_FLUSH_MS = 5000;
const TRACE_PURGE_MS = 24 * 3600 * 1000;
const BEACON_TTL_MS = 90_000;
const PROXIMITY_CAPTURE_METERS = 10;
const PROXIMITY_GPS_FRESH_MS = 25_000;
const PROXIMITY_CONFIRM_TTL_MS = 15_000;
const EXPRESS_CREATE_LIMIT = 10;
const EXPRESS_PRESETS = {
  parc: { durationSeconds: 15 * 60, pingIntervalSeconds: 90, radiusMeters: 250, gameMode: 'classic' },
  quartier: { durationSeconds: 30 * 60, pingIntervalSeconds: 180, radiusMeters: 500, gameMode: 'classic' },
  zombie: { durationSeconds: 20 * 60, pingIntervalSeconds: 120, radiusMeters: 400, gameMode: 'zombie' },
};
const EXPRESS_FORCED_DEFAULTS = {
  organizerPlays: true,
  expressMode: true,
  minPlayers: 2,
  rallySeconds: 0,
  autoRevealStats: true,
  enableComms: false,
  proximityCaptureMode: 'confirm',
};
const NON_CRITICAL_ALERT_TYPES = new Set([
  'capture',
  'reinstated-other',
  'zone-shrink',
  'zone-changed',
  'boost-pickup',
]);
const PUSH_ALERT_TYPES = new Set(['game-paused', 'captured', 'infected', 'gm-announce']);
const EFFECT_DURATIONS_MS = {
  radar_reverse: { field: 'radarReverseUntil', durationMs: 15_000 },
  zone_shield: { field: 'zoneShieldUntil', durationMs: 45_000 },
  compass: { field: 'compassUntil', durationMs: 20_000 },
  spotlight: { field: 'spotlightUntil', durationMs: 25_000 },
  blackout: { field: 'blackoutUntil', durationMs: 20_000 },
  siren: { field: 'sirenUntil', durationMs: 10_000 },
};
const TIMED_EFFECT_FIELDS = Object.values(EFFECT_DURATIONS_MS).map((e) => e.field);
const BOOT_AT = Date.now();

const APP_VERSION = process.env.APP_VERSION || 'dev';

// URL publique servie par Nginx Proxy Manager (ex. https://chase.lokyron.fr).
const ALLOWED_ORIGIN = process.env.PUBLIC_ORIGIN
  ? process.env.PUBLIC_ORIGIN.trim().replace(/\/+$/, '')
  : null;
let publicUrl = null;
if (ALLOWED_ORIGIN) {
  try {
    publicUrl = new URL(ALLOWED_ORIGIN);
  } catch {
    console.error(`PUBLIC_ORIGIN invalide : ${ALLOWED_ORIGIN}`);
    process.exit(1);
  }
}
// Vrai quand l'app est censée être joignable en HTTPS : cookies Secure, HSTS, redirection.
const HTTPS_PUBLIC = publicUrl?.protocol === 'https:';
const HSTS_ENABLED = HTTPS_PUBLIC && process.env.HSTS !== 'off';
const HSTS_MAX_AGE = Number(process.env.HSTS_MAX_AGE || 15552000); // 180 jours

// Sources externes autorisées : fonds de carte Leaflet (tous en https).
const TILE_HOSTS = 'https://*.tile.openstreetmap.org https://server.arcgisonline.com';
// wss:// vers notre propre origine, pour les navigateurs qui ne font pas correspondre 'self'.
const WS_SELF = publicUrl ? `wss://${publicUrl.host} ws://${publicUrl.host}` : 'wss: ws:';
const CSP_BASE = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "script-src 'self'",
  // Leaflet et Tailwind posent des styles en ligne.
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${TILE_HOSTS}`,
  // Les tuiles sont aussi dans connect-src : le service worker les récupère en fetch(),
  // et dans un worker c'est connect-src qui tranche, pas img-src.
  `connect-src 'self' ${WS_SELF} ${TILE_HOSTS}`,
  // Flux de la caméra pour le scan de QR code et WebRTC.
  "media-src 'self' blob: mediastream:",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "form-action 'self'",
].join('; ');

// `upgrade-insecure-requests` ne part que sur une requête déjà en https.
// Envoyée sur un accès direct en http (http://10.1.20.115:3001), elle ferait réclamer
// les fichiers en https sur un port qui ne parle pas TLS : page blanche.
function cspFor(req) {
  return req.secure ? `${CSP_BASE}; upgrade-insecure-requests` : CSP_BASE;
}

const app = express();
app.disable('x-powered-by');
// Derrière Nginx Proxy Manager : fait confiance aux en-têtes X-Forwarded-* venant du réseau local.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback, linklocal, uniquelocal');
app.use(express.json({ limit: '20kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  // camera=(self) et microphone=(self) : scan QR et talkie-walkie / vidéo WebRTC.
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
  res.setHeader('Content-Security-Policy', cspFor(req));
  if (HSTS_ENABLED && req.secure) {
    res.setHeader('Strict-Transport-Security', `max-age=${HSTS_MAX_AGE}`);
  }
  next();
});

// Un visiteur arrivé en clair sur le domaine public est renvoyé en https.
// On ne touche pas aux accès directs par IP ni au healthcheck en loopback.
app.use((req, res, next) => {
  if (!HTTPS_PUBLIC || req.secure) return next();
  const host = (req.headers.host || '').toLowerCase();
  if (host !== publicUrl.host.toLowerCase()) return next();
  return res.redirect(308, `${ALLOWED_ORIGIN}${req.originalUrl}`);
});

// Refuse les connexions Socket.IO venant d'un autre site (le cookie de session y est lié).
function isOriginAllowed(origin, host) {
  if (!origin) return true; // clients non navigateurs
  if (ALLOWED_ORIGIN) return origin === ALLOWED_ORIGIN;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const server = http.createServer(app);
const io = new Server(server, {
  allowRequest: (req, callback) => {
    callback(null, isOriginAllowed(req.headers.origin, req.headers.host));
  },
});

let store;
try {
  store = loadStore();
  initAccountsDb();
  initPush();
  migrateFromStore(store);
  await ensureGlobalAdmin();
  purgeOldGameHistory();
} catch {
  process.exit(1);
}

function findUser(id) {
  if (!id) return null;
  return getUserById(id) || store.users.find((u) => u.id === id) || null;
}

function authenticateSession(cookieHeader) {
  const payload = sessionFromCookieHeader(cookieHeader);
  if (!payload) return null;
  const user = findUser(payload.uid);
  if (!user) return null;
  const expectedTv = user.guest ? 0 : Number(user.tokenVersion || 0);
  if (payload.tv !== expectedTv) return null;
  return user;
}

function publicUser(u) {
  return {
    id: u.id,
    firstName: u.firstName,
    lastName: u.lastName || '',
    pseudo: u.pseudo || u.firstName,
    avatarId: u.avatarId || 'ghost',
    platformRole: u.platformRole,
    isAdmin: Boolean(u.isAdmin),
    guest: Boolean(u.guest),
  };
}

function selfUser(u) {
  return {
    ...publicUser(u),
    email: u.email || '',
    phone: u.phone || '',
    totpEnabled: Boolean(u.totpEnabled),
  };
}

function isValidLatLng(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  );
}

function toFiniteCoord(raw) {
  if (raw === undefined || raw === null || typeof raw === 'boolean') return NaN;
  if (typeof raw === 'string' && raw.trim() === '') return NaN;
  return Number(raw);
}

function parseValidZone(zone) {
  if (!zone || typeof zone !== 'object') return null;
  const centerLat = toFiniteCoord(zone.centerLat);
  const centerLng = toFiniteCoord(zone.centerLng);
  const radiusMeters = toFiniteCoord(zone.radiusMeters);
  if (!isValidLatLng(centerLat, centerLng)) return null;
  if (!Number.isFinite(radiusMeters) || radiusMeters < 25 || radiusMeters > 20000) return null;
  return { centerLat, centerLng, radiusMeters };
}

function cleanNickname(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, 30);
}

function createGuestUser(req, res, nickname) {
  const now = Date.now();
  const user = {
    id: crypto.randomUUID(),
    firstName: nickname,
    lastName: '',
    pseudo: nickname,
    email: '',
    platformRole: 'participant',
    isAdmin: false,
    guest: true,
    createdAt: now,
    lastActiveAt: now,
  };
  store.users.push(user);
  setSessionCookie(req, res, user.id, PLAYER_SESSION_MS, 0);
  return user;
}

function createGameObject({ organizerId, name, settings, zone }) {
  let code = generateGameCode();
  while (store.games[code]) code = generateGameCode();
  const defaultName = settings.expressMode ? `Express ${code}` : `Chasse ${code}`;

  return {
    id: code,
    name: (String(name || '').trim() || defaultName).slice(0, 80),
    organizerId,
    gmUserId: settings.organizerPlays ? null : organizerId,
    gmHistory: [],
    settings,
    zone: zone || null,
    status: 'lobby',
    paused: false,
    pausedAt: null,
    winner: null,
    winReason: null,
    createdAt: Date.now(),
    startedAt: null,
    endsAt: null,
    lastPingAt: null,
    nextPingAt: null,
    players: {},
  };
}

// Identité déduite du cookie de session signé, jamais d'un id envoyé par le client.
app.use((req, _res, next) => {
  req.user = authenticateSession(req.headers.cookie);
  next();
});

function requireOrganizer(req, res, next) {
  if (!req.user || req.user.guest || req.user.platformRole !== 'organizer') {
    return res.status(403).json({ error: 'Un compte est requis pour organiser ou piloter une partie.' });
  }
  next();
}

function managerUserId(game) {
  if (!game) return null;
  if (game.gmUserId) return game.gmUserId;
  return game.organizerId || null;
}

function requireGameMaster(game, userId) {
  if (!game || !userId) return false;
  if (game.gmUserId) return game.gmUserId === userId;
  return game.organizerId === userId;
}

function newPlayer(user, gameRole, connected) {
  return {
    userId: user.id,
    firstName: user.firstName,
    lastName: user.lastName || '',
    pseudo: user.pseudo || user.firstName,
    avatarId: user.avatarId || 'ghost',
    phone: user.phone || '',
    gameRole: gameRole === 'hunted' ? 'hunted' : 'hunter',
    captured: false,
    captures: 0,
    infected: false,
    connected,
    distanceMeters: 0,
    nearMissCount: 0,
    outOfZone: false,
    outOfZoneCount: 0,
    lives: LIVES,
    eliminated: false,
    extracted: false,
    livePos: null,
    pingPos: null,
    rallyPoint: null,
    ...newTrackingState(),
  };
}

// Réglages de la partie (les anciennes parties n'ont pas de bloc settings).
function settingsOf(game) {
  if (!game.settings) {
    game.settings = mergeSettings({}, {
      durationSeconds: game.durationSeconds,
      pingIntervalSeconds: game.pingIntervalSeconds,
      nearMissRadiusMeters: game.nearMissRadiusMeters,
      huntedCount: game.huntedCount,
      organizerPlays: game.organizerPlays,
    });
    if (game.gmUserId || game.settings.organizerPlays === false) {
      game.settings.enableComms = true;
    }
  } else {
    if (!game.settings.gameMode) game.settings.gameMode = 'classic';
    if (!game.settings.rallyMode) game.settings.rallyMode = 'shared';
    if (!game.settings.reunionMode) game.settings.reunionMode = 'random';
    if (typeof game.settings.boostsEnabled !== 'boolean') game.settings.boostsEnabled = DEFAULT_SETTINGS.boostsEnabled;
    if (!Number.isFinite(game.settings.boostDropCount)) game.settings.boostDropCount = DEFAULT_SETTINGS.boostDropCount;
    if (typeof game.settings.autoRevealStats !== 'boolean') game.settings.autoRevealStats = DEFAULT_SETTINGS.autoRevealStats;
    if (typeof game.settings.enableComms !== 'boolean') {
      game.settings.enableComms = Boolean(game.gmUserId || game.settings.organizerPlays === false);
    }
    if (typeof game.settings.expressMode !== 'boolean') {
      game.settings.expressMode = DEFAULT_SETTINGS.expressMode;
    }
    if (!Number.isFinite(game.settings.minPlayers)) {
      game.settings.minPlayers = DEFAULT_SETTINGS.minPlayers;
    }
    if (!['off', 'confirm', 'instant'].includes(game.settings.proximityCaptureMode)) {
      game.settings.proximityCaptureMode = DEFAULT_SETTINGS.proximityCaptureMode;
    }
  }
  return game.settings;
}

function hasFreshPosition(player, now = Date.now()) {
  if (!player?.livePos) return false;
  if (!isValidLatLng(Number(player.livePos.lat), Number(player.livePos.lng))) return false;
  const updatedAt = Number.isFinite(player.livePos.updatedAt)
    ? player.livePos.updatedAt
    : Number(player.lastSeenAt || 0);
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return false;
  return now - updatedAt <= PROXIMITY_GPS_FRESH_MS;
}

function computeProximityTargets(game, viewerPlayer, now = Date.now(), profiles = null) {
  if (!game || game.status !== 'running' || game.paused || isRallyPhase(game, now)) return [];
  const s = settingsOf(game);
  if (s.proximityCaptureMode === 'off') return [];
  if (!viewerPlayer || viewerPlayer.gameRole !== 'hunter' || !isInPlay(viewerPlayer) || viewerPlayer.paused) {
    return [];
  }
  if (viewerPlayer.activeEffects?.blackoutUntil > now) return [];
  if (!hasFreshPosition(viewerPlayer, now)) return [];

  const targets = [];
  for (const p of Object.values(game.players || {})) {
    if (p.userId === viewerPlayer.userId) continue;
    if (p.gameRole !== 'hunted' || p.captured || !isInPlay(p) || p.paused) continue;
    if (!hasFreshPosition(p, now)) continue;
    const dist = haversineMeters(
      Number(viewerPlayer.livePos.lat),
      Number(viewerPlayer.livePos.lng),
      Number(p.livePos.lat),
      Number(p.livePos.lng)
    );
    if (!Number.isFinite(dist) || dist > PROXIMITY_CAPTURE_METERS) continue;
    const pendingReq = game._pendingCaptures?.[p.userId];
    const profile = profiles?.get(p.userId);
    targets.push({
      userId: p.userId,
      pseudo: profile?.pseudo || p.pseudo || p.firstName,
      distanceMeters: Math.round(dist),
      pending: Boolean(pendingReq && pendingReq.expiresAt > now),
    });
  }
  targets.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return targets;
}

function proximityTargetsKey(targets) {
  if (!Array.isArray(targets) || targets.length === 0) return '';
  return targets.map((t) => `${t.userId}:${t.distanceMeters}:${t.pending ? 1 : 0}`).join('|');
}

function makeInventoryItem(kind) {
  const meta = BOOST_CATALOG[kind];
  if (!meta) return null;
  return { id: randomCode(6), kind: meta.kind, label: meta.label, desc: meta.desc };
}

function makeDrop(kind, lat, lng, now = Date.now()) {
  const meta = BOOST_CATALOG[kind];
  if (!meta) return null;
  return {
    id: randomCode(6),
    kind: meta.kind,
    category: meta.category,
    lat,
    lng,
    createdAt: now,
  };
}

function applyTimedEffect(player, kind, now = Date.now()) {
  const spec = EFFECT_DURATIONS_MS[kind];
  if (!spec) return false;
  if (!player.activeEffects || typeof player.activeEffects !== 'object') player.activeEffects = {};
  player.activeEffects[spec.field] = now + spec.durationMs;
  return true;
}

function bearingDegrees(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

function assignCaptureCode(game, player) {
  if (player.captureCode) return player.captureCode;
  const used = new Set(Object.values(game.players || {}).map((x) => x.captureCode).filter(Boolean));
  let code = randomCode(6);
  while (used.has(code)) code = randomCode(6);
  player.captureCode = code;
  return code;
}

function clearNearState(game, player) {
  player._nearState = {};
  for (const other of Object.values(game.players || {})) {
    if (other._nearState) delete other._nearState[player.userId];
  }
}

function getGmLivePos(game) {
  if (!game) return null;
  if (game.gmLivePos && isValidLatLng(game.gmLivePos.lat, game.gmLivePos.lng)) {
    return game.gmLivePos;
  }
  const mgrId = managerUserId(game);
  const mgrPlayer = mgrId ? game.players?.[mgrId] : null;
  if (mgrPlayer?.livePos && isValidLatLng(mgrPlayer.livePos.lat, mgrPlayer.livePos.lng)) {
    return mgrPlayer.livePos;
  }
  return null;
}

function syncReunionForMode(game, prevMode, patch = {}) {
  const mode = settingsOf(game).reunionMode;
  if (patch.reunionMode === 'random') {
    game.manualReunionPoint = null;
    if (game.status === 'lobby') {
      game.reunionPoint = null;
    } else if (
      game.status === 'running' &&
      (prevMode !== 'random' || !game.reunionPoint || Object.keys(patch).length === 1) &&
      game.zone
    ) {
      game.reunionPoint = randomPointInCircle(game.zone.centerLat, game.zone.centerLng, game.zone.radiusMeters * 0.8);
    }
  } else if (patch.reunionMode === 'manual') {
    if (game.manualReunionPoint) {
      game.reunionPoint = game.manualReunionPoint;
    } else if (game.status === 'lobby') {
      game.reunionPoint = null;
    }
  } else if (patch.reunionMode === 'gm' || mode === 'gm') {
    if (patch.reunionMode === 'gm') {
      game.manualReunionPoint = null;
      const gmPos = getGmLivePos(game);
      game.reunionPoint = gmPos ? { lat: gmPos.lat, lng: gmPos.lng } : null;
    }
  }
}

function handleGmPosition(game, latN, lngN, accuracy, now = Date.now()) {
  game.gmLivePos = {
    lat: latN,
    lng: lngN,
    accuracy: Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
    updatedAt: now,
  };
  if (settingsOf(game).reunionMode !== 'gm') return false;
  game.reunionPoint = { lat: latN, lng: lngN };
  if ((game.status === 'running' && !game.paused) || (game.status === 'finished' && !game.revealed)) {
    const tol = settingsOf(game).pointToleranceMeters;
    for (const p of Object.values(game.players || {})) {
      if (p.livePos) p.atReunion = isNear(p.livePos, game.reunionPoint, tol);
    }
  }
  return true;
}

function getEffectivePingIntervalSec(game, now = Date.now()) {
  const s = settingsOf(game);
  if (isFinalSprint(game, now)) return Math.min(s.pingIntervalSeconds, FINAL_SPRINT_PING_SEC);
  return s.pingIntervalSeconds;
}

function isFinalSprint(game, now = Date.now()) {
  return Boolean(game.status === 'running' && game.endsAt && game.endsAt - now <= FINAL_SPRINT_WINDOW_MS);
}

function pointView(point, viewerPos) {
  if (!point) return null;
  return { lat: point.lat, lng: point.lng, distanceMeters: distanceTo(viewerPos, point) };
}

// Alerte de proximité du chassé.
//
// On ne renvoie **jamais** la distance exacte, seulement un palier. Avec une distance au
// mètre près, deux relevés depuis deux positions connues suffisent à situer le chasseur par
// intersection de cercles : le chassé saurait où il est, ce qui est exactement l'inverse de
// l'effet recherché. Un palier ne donne qu'un anneau, et il se périme dès que l'autre bouge.
const PROXIMITY_BANDS = [2, 5, 10, 25];

function proximityBandFor(game, viewer, viewerPos) {
  if (game.paused) return 0;
  if (game.status !== 'running' || !viewerPos) return null;
  if (!viewer || viewer.gameRole !== 'hunted' || !isInPlay(viewer) || viewer.paused) return null;

  let nearest = Infinity;
  for (const p of Object.values(game.players)) {
    if (p.gameRole !== 'hunter' || !p.livePos || !isInPlay(p) || p.paused) continue;
    const d = haversineMeters(viewerPos.lat, viewerPos.lng, p.livePos.lat, p.livePos.lng);
    if (d < nearest) nearest = d;
  }
  if (!Number.isFinite(nearest)) return null;

  for (const band of PROXIMITY_BANDS) {
    if (nearest <= band) return band;
  }
  return null;
}

function buildPlayerProfileMap(game) {
  const profiles = new Map();
  for (const p of Object.values(game?.players || {})) {
    const user = findUser(p.userId);
    profiles.set(p.userId, {
      pseudo: p.pseudo || user?.pseudo || p.firstName,
      avatarId: p.avatarId || user?.avatarId || 'ghost',
      guest: Boolean(user?.guest),
      phone: p.phone || user?.phone || '',
    });
  }
  return profiles;
}

function canViewerSeeLivePos(game, viewerUserId, targetPlayer, now = Date.now()) {
  if (game.status === 'finished') return true;
  const s = settingsOf(game);
  const viewerPlayer = game.players[viewerUserId];
  const isManager = requireGameMaster(game, viewerUserId);
  const isSpectator = isManager && !viewerPlayer;
  const viewerRole = viewerPlayer?.gameRole || null;
  const viewerOut = Boolean(viewerPlayer && !isInPlay(viewerPlayer));
  const isEliminatedSpectator = Boolean(s.spectatorEnabled && viewerOut);
  const viewerHasBlackout = Boolean(
    viewerPlayer && viewerPlayer.activeEffects?.blackoutUntil > now
  );
  if (viewerHasBlackout) return targetPlayer.userId === viewerUserId;
  if (targetPlayer.userId === viewerUserId) return true;
  if (isSpectator || isEliminatedSpectator) return true;
  const targetSpotlit = Boolean(isInPlay(targetPlayer) && targetPlayer.activeEffects?.spotlightUntil > now);
  if (targetSpotlit && Boolean(viewerPlayer) && isInPlay(viewerPlayer)) return true;
  if (viewerRole === 'hunter' && targetPlayer.gameRole === 'hunter' && isInPlay(targetPlayer)) return true;
  const viewerHasRadarReverse = Boolean(
    viewerPlayer &&
    viewerRole === 'hunted' &&
    isInPlay(viewerPlayer) &&
    viewerPlayer.activeEffects?.radarReverseUntil > now
  );
  if (viewerHasRadarReverse && targetPlayer.gameRole === 'hunter' && isInPlay(targetPlayer)) return true;
  return false;
}

function sanitizeGameForUser(game, viewerUserId, playerProfiles = null) {
  const now = Date.now();
  const effectiveNow = game.paused && Number.isFinite(game.pausedAt) ? Math.min(now, game.pausedAt) : now;
  const s = settingsOf(game);
  const isFinished = game.status === 'finished';
  const viewerPlayer = game.players[viewerUserId];
  const isManager = requireGameMaster(game, viewerUserId);
  // Un organisateur qui joue voit la partie comme un joueur.
  const isSpectator = isManager && !viewerPlayer;
  const viewerRole = viewerPlayer?.gameRole || null;
  const viewerOut = Boolean(viewerPlayer && !isInPlay(viewerPlayer));
  const isEliminatedSpectator = Boolean(s.spectatorEnabled && viewerOut);
  const viewerPos = viewerPlayer?.livePos || null;
  const revealed = Boolean(game.revealed);
  const viewerHasBlackout = Boolean(
    viewerPlayer && !isFinished && viewerPlayer.activeEffects?.blackoutUntil > effectiveNow
  );
  const profiles = playerProfiles || buildPlayerProfileMap(game);
  const rawPendingForViewer =
    game.status === 'running' &&
    !game.paused &&
    s.proximityCaptureMode !== 'off' &&
    viewerPlayer?.gameRole === 'hunted' &&
    isInPlay(viewerPlayer) &&
    !viewerPlayer.paused
      ? game._pendingCaptures?.[viewerUserId]
      : null;
  const pendingCaptureRequestForSelf =
    rawPendingForViewer && rawPendingForViewer.expiresAt > now
      ? {
          requestId: rawPendingForViewer.requestId,
          hunterId: rawPendingForViewer.hunterId,
          hunterPseudo: rawPendingForViewer.hunterPseudo,
          distanceMeters: rawPendingForViewer.distanceMeters,
          expiresAt: rawPendingForViewer.expiresAt,
        }
      : null;

  const players = Object.values(game.players).map((p) => {
    const isSelf = p.userId === viewerUserId;
    const visibleTarget = isInPlay(p) || isFinished || isSpectator || isEliminatedSpectator || isSelf;
    const canSeeLive = canViewerSeeLivePos(game, viewerUserId, p, effectiveNow);
    const livePos = canSeeLive ? p.livePos || null : null;
    const pingPos = visibleTarget ? p.pingPos || null : null;

    let distanceFromViewerMeters = null;
    if (viewerPos && !isSelf) {
      const target = canSeeLive ? livePos : pingPos;
      if (target) distanceFromViewerMeters = distanceTo(viewerPos, target);
    }

    const profile = profiles.get(p.userId);

    return {
      userId: p.userId,
      firstName: p.firstName,
      lastName: p.lastName,
      pseudo: profile?.pseudo || p.pseudo || p.firstName,
      phone: isManager ? (profile?.phone ?? p.phone ?? '') : undefined,
      guest: Boolean(profile?.guest),
      avatarId: profile?.avatarId || p.avatarId || 'ghost',
      gameRole: p.gameRole,
      captured: Boolean(p.captured),
      captures: p.captures || 0,
      infected: Boolean(p.infected),
      capturedAt: p.capturedAt || null,
      capturedByName: p.capturedBy ? game.players[p.capturedBy]?.firstName || null : null,
      eliminated: Boolean(p.eliminated),
      eliminationReason: p.eliminationReason || null,
      extracted: Boolean(p.extracted),
      lives: p.lives ?? LIVES,
      connected: Boolean(p.connected),
      outOfZone: Boolean(p.outOfZone),
      outOfZoneCount: p.outOfZoneCount || 0,
      atRally: Boolean(p.atRally),
      distanceMeters: Math.round(p.distanceMeters || 0),
      nearMissCount: revealed || isSpectator ? p.nearMissCount || 0 : undefined,
      stats: revealed ? p.stats || null : undefined,
      traceCount: revealed ? p.traceCount || 0 : undefined,
      atReunion: isFinished || isSelf || isSpectator ? Boolean(p.atReunion) : undefined,
      paused: Boolean(p.paused),
      // Détresse : objet complet pour l'organisateur (même s'il joue : la sécurité prime, et le joueur en détresse
      // est sorti du jeu) et l'intéressé, sans position pour les autres.
      help: p.help
        ? isManager || isSelf
          ? p.help
          : { firstName: p.firstName, at: p.help.at }
        : null,
      techPause: p.techPause && (isManager || isSelf) ? p.techPause : null,
      lastSeenAt: isSpectator ? p.lastSeenAt || 0 : undefined,
      zoneFrozen: isSpectator || isSelf ? Boolean(p.zoneFrozen) : undefined,
      // Palier et chrono : pour le joueur lui-même uniquement (reconnexion), pas pour les autres.
      zoneTier: isSelf ? p.zoneTier || 0 : undefined,
      zoneDeadlineAt: isSelf ? p.zoneDeadlineAt || null : undefined,
      pendingCaptureRequest: isSelf ? pendingCaptureRequestForSelf : undefined,
      distanceFromViewerMeters,
      livePos,
      pingPos,
    };
  });

  const zoneNow = zoneAt(game, now);
  const seeRally =
    game.status === 'running' &&
    isRallyPhase(game, effectiveNow) &&
    (isSpectator || isEliminatedSpectator || viewerRole === 'hunter');
  const seeExtraction =
    isFinished || isSpectator || isEliminatedSpectator || (viewerRole === 'hunted' && viewerPlayer && isInPlay(viewerPlayer));
  const seeReunion = isFinished || isSpectator || viewerOut || (game.status === 'lobby' && isManager);
  const canSeeBeacons = Boolean(!viewerHasBlackout && viewerRole === 'hunter' && viewerPlayer && isInPlay(viewerPlayer));
  const activeBeacons = canSeeBeacons && Array.isArray(game._beacons)
    ? game._beacons.filter((b) => b.expiresAt > effectiveNow)
    : [];
  const canSeeDropKind = isSpectator || isFinished;
  const dropsView =
    viewerHasBlackout || game.status !== 'running'
      ? []
      : (Array.isArray(game.drops) ? game.drops : []).map((d) => {
          const meta = BOOST_CATALOG[d.kind];
          return {
            id: d.id,
            lat: d.lat,
            lng: d.lng,
            category: d.category || meta?.category || 'bonus',
            distanceMeters: distanceTo(viewerPos, d),
            ...(canSeeDropKind
              ? { kind: d.kind, label: meta?.label || d.kind, desc: meta?.desc || '' }
              : {}),
          };
        });
  const canSeeDecoys =
    !viewerHasBlackout &&
    game.status === 'running' &&
    (isSpectator ||
      isEliminatedSpectator ||
      Boolean(viewerRole === 'hunter' && viewerPlayer && isInPlay(viewerPlayer)));
  const activeDecoys =
    !viewerHasBlackout && game.status === 'running' && Array.isArray(game._decoys)
      ? game._decoys.filter((d) => d.expiresAt > effectiveNow)
      : [];
  const decoysView = activeDecoys
    .filter((d) => canSeeDecoys || d.userId === viewerUserId)
    .map((d) => ({
      id: d.id,
      lat: d.lat,
      lng: d.lng,
      pingedAt: d.createdAt,
      expiresAt: d.expiresAt,
      pingPos: { lat: d.lat, lng: d.lng, pingedAt: d.createdAt },
      firstName: d.firstName,
      pseudo: d.pseudo,
      distanceMeters: distanceTo(viewerPos, d),
      ...(isSpectator || d.userId === viewerUserId ? { isDecoy: true, userId: d.userId } : {}),
    }));
  const fx = viewerPlayer?.activeEffects || {};
  let compassTarget = null;
  if (
    !viewerHasBlackout &&
    game.status === 'running' &&
    viewerPlayer &&
    isInPlay(viewerPlayer) &&
    viewerPos &&
    fx.compassUntil > effectiveNow
  ) {
    let nearestHunted = null;
    let nearestDist = Infinity;
    for (const p of Object.values(game.players)) {
      if (p.userId === viewerUserId) continue;
      if (p.gameRole !== 'hunted' || !isInPlay(p) || p.paused || !p.livePos) continue;
      const d = haversineMeters(viewerPos.lat, viewerPos.lng, p.livePos.lat, p.livePos.lng);
      if (d < nearestDist) {
        nearestDist = d;
        nearestHunted = p;
      }
    }
    if (nearestHunted) {
      compassTarget = {
        distanceMeters: Math.round(nearestDist),
        bearingDeg: bearingDegrees(
          viewerPos.lat,
          viewerPos.lng,
          nearestHunted.livePos.lat,
          nearestHunted.livePos.lng
        ),
      };
    }
  }
  const myEffects = {
    ghostNextPing: Boolean(fx.ghostNextPing),
    radarReverseUntil: fx.radarReverseUntil > effectiveNow ? fx.radarReverseUntil : null,
    zoneShieldUntil: fx.zoneShieldUntil > effectiveNow ? fx.zoneShieldUntil : null,
    compassUntil: fx.compassUntil > effectiveNow ? fx.compassUntil : null,
    spotlightUntil: fx.spotlightUntil > effectiveNow ? fx.spotlightUntil : null,
    blackoutUntil: fx.blackoutUntil > effectiveNow ? fx.blackoutUntil : null,
    sirenUntil: fx.sirenUntil > effectiveNow ? fx.sirenUntil : null,
    compassTarget,
  };
  const visiblePlayers = viewerHasBlackout
    ? players.filter((p) => p.userId === viewerUserId)
    : players;
  const myRallyPoint =
    viewerRole === 'hunter' && s.rallyMode === 'individual'
      ? viewerPlayer?.rallyPoint || game.rallyPoint
      : game.rallyPoint;
  const rallyPoints =
    seeRally && isSpectator && s.rallyMode === 'individual'
      ? Object.values(game.players)
          .filter((p) => p.gameRole === 'hunter' && (p.rallyPoint || game.rallyPoint))
          .map((p) => {
            const pt = p.rallyPoint || game.rallyPoint;
            return {
              userId: p.userId,
              firstName: p.firstName,
              lat: pt.lat,
              lng: pt.lng,
              atRally: Boolean(p.atRally),
            };
          })
      : undefined;

  const proximityBand = proximityBandFor(game, viewerPlayer, viewerPos);
  if (viewerPlayer && viewerPlayer.gameRole === 'hunted') {
    viewerPlayer._lastProximityBand = proximityBand;
  }
  const proximityTargets = computeProximityTargets(game, viewerPlayer, now, profiles);
  if (viewerPlayer && viewerPlayer.gameRole === 'hunter') {
    viewerPlayer._lastProximityTargetsKey = proximityTargetsKey(proximityTargets);
  }

  return {
    id: game.id,
    name: game.name,
    organizerId: game.organizerId,
    gmUserId: game.gmUserId ?? null,
    gmHistory: game.gmHistory || [],
    canManage: isManager,
    alertsSummary: isManager ? summarizeAlertsForGm(game) : undefined,
    // Palier de proximité du chasseur le plus proche, pour le chassé seul. Jamais de distance
    // exacte, jamais de direction : il sait qu'on le serre, pas d'où ça vient.
    proximityBand,
    proximityTargets,
    settings: s,
    pingIntervalSeconds: s.pingIntervalSeconds,
    currentPingIntervalSeconds: getEffectivePingIntervalSec(game, effectiveNow),
    isFinalSprint: isFinalSprint(game, effectiveNow),
    durationSeconds: s.durationSeconds,
    nearMissRadiusMeters: s.nearMissRadiusMeters,
    huntedCount: s.huntedCount,
    organizerPlays: s.organizerPlays,
    zone: game.zone || null,
    zoneNow,
    status: game.status,
    paused: Boolean(game.paused),
    pausedAt: game.pausedAt || null,
    phase: game.status === 'running' ? (isRallyPhase(game, effectiveNow) ? 'rally' : 'hunt') : game.status,
    revealed,
    revealedAt: game.revealedAt || null,
    revealedBy: game.revealedBy || null,
    winner: game.winner || null,
    winReason: game.winReason || null,
    timeoutRule: TIMEOUT_RULE,
    startedAt: game.startedAt || null,
    huntStartsAt: game.huntStartsAt || null,
    endsAt: game.endsAt || null,
    lastPingAt: game.lastPingAt || null,
    nextPingAt: game.nextPingAt || null,
    rallyPoint: seeRally ? pointView(myRallyPoint, viewerPos) : null,
    rallyPoints,
    extraction:
      game.extractionPoint && seeExtraction && (isFinished || effectiveNow >= game.extractionAppearsAt)
        ? { ...pointView(game.extractionPoint, viewerPos), appearsAt: game.extractionAppearsAt }
        : null,
    extractionAppearsAt: s.extractionEnabled ? game.extractionAppearsAt || null : null,
    reunionPoint: seeReunion ? pointView(game.reunionPoint || game.manualReunionPoint, viewerPos) : null,
    manualReunionPoint: isManager ? game.manualReunionPoint || null : null,
    beacons: activeBeacons,
    drops: dropsView,
    decoys: decoysView,
    myInventory: Array.isArray(viewerPlayer?.inventory) ? viewerPlayer.inventory : [],
    myEffects,
    myCaptureCode:
      viewerPlayer?.gameRole === 'hunted' && isInPlay(viewerPlayer) && game.status === 'running'
        ? viewerPlayer.captureCode || null
        : null,
    players: visiblePlayers,
  };
}

function buildAdminStats() {
  const allGames = Object.values(store.games);
  let lobbyGames = 0;
  let runningGames = 0;
  let finishedGames = 0;
  let connectedPlayers = 0;

  const games = allGames
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map((g) => {
      if (g.status === 'lobby') lobbyGames += 1;
      else if (g.status === 'running') runningGames += 1;
      else if (g.status === 'finished') finishedGames += 1;
      const plist = Object.values(g.players || {});
      const online = plist.filter((p) => p.connected).length;
      connectedPlayers += online;
      return {
        id: g.id,
        name: g.name,
        status: g.status,
        playerCount: plist.length,
        connectedCount: online,
        createdAt: g.createdAt,
        startedAt: g.startedAt || null,
      };
    });

  const claims = listAllClaims();
  const openClaims = claims.filter((c) => c.status !== 'resolved').length;

  return {
    totalGames: allGames.length,
    lobbyGames,
    runningGames,
    finishedGames,
    connectedPlayers,
    registeredUsers: listRegisteredUsers().length,
    openClaims,
    games,
  };
}

const ADMIN_STATS_THROTTLE_MS = 3000;
let lastAdminStatsAt = 0;
let adminStatsTimer = null;

function broadcastAdminStats() {
  const adminRoom = io.sockets.adapter.rooms.get('admin:global');
  if (!adminRoom || adminRoom.size === 0) {
    if (adminStatsTimer) {
      clearTimeout(adminStatsTimer);
      adminStatsTimer = null;
    }
    return;
  }
  const now = Date.now();
  const elapsed = now - lastAdminStatsAt;
  if (elapsed >= ADMIN_STATS_THROTTLE_MS) {
    if (adminStatsTimer) {
      clearTimeout(adminStatsTimer);
      adminStatsTimer = null;
    }
    lastAdminStatsAt = now;
    io.to('admin:global').emit('admin:stats', buildAdminStats());
    return;
  }
  if (!adminStatsTimer) {
    adminStatsTimer = setTimeout(() => {
      adminStatsTimer = null;
      const currentRoom = io.sockets.adapter.rooms.get('admin:global');
      if (!currentRoom || currentRoom.size === 0) return;
      lastAdminStatsAt = Date.now();
      io.to('admin:global').emit('admin:stats', buildAdminStats());
    }, ADMIN_STATS_THROTTLE_MS - elapsed);
    adminStatsTimer.unref?.();
  }
}

function broadcastGame(gameId) {
  const game = store.games[gameId];
  if (!game) return;
  const room = io.sockets.adapter.rooms.get(`game:${gameId}`);
  if (!room || room.size === 0) return;
  const playerProfiles = buildPlayerProfileMap(game);
  for (const socketId of room) {
    const sock = io.sockets.sockets.get(socketId);
    if (!sock) continue;
    sock.emit('game:state', sanitizeGameForUser(game, sock.data.userId, playerProfiles));
  }
}

function buildPositionsForViewer(game, viewerUserId, now = Date.now()) {
  const s = settingsOf(game);
  const viewerPlayer = game.players[viewerUserId];
  const isManager = requireGameMaster(game, viewerUserId);
  const isSpectator = isManager && !viewerPlayer;
  const viewerOut = Boolean(viewerPlayer && !isInPlay(viewerPlayer));
  const isEliminatedSpectator = Boolean(s.spectatorEnabled && viewerOut);
  const viewerPos = viewerPlayer?.livePos || null;
  const viewerHasBlackout = Boolean(
    viewerPlayer && game.status !== 'finished' && viewerPlayer.activeEffects?.blackoutUntil > now
  );

  const positions = [];
  for (const p of Object.values(game.players)) {
    const isSelf = p.userId === viewerUserId;
    if (viewerHasBlackout && !isSelf) continue;
    const visibleTarget = isInPlay(p) || game.status === 'finished' || isSpectator || isEliminatedSpectator || isSelf;
    if (!visibleTarget) continue;

    const canSeeLive = canViewerSeeLivePos(game, viewerUserId, p, now);
    const livePos = canSeeLive ? p.livePos || null : null;
    const pingPos = p.pingPos || null;
    if (!livePos && !pingPos) continue;

    let distanceFromViewerMeters = null;
    if (viewerPos && !isSelf) {
      const target = canSeeLive ? livePos : pingPos;
      if (target) distanceFromViewerMeters = distanceTo(viewerPos, target);
    }

    positions.push({
      userId: p.userId,
      livePos,
      pingPos,
      distanceMeters: Math.round(p.distanceMeters || 0),
      distanceFromViewerMeters,
      ...(isSpectator ? { lastSeenAt: p.lastSeenAt || 0 } : {}),
    });
  }
  return positions;
}

function broadcastPositionDelta(game, movedPlayer, now = Date.now()) {
  const room = io.sockets.adapter.rooms.get(`game:${game.id}`);
  if (!room || room.size === 0) return;

  let playerProfiles = null;
  for (const sid of room) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const viewerId = sock.data.userId;
    const viewerPlayer = game.players[viewerId];
    const isManager = requireGameMaster(game, viewerId);
    if (!viewerPlayer && !isManager) continue;

    let sentFullState = false;
    if (viewerPlayer && viewerPlayer.gameRole === 'hunted' && isInPlay(viewerPlayer) && !viewerPlayer.paused) {
      const band = proximityBandFor(game, viewerPlayer, viewerPlayer.livePos);
      if (band !== (viewerPlayer._lastProximityBand ?? null)) {
        viewerPlayer._lastProximityBand = band;
        if (!playerProfiles) playerProfiles = buildPlayerProfileMap(game);
        sock.emit('game:state', sanitizeGameForUser(game, viewerId, playerProfiles));
        sentFullState = true;
      }
    } else if (viewerPlayer && viewerPlayer.gameRole === 'hunter' && isInPlay(viewerPlayer) && !viewerPlayer.paused) {
      const compassActive = Boolean(
        movedPlayer.gameRole === 'hunted' && viewerPlayer.activeEffects?.compassUntil > now
      );
      let proxChanged = false;
      if (settingsOf(game).proximityCaptureMode !== 'off') {
        if (!playerProfiles) playerProfiles = buildPlayerProfileMap(game);
        const targets = computeProximityTargets(game, viewerPlayer, now, playerProfiles);
        if (proximityTargetsKey(targets) !== (viewerPlayer._lastProximityTargetsKey ?? '')) {
          proxChanged = true;
        }
      }
      if (compassActive || proxChanged) {
        if (!playerProfiles) playerProfiles = buildPlayerProfileMap(game);
        sock.emit('game:state', sanitizeGameForUser(game, viewerId, playerProfiles));
        sentFullState = true;
      }
    }

    if (!sentFullState && canViewerSeeLivePos(game, viewerId, movedPlayer, now)) {
      sock.emit('game:positions', {
        gameId: game.id,
        serverNow: now,
        positions: buildPositionsForViewer(game, viewerId, now),
      });
    }
  }
}

function emitToUser(gameId, userId, event, payload) {
  const room = io.sockets.adapter.rooms.get(`game:${gameId}`);
  if (!room) return;
  for (const sid of room) {
    const s = io.sockets.sockets.get(sid);
    if (s?.data.userId === userId) s.emit(event, payload);
  }
}

function sendAlert({ game, targets, type, title, body, payload = null, critical }) {
  const isCritical = typeof critical === 'boolean' ? critical : !NON_CRITICAL_ALERT_TYPES.has(type);
  const enrichedPayload = payload ? { ...payload, critical: isCritical } : { critical: isCritical };
  const alert = pushAlert({
    game,
    targets,
    type,
    title,
    body,
    payload: enrichedPayload,
    emitToUser: (gId, uid, ev, wire) => emitToUser(gId, uid, ev, { ...wire, critical: isCritical }),
  });
  if (alert && PUSH_ALERT_TYPES.has(type)) {
    void sendPushToUsers(alert.targets, {
      type,
      title: alert.title,
      body: alert.body,
      gameId: game.id,
      alertId: alert.id,
      tag: `${game.id}:${type}`,
      critical: true,
    }).catch((err) => console.error('Erreur envoi push alerte:', err.message));
  }
  return alert;
}

function pingHuntedPlayers(game, now = Date.now()) {
  for (const player of Object.values(game.players)) {
    if (player.gameRole === 'hunted' && isInPlay(player) && !player.paused && player.livePos) {
      if (player.activeEffects?.ghostNextPing) {
        delete player.activeEffects.ghostNextPing;
        continue;
      }
      player.pingPos = { lat: player.livePos.lat, lng: player.livePos.lng, pingedAt: now };
    }
  }
  game.lastPingAt = now;
}

function triggerHuntedPing(game, now = Date.now()) {
  pingHuntedPlayers(game, now);
  game.nextPingAt = now + getEffectivePingIntervalSec(game, now) * 1000;
  saveStore(store);
}

function finishGame(game, winner, reason) {
  const now = Date.now();
  const autoReveal = Boolean(settingsOf(game).autoRevealStats);
  game.status = 'finished';
  game.paused = false;
  game.pausedAt = null;
  game._beacons = [];
  game._decoys = [];
  game._pendingCaptures = {};
  game.drops = [];
  game.winner = winner;
  game.winReason = reason;
  game.nextPingAt = null;
  game.finishedAt = now;
  game.revealed = autoReveal;
  game.revealedAt = autoReveal ? now : null;
  game.revealedBy = autoReveal ? 'auto' : null;
  for (const p of Object.values(game.players)) {
    p.zoneDeadlineAt = null;
    p.zoneFrozen = false;
    p.techPause = null;
    p.activeEffects = {};
    p.inventory = [];
    // atReunion est calculé pendant la partie : on repart de zéro pour que le regroupement soit réel.
    p.atReunion = false;
  }
  if (autoReveal) {
    flushTraces(game.id);
  }
  recordGameHistory(game, findUser);
  saveStore(store);
  if (autoReveal) {
    io.to(`game:${game.id}`).emit('game:revealed', { by: 'auto' });
  }
  broadcastAdminStats();
}

function checkWinConditions(game, now = Date.now()) {
  if (game.status !== 'running') return false;
  const end = evaluateEnd(game, now);
  if (!end) return false;
  finishGame(game, end.winner, end.reason);
  return true;
}

function notifyElimination(game, p) {
  emitToUser(game.id, p.userId, 'player:eliminated', {
    reason: p.eliminationReason,
    by: p.capturedBy ? game.players[p.capturedBy]?.firstName || null : null,
  });
}

function emitZoneTier(game, p) {
  const payload = {
    tier: p.zoneTier,
    deadlineAt: p.zoneDeadlineAt,
    lives: p.lives ?? LIVES,
    durationMs: ZONE_DURATIONS[p.zoneTier] || 0,
    frozen: Boolean(p.zoneFrozen),
  };
  emitToUser(game.id, p.userId, 'zone:tier', payload);
  if (p.zoneTier > 0 && !p.zoneFrozen) {
    const sec = Math.max(0, Math.round((payload.durationMs || 0) / 1000));
    void sendPushToUsers([p.userId], {
      type: 'zone:tier',
      title: `Hors zone — Palier ${p.zoneTier}`,
      body: sec > 0
        ? `Rentre dans la zone sous ${sec} s (${payload.lives} vie${payload.lives > 1 ? 's' : ''}).`
        : 'Rentre immédiatement dans la zone de jeu !',
      gameId: game.id,
      tier: p.zoneTier,
      tag: `${game.id}:zone:${p.userId}`,
      critical: true,
    }).catch((err) => console.error('Erreur envoi push zone:', err.message));
  }
}

// Applique les évènements de la machine à paliers. Renvoie true si quelque chose a changé.
function dispatchZoneEvents(game, p, events) {
  for (const ev of events) {
    if (ev === 'tier') emitZoneTier(game, p);
    else if (ev === 'safe') emitToUser(game.id, p.userId, 'zone:safe', { tier: p.zoneTier });
    else if (ev === 'eliminated') notifyElimination(game, p);
  }
  return events.length > 0;
}

// Regroupement : tous les joueurs connectés (éliminés compris) sont arrivés. Jamais vrai sur un ensemble vide.
function shouldAutoReveal(game) {
  if (game.status !== 'finished' || game.revealed || !game.reunionPoint) return false;
  const connected = Object.values(game.players).filter((p) => p.connected);
  return connected.length > 0 && connected.every((p) => p.atReunion);
}

function revealGame(game, by) {
  if (game.status !== 'finished' || game.revealed) return;
  game.revealed = true;
  game.revealedAt = Date.now();
  game.revealedBy = by;
  flushTraces(game.id);
  recordGameHistory(game, findUser);
  saveStore(store);
  io.to(`game:${game.id}`).emit('game:revealed', { by });
  broadcastGame(game.id);
}

// Règles liées à la position : distance, zone, ralliement, extraction, frôlements.
function applyPositionRules(game, p, prevPos, now = Date.now()) {
  if (game.status !== 'running' || game.paused) return false;
  const s = settingsOf(game);
  let changed = false;

  if (prevPos && p.livePos && isInPlay(p)) {
    const step = haversineMeters(prevPos.lat, prevPos.lng, p.livePos.lat, p.livePos.lng);
    if (step >= 1 && step <= 500) p.distanceMeters = (p.distanceMeters || 0) + step;
  }

  const targetRally = s.rallyMode === 'individual' ? p.rallyPoint || game.rallyPoint : game.rallyPoint;
  if (p.gameRole === 'hunter' && targetRally && isRallyPhase(game, now)) {
    const at = isNear(p.livePos, targetRally, s.pointToleranceMeters);
    if (at !== Boolean(p.atRally)) {
      p.atRally = at;
      changed = true;
    }
  }

  if (
    p.gameRole === 'hunted' && isInPlay(p) && !p.paused && game.extractionPoint &&
    now >= game.extractionAppearsAt && isNear(p.livePos, game.extractionPoint, s.pointToleranceMeters)
  ) {
    p.extracted = true;
    p.extractedAt = now;
    p.outOfZone = false;
    clearZoneTier(p);
    changed = true;
    emitToUser(game.id, p.userId, 'player:extracted', {});
  }

  // Ramassage des caisses Bonus / Malus.
  if (Array.isArray(game.drops) && game.drops.length > 0 && isInPlay(p) && !p.paused && p.livePos) {
    if (!Array.isArray(p.inventory)) p.inventory = [];
    if (!p.activeEffects || typeof p.activeEffects !== 'object') p.activeEffects = {};
    const dropTol = Math.max(15, s.pointToleranceMeters || 20);
    const remaining = [];
    for (const drop of game.drops) {
      if (!isNear(p.livePos, drop, dropTol)) {
        remaining.push(drop);
        continue;
      }
      const meta = BOOST_CATALOG[drop.kind];
      if (!meta) continue;
      if (meta.category === 'malus') {
        applyTimedEffect(p, meta.kind, now);
        changed = true;
        sendAlert({
          game,
          targets: [p.userId],
          type: 'boost-malus',
          title: `Malus : ${meta.label}`,
          body: meta.desc,
          payload: { kind: meta.kind, label: meta.label, desc: meta.desc },
          critical: true,
        });
      } else if (meta.category === 'bonus') {
        if (p.inventory.length >= 3) {
          remaining.push(drop);
          continue;
        }
        p.inventory.push(makeInventoryItem(meta.kind));
        changed = true;
        sendAlert({
          game,
          targets: [p.userId],
          type: 'boost-pickup',
          title: `Bonus : ${meta.label}`,
          body: meta.desc,
          payload: { kind: meta.kind, label: meta.label, desc: meta.desc },
          critical: false,
        });
      }
    }
    if (remaining.length !== game.drops.length) {
      game.drops = remaining;
    }
  }

  // Frôlements chasseurs / chassés (statistique de fin de partie).
  if (p.livePos && isInPlay(p)) {
    const threshold = s.nearMissRadiusMeters;
    const hunters = Object.values(game.players).filter((x) => x.gameRole === 'hunter' && x.livePos && isInPlay(x));
    const hunted = Object.values(game.players).filter((x) => x.gameRole === 'hunted' && x.livePos && isInPlay(x));
    for (const h of hunters) {
      if (!h._nearState) h._nearState = {};
      for (const t of hunted) {
        if (!t._nearState) t._nearState = {};
        const d = haversineMeters(h.livePos.lat, h.livePos.lng, t.livePos.lat, t.livePos.lng);
        const wasNear = Boolean(h._nearState[t.userId]);
        if (!wasNear && d <= threshold) {
          h._nearState[t.userId] = true;
          t._nearState[h.userId] = true;
          h.nearMissCount = (h.nearMissCount || 0) + 1;
          t.nearMissCount = (t.nearMissCount || 0) + 1;
          changed = true;
        } else if (wasNear && d >= threshold * 1.5) {
          h._nearState[t.userId] = false;
          t._nearState[h.userId] = false;
        }
      }
    }
  }

  if (changed) saveStore(store);
  return changed;
}

// Boucle serveur 1 s : zone qui rétrécit, fin du ralliement, ping adaptatif, fin de partie.
setInterval(() => {
  const now = Date.now();
  for (const game of Object.values(store.games)) {
    // Regroupement : la partie est finie mais pas encore révélée.
    if (game.status === 'finished' && !game.revealed) {
      if (shouldAutoReveal(game)) revealGame(game, 'auto');
      continue;
    }
    if (game.status !== 'running') continue;
    if (game.paused) continue;
    // Purge des balises tactiques expirées (max 90 s).
    if (Array.isArray(game._beacons) && game._beacons.length > 0) {
      game._beacons = game._beacons.filter((b) => b.expiresAt > now);
    }
    let changed = false;
    let proxBroadcastNeeded = false;

    if (Array.isArray(game._decoys) && game._decoys.length > 0) {
      const prevLen = game._decoys.length;
      game._decoys = game._decoys.filter((d) => d.expiresAt > now);
      if (game._decoys.length !== prevLen) changed = true;
    }

    if (game._pendingCaptures && typeof game._pendingCaptures === 'object') {
      for (const [targetId, pendingReq] of Object.entries(game._pendingCaptures)) {
        if (!pendingReq || pendingReq.expiresAt <= now) {
          delete game._pendingCaptures[targetId];
          proxBroadcastNeeded = true;
        }
      }
    }

    // La zone bouge même si les joueurs ne bougent pas : paliers de sortie de zone.
    for (const p of Object.values(game.players)) {
      if (dispatchZoneEvents(game, p, tickZone(game, p, now))) changed = true;

      if (p.activeEffects && typeof p.activeEffects === 'object') {
        for (const field of TIMED_EFFECT_FIELDS) {
          if (p.activeEffects[field] && p.activeEffects[field] <= now) {
            delete p.activeEffects[field];
            changed = true;
          }
        }
      }

      // Injoignable : une seule notification par épisode, à l'organisateur seul.
      if (
        isInPlay(p) && !p.paused && p.lastSeenAt && !p._unreachableNotified &&
        now - Math.max(p.lastSeenAt, BOOT_AT) > UNREACHABLE_AFTER_MS
      ) {
        p._unreachableNotified = true;
        // Un organisateur qui joue ne reçoit pas la position (rien ne la justifie côté sécurité).
        const mgrId = managerUserId(game);
        const organizerSpectates = mgrId && !game.players[mgrId];
        emitToUser(game.id, mgrId, 'player:unreachable', {
          userId: p.userId,
          firstName: p.firstName,
          lastSeenAt: p.lastSeenAt,
          lat: organizerSpectates ? p.livePos?.lat ?? null : null,
          lng: organizerSpectates ? p.livePos?.lng ?? null : null,
        });
      }
    }

    if (game.huntStartsAt && !game.huntStarted && now >= game.huntStartsAt) {
      game.huntStarted = true;
      triggerHuntedPing(game, now);
      io.to(`game:${game.id}`).emit('game:phase', { phase: 'hunt' });
      changed = true;
    }

    if (game.extractionAppearsAt && !game.extractionAnnounced && now >= game.extractionAppearsAt) {
      game.extractionAnnounced = true;
      io.to(`game:${game.id}`).emit('game:phase', { phase: 'extraction' });
      changed = true;
    }

    if (checkWinConditions(game, now)) {
      broadcastGame(game.id);
      continue;
    }

    if (game.huntStarted) {
      if (isFinalSprint(game, now) && game.nextPingAt && game.nextPingAt - now > FINAL_SPRINT_PING_SEC * 1000) {
        game.nextPingAt = now + FINAL_SPRINT_PING_SEC * 1000;
        changed = true;
      }
      if (game.nextPingAt && now >= game.nextPingAt) {
        triggerHuntedPing(game, now);
        io.to(`game:${game.id}`).emit('game:ping', { pingedAt: now });
        changed = true;
      }
    }

    if (!proxBroadcastNeeded && settingsOf(game).proximityCaptureMode !== 'off') {
      for (const p of Object.values(game.players)) {
        if (p.gameRole !== 'hunter' || !isInPlay(p) || p.paused) continue;
        const key = proximityTargetsKey(computeProximityTargets(game, p, now));
        if (key !== (p._lastProximityTargetsKey ?? '')) {
          proxBroadcastNeeded = true;
          break;
        }
      }
    }

    // Rafraîchit régulièrement l'affichage de la zone pendant un rétrécissement.
    const z = zoneAt(game, now);
    if (changed || proxBroadcastNeeded || (z?.phase === 'shrink' && now % 5000 < 1000)) {
      if (changed) saveStore(store);
      broadcastGame(game.id);
    }
  }
}, 1000);

// Tracés : écriture par lots, rechargement des parties en cours, conservation d'un an.
setInterval(() => flushTraces(), TRACE_FLUSH_MS);
function purgeTraces() {
  const n = purgeOldTraces(store.games);
  if (n > 0) console.log(`${n} tracé(s) de plus d'un an supprimé(s).`);
}
purgeTraces();
setInterval(purgeTraces, TRACE_PURGE_MS).unref();
setInterval(() => {
  const removed = purgeInactiveGuests(store);
  if (removed > 0) saveStore(store);
}, 60 * 60 * 1000).unref();
for (const game of Object.values(store.games)) {
  if (game.status === 'running' || (game.status === 'finished' && !game.revealed)) {
    const byUser = readTracesSync(game.id);
    for (const p of Object.values(game.players)) {
      p._trace = byUser[p.userId] || [];
      if (!p.stats) p.stats = newTrackingState().stats;
    }
  }
}

// --- API REST ---

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: APP_VERSION });
});

app.get('/api/rtc-config', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turnUrl = (process.env.TURN_URL || '').trim();
  if (turnUrl) {
    const turn = {
      urls: turnUrl.includes(',') ? turnUrl.split(',').map((u) => u.trim()).filter(Boolean) : turnUrl,
    };
    if (process.env.TURN_USERNAME) turn.username = process.env.TURN_USERNAME;
    if (process.env.TURN_CREDENTIAL) turn.credential = process.env.TURN_CREDENTIAL;
    iceServers.push(turn);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ iceServers });
});

app.get('/api/push/vapid-public-key', (_req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

app.post('/api/push/subscribe', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const validated = validatePushSubscription(req.body);
  if (validated.error) {
    return res.status(400).json({ error: validated.error });
  }
  savePushSubscription({
    userId: req.user.id,
    endpoint: validated.endpoint,
    p256dh: validated.p256dh,
    auth: validated.auth,
  });
  res.json({ ok: true });
});

app.delete('/api/push/subscribe', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (endpoint) {
    deletePushSubscription(endpoint, req.user.id);
  } else {
    deletePushSubscriptionsForUser(req.user.id);
  }
  res.json({ ok: true });
});

// --- Authentification ---

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user ? selfUser(req.user) : null });
});

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const key = `register:${req.ip}`;
    if (isRateLimited(key)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
    }
    const { firstName, lastName, pseudo, email, phone, password, passwordConfirm, avatarId } = req.body || {};
    if (password !== passwordConfirm) {
      recordFailure(key);
      return res.status(400).json({ error: 'Les deux mots de passe ne correspondent pas.' });
    }
    const result = await createAccount({ firstName, lastName, pseudo, email, phone, password, avatarId });
    if (result.error) {
      recordFailure(key);
      return res.status(400).json({ error: result.error });
    }
    clearFailures(key);
    setSessionCookie(req, res, result.user.id, ADMIN_SESSION_MS, result.user.tokenVersion);
    broadcastAdminStats();
    sendMail({
      to: result.user.email,
      template: 'welcome',
      params: { pseudo: result.user.pseudo, firstName: result.user.firstName },
    });
    res.status(201).json({ user: selfUser(result.user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const { identifier, password } = req.body || {};
    const cleanId = String(identifier || '').trim().toLowerCase().slice(0, 120);
    const ipKey = `login-ip:${req.ip}`;
    const accountKey = `login:${req.ip}:${cleanId}`;
    if (isRateLimited(ipKey, 30) || isRateLimited(accountKey)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
    }
    const result = await authenticateAccount(identifier, password);
    if (result.error) {
      recordFailure(ipKey);
      recordFailure(accountKey);
      return res.status(401).json({ error: result.error });
    }
    clearFailures(accountKey);
    if (result.user.isAdmin && result.user.totpEnabled) {
      const challengeToken = createToken(`totp:${result.user.id}`, 5 * 60 * 1000, result.user.tokenVersion);
      return res.json({ requiresTotp: true, challengeToken });
    }
    setSessionCookie(req, res, result.user.id, ADMIN_SESSION_MS, result.user.tokenVersion);
    res.json({ user: selfUser(result.user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/totp/verify', (req, res) => {
  const key = `totp:${req.ip}`;
  if (isRateLimited(key)) {
    return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
  }
  const { challengeToken, code } = req.body || {};
  const payload = verifyTokenPayload(challengeToken);
  if (!payload || !String(payload.uid).startsWith('totp:')) {
    recordFailure(key);
    return res.status(401).json({ error: 'Session de vérification expirée. Reconnecte-toi.' });
  }
  const raw = getRawUserById(String(payload.uid).slice(5));
  if (!raw || payload.tv !== Number(raw.tokenVersion || 0)) {
    recordFailure(key);
    return res.status(401).json({ error: 'Session de vérification expirée. Reconnecte-toi.' });
  }
  const step = raw.totpEnabled
    ? verifyTotpStep(raw.totpSecret, code, { lastStep: raw.lastTotpStep ?? null })
    : null;
  if (step === null || !consumeTotpStep(raw.id, step)) {
    recordFailure(key);
    return res.status(401).json({ error: 'Code TOTP invalide.' });
  }
  clearFailures(key);
  setSessionCookie(req, res, raw.id, ADMIN_SESSION_MS, raw.tokenVersion);
  res.json({ user: selfUser(getUserById(raw.id)) });
});

app.post('/api/admin/totp/setup', async (req, res, next) => {
  try {
    if (!req.user?.isAdmin) {
      return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
    }
    const raw = getRawUserById(req.user.id);
    if (!raw) {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    const { currentPassword, password, code, totpCode } = req.body || {};
    const candidatePassword = currentPassword ?? password;
    const candidateCode = code ?? totpCode;

    let authorized = false;
    if (
      raw.totpEnabled &&
      candidateCode !== undefined &&
      candidateCode !== null &&
      String(candidateCode).trim() !== ''
    ) {
      const step = verifyTotpStep(raw.totpSecret, candidateCode, { lastStep: raw.lastTotpStep ?? null });
      if (step !== null && consumeTotpStep(raw.id, step)) {
        authorized = true;
      }
    } else if (typeof candidatePassword === 'string' && candidatePassword.length > 0) {
      authorized = await verifyUserPassword(raw.id, candidatePassword);
    }

    if (!authorized) {
      return res.status(401).json({
        error: raw.totpEnabled
          ? 'Mot de passe actuel ou code TOTP actuel requis.'
          : 'Mot de passe actuel requis pour configurer la double authentification.',
      });
    }

    const secret = generateTotpSecret();
    setPendingTotpSecret(req.user.id, secret);
    const otpauthUri = buildOtpAuthUri({ secret, label: req.user.pseudo || 'Admin' });
    res.json({ secret, otpauthUri });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/totp/confirm', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  const raw = getRawUserById(req.user.id);
  const step = raw?.totpSecret
    ? verifyTotpStep(raw.totpSecret, req.body?.code, { lastStep: raw.lastTotpStep ?? null })
    : null;
  if (step === null || !consumeTotpStep(req.user.id, step)) {
    return res.status(400).json({ error: 'Code TOTP invalide.' });
  }
  const updated = enableTotp(req.user.id);
  res.json({ ok: true, user: selfUser(updated) });
});

app.post('/api/admin/totp/disable', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  const raw = getRawUserById(req.user.id);
  const step = raw?.totpSecret
    ? verifyTotpStep(raw.totpSecret, req.body?.code, { lastStep: raw.lastTotpStep ?? null })
    : null;
  if (step === null || !consumeTotpStep(req.user.id, step)) {
    return res.status(400).json({ error: 'Code TOTP invalide pour désactiver la 2FA.' });
  }
  const updated = disableTotp(req.user.id);
  res.json({ ok: true, user: selfUser(updated) });
});

app.post('/api/auth/password/forgot', (req, res) => {
  const key = `forgot:${req.ip}`;
  if (isRateLimited(key)) {
    return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
  }
  recordFailure(key);
  const created = createPasswordResetToken(req.body?.email);
  if (created) {
    const origin = (process.env.PUBLIC_ORIGIN || '').trim() || `http://localhost:${PORT}`;
    sendMail({
      to: created.user.email,
      template: 'password-reset',
      params: {
        pseudo: created.user.pseudo,
        firstName: created.user.firstName,
        resetUrl: `${origin}/?reset=${created.token}`,
      },
    });
  }
  res.json({
    ok: true,
    message: 'Si un compte correspond à cette adresse, un lien de réinitialisation a été généré.',
  });
});

app.post('/api/auth/password/reset', async (req, res, next) => {
  try {
    const key = `reset:${req.ip}`;
    if (isRateLimited(key)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
    }
    const { token, password, passwordConfirm } = req.body || {};
    if (password !== passwordConfirm) {
      recordFailure(key);
      return res.status(400).json({ error: 'Les deux mots de passe ne correspondent pas.' });
    }
    const result = await consumePasswordResetToken(token, password);
    if (result.error) {
      recordFailure(key);
      return res.status(400).json({ error: result.error });
    }
    clearFailures(key);
    setSessionCookie(req, res, result.user.id, ADMIN_SESSION_MS, result.user.tokenVersion);
    res.json({ ok: true, user: selfUser(result.user) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/me/history', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Connecte-toi avec un compte pour consulter ton historique.' });
  }
  res.json({
    history: getUserHistory(req.user.id),
    stats: getUserAggregateStats(req.user.id),
  });
});

app.delete('/api/me/history/:id', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const ok = deleteUserHistoryEntry(req.user.id, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Entrée introuvable.' });
  res.json({ ok: true });
});

app.delete('/api/me/history', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const deleted = deleteAllUserHistory(req.user.id);
  res.json({ ok: true, deleted });
});

app.get('/api/me/export', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const payload = exportUserData(req.user.id);
  if (!payload) return res.status(404).json({ error: 'Compte introuvable.' });
  res.setHeader('Content-Disposition', 'attachment; filename="human-track-donnees.json"');
  res.json(payload);
});

app.delete('/api/me', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  if (req.user.isAdmin) {
    return res.status(403).json({ error: 'Le compte administrateur global ne peut pas être supprimé ici.' });
  }
  const confirm = String(req.body?.confirm || '').trim().toUpperCase();
  if (confirm !== 'SUPPRIMER') {
    return res.status(400).json({ error: 'Saisis le mot SUPPRIMER pour confirmer la suppression du compte.' });
  }
  const userId = req.user.id;
  for (const game of Object.values(store.games)) {
    if (game.status === 'lobby' && game.players?.[userId]) {
      delete game.players[userId];
      broadcastGame(game.id);
    }
  }
  deletePushSubscriptionsForUser(userId);
  deleteUserAccount(userId);
  saveStore(store);
  broadcastAdminStats();
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.patch('/api/me/avatar', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const result = updateUserAvatar(req.user.id, req.body?.avatarId);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ user: selfUser(result.user) });
});

app.put('/api/account/profile', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const { pseudo, firstName, lastName, phone } = req.body || {};
  const result = updateUserProfile(req.user.id, { pseudo, firstName, lastName, phone });
  if (result.error) return res.status(400).json({ error: result.error });

  let storeDirty = false;
  for (const game of Object.values(store.games)) {
    const p = game.players?.[req.user.id];
    if (p && (game.status === 'lobby' || game.status === 'running')) {
      p.firstName = result.user.firstName;
      p.lastName = result.user.lastName || '';
      p.pseudo = result.user.pseudo;
      p.phone = result.user.phone || '';
      storeDirty = true;
      broadcastGame(game.id);
    }
  }
  if (storeDirty) saveStore(store);
  res.json({ user: selfUser(result.user) });
});

app.post('/api/me/password', async (req, res, next) => {
  try {
    if (!req.user || req.user.guest) {
      return res.status(401).json({ error: 'Authentification requise.' });
    }
    const { currentPassword, newPassword, newPasswordConfirm } = req.body || {};
    if (newPassword !== newPasswordConfirm) {
      return res.status(400).json({ error: 'Les deux nouveaux mots de passe ne correspondent pas.' });
    }
    const result = await changeUserPassword({
      userId: req.user.id,
      currentPassword,
      newPassword,
    });
    if (result.error) return res.status(400).json({ error: result.error });
    setSessionCookie(req, res, result.user.id, ADMIN_SESSION_MS, result.user.tokenVersion);
    res.json({ ok: true, user: selfUser(result.user) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/me/claims', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Connecte-toi avec un compte pour consulter tes réclamations.' });
  }
  res.json({ claims: listUserClaims(req.user.id) });
});

app.post('/api/claims', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Un compte est requis pour envoyer une réclamation.' });
  }
  const userKey = `claims:${req.user.id}`;
  const ipKey = `claims-ip:${req.ip}`;
  if (isRateLimited(userKey, 5) || isRateLimited(ipKey, 20)) {
    return res.status(429).json({ error: 'Trop de réclamations envoyées. Réessaie dans quelques minutes.' });
  }
  recordFailure(userKey);
  recordFailure(ipKey);
  const result = createClaim({
    userId: req.user.id,
    gameId: req.body?.gameId,
    subject: req.body?.subject,
    message: req.body?.message,
  });
  if (result.error) return res.status(400).json({ error: result.error });
  io.to('admin:global').emit('admin:claim', result.claim);
  broadcastAdminStats();
  res.status(201).json({ claim: result.claim });
});

app.post('/api/claims/:id/messages', (req, res) => {
  if (!req.user || req.user.guest) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const existing = getClaimById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Conversation introuvable.' });
  if (!req.user.isAdmin && existing.userId !== req.user.id) {
    return res.status(403).json({ error: 'Accès refusé.' });
  }
  const result = addClaimMessage({
    claimId: existing.id,
    senderId: req.user.id,
    senderRole: req.user.isAdmin ? 'admin' : 'user',
    body: req.body?.body,
  });
  if (result.error) return res.status(400).json({ error: result.error });
  io.to('admin:global').emit('admin:claim', result.claim);
  io.to(`user:${existing.userId}`).emit('claim:update', result.claim);
  res.status(201).json({ claim: result.claim });
});

app.get('/api/admin/claims', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  res.json({ claims: listAllClaims(), stats: buildAdminStats() });
});

app.patch('/api/admin/claims/:id', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  const updated = updateClaim({
    id: req.params.id,
    status: req.body?.status,
    adminNote: req.body?.adminNote,
  });
  if (!updated) return res.status(404).json({ error: 'Réclamation introuvable.' });
  io.to('admin:global').emit('admin:claim', updated);
  io.to(`user:${updated.userId}`).emit('claim:update', updated);
  broadcastAdminStats();
  res.json({ claim: updated });
});

app.get('/api/admin/users', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  res.json({ users: listRegisteredUsers() });
});

app.post('/api/admin/users/:id/reset-password', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  const target = getUserById(req.params.id);
  if (!target || target.isAdmin) {
    return res.status(404).json({ error: 'Compte utilisateur introuvable.' });
  }
  const created = createPasswordResetForUserId(target.id);
  if (!created) return res.status(404).json({ error: 'Compte utilisateur introuvable.' });
  const origin = (process.env.PUBLIC_ORIGIN || '').trim() || `http://localhost:${PORT}`;
  const resetUrl = `${origin}/?reset=${created.token}`;
  sendMail({
    to: created.user.email,
    template: 'password-reset',
    params: {
      pseudo: created.user.pseudo,
      firstName: created.user.firstName,
      resetUrl,
    },
  });
  res.json({ ok: true, resetUrl });
});

app.get('/api/admin/users/:id/export', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  const payload = exportUserData(req.params.id);
  if (!payload) return res.status(404).json({ error: 'Compte introuvable.' });
  res.setHeader('Content-Disposition', `attachment; filename="human-track-${payload.account.pseudo || 'user'}.json"`);
  res.json(payload);
});

app.delete('/api/admin/users/:id', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  const target = getUserById(req.params.id);
  if (!target || target.isAdmin) {
    return res.status(404).json({ error: 'Compte utilisateur introuvable ou protégé.' });
  }
  for (const game of Object.values(store.games)) {
    if (game.status === 'lobby' && game.players?.[target.id]) {
      delete game.players[target.id];
      broadcastGame(game.id);
    }
  }
  deletePushSubscriptionsForUser(target.id);
  deleteUserAccount(target.id);
  saveStore(store);
  broadcastAdminStats();
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Un joueur rejoint une partie avec son pseudo, sans compte.
app.post('/api/games/:code/join', (req, res) => {
  const joinIpKey = `join:${req.ip}`;
  const joinFailKey = `join-fail:${req.ip}`;
  if (isRateLimited(joinIpKey, 30) || isRateLimited(joinFailKey, 10)) {
    return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques instants.' });
  }
  recordFailure(joinIpKey, 60_000);

  if (req.user?.isAdmin) {
    return res.status(403).json({ error: 'Le compte administrateur global ne peut pas rejoindre ou jouer une partie.' });
  }
  const code = String(req.params.code || '').trim().toUpperCase();
  const game = store.games[code];
  if (!game) {
    recordFailure(joinFailKey);
    return res.status(404).json({ error: 'Partie introuvable.' });
  }
  const isMember = req.user && (game.players[req.user.id] || requireGameMaster(game, req.user.id));
  if (game.status !== 'lobby' && !isMember) {
    recordFailure(joinFailKey);
    return res.status(409).json({
      error: game.status === 'finished' ? 'Cette partie est terminée.' : 'Cette partie a déjà commencé.',
    });
  }
  if (req.user && game.gmUserId && req.user.id === game.gmUserId) {
    return res.json({ user: publicUser(req.user), gameId: code, isGm: true });
  }

  let user = req.user;
  if (!user) {
    let nickname = cleanNickname(req.body?.nickname);
    if (!nickname) {
      recordFailure(joinFailKey);
      return res.status(400).json({ error: 'Merci de choisir un prénom ou un pseudo.' });
    }

    const taken = new Set(
      Object.values(game.players).map((p) => `${p.firstName} ${p.lastName || ''}`.trim().toLowerCase())
    );
    let candidate = nickname;
    for (let i = 2; taken.has(candidate.toLowerCase()); i++) candidate = `${nickname} (${i})`;
    nickname = candidate;

    user = createGuestUser(req, res, nickname);
  } else if (user.guest) {
    const guestRecord = store.users.find((u) => u.id === user.id);
    if (guestRecord) guestRecord.lastActiveAt = Date.now();
  }

  const canPlayAsManager = !requireGameMaster(game, user.id) || settingsOf(game).organizerPlays;
  if (canPlayAsManager && !game.players[user.id] && game.status === 'lobby') {
    game.players[user.id] = newPlayer(user, 'hunter', false);
  }
  saveStore(store);
  broadcastGame(code);
  broadcastAdminStats();
  res.json({ user: publicUser(user), gameId: code });
});

app.get('/api/users', (req, res) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Réservé à l’administrateur global.' });
  }
  res.json({ users: listRegisteredUsers().map(publicUser) });
});

app.get('/api/games', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const uid = req.user.id;
  const list = Object.values(store.games)
    .filter((g) => {
      if (requireGameMaster(g, uid)) return true;
      const accessibleStatus =
        g.status === 'lobby' ||
        g.status === 'running' ||
        (g.status === 'finished' && !g.revealed);
      return accessibleStatus && Boolean(g.players?.[uid]);
    })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map((g) => {
      const s = settingsOf(g);
      return {
        id: g.id,
        name: g.name,
        status: g.status,
        organizerId: g.organizerId,
        gmUserId: g.gmUserId ?? null,
        canManage: requireGameMaster(g, uid),
        isPlayer: Boolean(g.players?.[uid]),
        paused: Boolean(g.paused),
        pingIntervalSeconds: s.pingIntervalSeconds,
        durationSeconds: s.durationSeconds,
        playerCount: Object.keys(g.players).length,
        createdAt: g.createdAt,
      };
    });
  res.json({ games: list });
});

// Suppression d'une partie par son organisateur, avec son tracé GPS.
// La conservation d'un an est un plafond, pas une obligation : l'organisateur reste
// maître de ses propres parties. Une partie en cours n'est pas supprimable — il faut
// d'abord la terminer, sinon les joueurs se retrouveraient dans le vide.
app.delete('/api/games/:code', requireOrganizer, (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  const game = store.games[code];
  if (!game || !requireGameMaster(game, req.user.id)) {
    return res.status(404).json({ error: 'Partie introuvable.' });
  }
  if (game.status === 'running') {
    return res.status(409).json({
      error: 'Cette partie est en cours : termine-la avant de la supprimer.',
    });
  }

  // Prévenir ceux qui ont encore l'écran ouvert, avant de couper.
  io.to(`game:${code}`).emit('game:deleted', { gameId: code });
  for (const socketId of io.sockets.adapter.rooms.get(`game:${code}`) || []) {
    io.sockets.sockets.get(socketId)?.leave(`game:${code}`);
  }

  delete store.games[code];
  deleteTraces(code);
  saveStore(store);
  broadcastAdminStats();
  res.json({ ok: true });
});

app.post('/api/games/express', (req, res) => {
  const expressIpKey = `express-create:${req.ip}`;
  if (isRateLimited(expressIpKey, EXPRESS_CREATE_LIMIT)) {
    return res.status(429).json({ error: 'Trop de parties express créées. Réessaie dans quelques minutes.' });
  }
  if (req.user?.isAdmin) {
    return res.status(403).json({ error: 'Le compte administrateur global ne peut pas créer ou rejoindre une partie.' });
  }

  const body = req.body || {};
  const presetKey = typeof body.preset === 'string' ? body.preset.trim().toLowerCase() : 'parc';
  const preset = EXPRESS_PRESETS[presetKey] || EXPRESS_PRESETS.parc;

  let user = req.user;
  if (!user) {
    const nickname = cleanNickname(body.pseudo ?? body.nickname);
    if (!nickname) {
      return res.status(400).json({ error: 'Merci de choisir un prénom ou un pseudo.' });
    }
    recordFailure(expressIpKey);
    user = createGuestUser(req, res, nickname);
  } else {
    recordFailure(expressIpKey);
    if (user.guest) {
      const guestRecord = store.users.find((u) => u.id === user.id);
      if (guestRecord) guestRecord.lastActiveAt = Date.now();
    }
  }

  let zone = parseValidZone(body.zone);
  if (!zone) {
    const latN = toFiniteCoord(body.lat);
    const lngN = toFiniteCoord(body.lng);
    if (isValidLatLng(latN, lngN)) {
      zone = {
        centerLat: latN,
        centerLng: lngN,
        radiusMeters: preset.radiusMeters,
      };
    }
  }

  const settings = mergeSettings(
    {},
    {
      ...body,
      durationSeconds: preset.durationSeconds,
      pingIntervalSeconds: preset.pingIntervalSeconds,
      gameMode: preset.gameMode,
      ...EXPRESS_FORCED_DEFAULTS,
    }
  );

  const game = createGameObject({
    organizerId: user.id,
    name: body.name,
    settings,
    zone,
  });
  game.players[user.id] = newPlayer(user, 'hunter', false);

  store.games[game.id] = game;
  saveStore(store);
  broadcastAdminStats();
  res.status(201).json({
    game: sanitizeGameForUser(game, user.id),
    user: publicUser(user),
  });
});

app.post('/api/games', requireOrganizer, (req, res) => {
  if (req.user.isAdmin) {
    return res.status(403).json({ error: 'Le compte administrateur global sert uniquement à administrer la plateforme.' });
  }
  const body = req.body || {};
  const organizer = req.user;

  const isExpress = body.expressMode === true;
  const baseDefaults = isExpress
    ? {
        minPlayers: 2,
        rallySeconds: 0,
        autoRevealStats: true,
        enableComms: false,
        proximityCaptureMode: 'confirm',
      }
    : {};
  const settings = mergeSettings(baseDefaults, body);
  if (!settings.expressMode) {
    if (typeof body.autoRevealStats !== 'boolean') {
      settings.autoRevealStats = Boolean(settings.organizerPlays);
    }
    if (typeof body.enableComms !== 'boolean') {
      settings.enableComms = !settings.organizerPlays;
    }
  }

  const game = createGameObject({
    organizerId: organizer.id,
    name: body.name,
    settings,
    zone: parseValidZone(body.zone),
  });

  store.games[game.id] = game;
  saveStore(store);
  broadcastAdminStats();
  res.status(201).json({ game: sanitizeGameForUser(game, organizer.id) });
});

app.get('/api/games/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  const game = store.games[code];
  if (!game) return res.status(404).json({ error: 'Partie introuvable.' });
  const s = settingsOf(game);
  res.json({
    game: {
      id: game.id,
      name: game.name,
      status: game.status,
      gmUserId: game.gmUserId ?? null,
      pingIntervalSeconds: s.pingIntervalSeconds,
      durationSeconds: s.durationSeconds,
      huntedCount: s.huntedCount,
      playerCount: Object.keys(game.players).length,
    },
  });
});

// Tracés complets : tirés une fois, jamais via game:state. Refusés tant que la partie n'est pas révélée.
app.get('/api/games/:code/traces', async (req, res) => {
  const game = store.games[String(req.params.code || '').toUpperCase()];
  if (!game) return res.status(404).json({ error: 'Partie introuvable.' });
  const isMember = req.user && (game.players[req.user.id] || requireGameMaster(game, req.user.id));
  if (!isMember) return res.status(403).json({ error: 'Réservé aux participants de la partie.' });
  if (!game.revealed) return res.status(403).json({ error: 'Les tracés seront visibles après la révélation.' });
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ traces: await readTraces(game.id) });
  } catch (err) {
    console.error('Erreur lecture tracés:', err);
    res.status(500).json({ error: 'Impossible de lire les tracés.' });
  }
});

function executeCapture(game, hunter, target, now = Date.now(), source = 'qr') {
  const s = settingsOf(game);
  hunter.captures = (hunter.captures || 0) + 1;
  if (game._pendingCaptures) {
    delete game._pendingCaptures[target.userId];
  }

  if (s.gameMode === 'zombie') {
    target.initialGameRole = target.initialGameRole || 'hunted';
    target.gameRole = 'hunter';
    target.infected = true;
    target.infectedAt = now;
    target.infectedBy = hunter.userId;
    target.captureSource = source;
    delete target.captureCode;
    target.pingPos = null;
    clearZoneTier(target);
    target.outOfZone = false;
    clearNearState(game, target);
    sendAlert({
      game,
      targets: [target.userId],
      type: 'infected',
      title: 'Contaminé !',
      body: 'Tu es contaminé ! Tu deviens Chasseur',
      payload: { source, hunterId: hunter.userId },
      critical: true,
    });
    const otherIds = Object.keys(game.players).filter((id) => id !== target.userId);
    sendAlert({
      game,
      targets: otherIds,
      type: 'capture',
      title: 'Contamination !',
      body: `${target.pseudo || target.firstName} a été contaminé par ${hunter.pseudo || hunter.firstName} et devient Chasseur.`,
      payload: { source, hunterId: hunter.userId, targetId: target.userId },
      critical: false,
    });
    checkWinConditions(game, now);
    saveStore(store);
    broadcastGame(game.id);
    return { ok: true, gameId: game.id, capturedName: target.firstName, infected: true, source };
  }

  eliminate(target, 'capture', now, hunter.userId);
  target.captureSource = source;
  clearNearState(game, target);
  notifyElimination(game, target);
  sendAlert({
    game,
    targets: [target.userId],
    type: 'captured',
    title: 'Capturé !',
    body: `Tu as été capturé par ${hunter.pseudo || hunter.firstName}.`,
    payload: { source, hunterId: hunter.userId },
    critical: true,
  });
  const otherIds = Object.keys(game.players).filter((id) => id !== target.userId);
  sendAlert({
    game,
    targets: otherIds,
    type: 'capture',
    title: 'Capture !',
    body: `${target.pseudo || target.firstName} a été capturé par ${hunter.pseudo || hunter.firstName}.`,
    payload: { source, hunterId: hunter.userId, targetId: target.userId },
    critical: false,
  });
  checkWinConditions(game, now);
  saveStore(store);
  broadcastGame(game.id);
  return { ok: true, gameId: game.id, capturedName: target.firstName, infected: false, source };
}

function clearPendingCapturesForUser(game, userId) {
  if (!game?._pendingCaptures || !userId) return;
  delete game._pendingCaptures[userId];
  for (const [targetId, req] of Object.entries(game._pendingCaptures)) {
    if (req?.hunterId === userId) delete game._pendingCaptures[targetId];
  }
}

// Capture : le chasseur scanne le QR code affiché sur le téléphone du chassé
// (ou tape le code de 6 caractères affiché dessous).
app.post('/api/capture', (req, res) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Connecte-toi à la partie avant de scanner.' });
  const key = `capture:${user.id}`;
  if (isRateLimited(key)) return res.status(429).json({ error: 'Trop de codes invalides. Réessaie dans quelques minutes.' });

  const code = String(req.body?.code || '').trim().toUpperCase();
  const gameId = String(req.body?.gameId || '').trim().toUpperCase();
  const candidates = gameId && store.games[gameId] ? [store.games[gameId]] : Object.values(store.games);
  let game = null;
  let target = null;
  for (const g of candidates) {
    if (g.status !== 'running') continue;
    const t = Object.values(g.players).find((p) => p.captureCode && p.captureCode === code);
    if (t) {
      game = g;
      target = t;
      break;
    }
  }
  if (!game || !target) {
    recordFailure(key);
    return res.status(404).json({ error: 'Code de capture inconnu ou partie terminée.' });
  }
  const hunter = game.players[user.id];
  if (!hunter || hunter.gameRole !== 'hunter') {
    return res.status(403).json({ error: 'Seul un chasseur de cette partie peut valider une capture.' });
  }
  if (game.paused) return res.status(409).json({ error: 'La partie est actuellement en pause.' });
  if (!isInPlay(hunter)) return res.status(403).json({ error: 'Tu es éliminé, tu ne peux plus capturer.' });
  if (isRallyPhase(game)) return res.status(409).json({ error: 'La chasse n’a pas encore commencé (ralliement en cours).' });
  if (target.gameRole !== 'hunted') {
    return res.status(409).json({ error: `${target.firstName} n’est pas un chassé.`, gameId: game.id });
  }
  if (!isInPlay(target) || target.paused) {
    return res.status(409).json({ error: `${target.firstName} n’est plus en jeu.`, gameId: game.id });
  }

  clearFailures(key);
  const result = executeCapture(game, hunter, target, Date.now(), 'qr');
  return res.json(
    result.infected
      ? { ok: true, gameId: result.gameId, capturedName: result.capturedName, infected: true }
      : { ok: true, gameId: result.gameId, capturedName: result.capturedName }
  );
});

// --- SOCKET.IO TEMPS RÉEL ---

io.use((socket, next) => {
  const user = authenticateSession(socket.handshake.headers.cookie);
  if (!user) return next(new Error('Non authentifié'));
  socket.data.userId = user.id;
  socket.data.tokenVersion = user.guest ? 0 : Number(user.tokenVersion || 0);
  next();
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.data.userId}`);

  socket.on('admin:join', () => {
    const u = findUser(socket.data.userId);
    if (!u?.isAdmin) return;
    socket.join('admin:global');
    socket.emit('admin:stats', buildAdminStats());
  });

  // Renvoie la partie si l'émetteur en est l'organisateur, sinon null.
  function organizerGame(gameId) {
    const game = store.games[String(gameId || '').toUpperCase()];
    if (!game || !requireGameMaster(game, socket.data.userId)) return null;
    return game;
  }

  function hasOtherSocketInGame(gameId, userId, excludeSocketId) {
    if (!gameId || !userId) return false;
    const room = io.sockets.adapter.rooms.get(`game:${gameId}`);
    if (!room) return false;
    for (const sid of room) {
      if (sid === excludeSocketId) continue;
      const s = io.sockets.sockets.get(sid);
      if (s?.data?.userId === userId) return true;
    }
    return false;
  }

  // Quitter une partie pour de bon, avant qu'elle démarre. Une fois lancée, c'est refusé :
  // les rôles sont tirés et retirer un joueur fausserait la partie en cours.
  socket.on('game:leave', ({ gameId } = {}) => {
    const code = String(gameId || '').toUpperCase();
    const game = store.games[code];
    const userId = socket.data.userId; // identité de session, jamais un id du client
    if (!game || !userId || !game.players[userId]) {
      socket.emit('game:error', { message: 'Partie introuvable, ou tu n’y es pas inscrit.' });
      return;
    }
    if (game.status !== 'lobby') {
      socket.emit('game:error', {
        message: 'La partie a déjà commencé : impossible de la quitter maintenant.',
      });
      return;
    }

    delete game.players[userId];
    socket.leave(`game:${code}`);
    socket.data.gameId = null;
    if (!hasOtherSocketInGame(code, userId, socket.id) && game._rtcPeers?.delete(userId)) {
      notifyRtcPeerLeft(game, userId);
      broadcastRtcPeers(game);
    }
    saveStore(store);
    broadcastGame(code);
    broadcastAdminStats();
    socket.emit('game:left', { gameId: code });
  });

  socket.on('game:join', ({ gameId } = {}) => {
    const code = String(gameId || '').trim().toUpperCase();
    const game = store.games[code];
    const user = findUser(socket.data.userId);
    if (!game || !user || user.isAdmin) {
      socket.emit('game:error', { message: 'Partie ou utilisateur introuvable.' });
      return;
    }
    const isManager = requireGameMaster(game, user.id);
    const isMember = Boolean(game.players[user.id] || isManager);
    if (game.status !== 'lobby' && !isMember) {
      socket.emit('game:error', { message: 'Accès refusé à cette partie.' });
      return;
    }
    if (socket.data.gameId && socket.data.gameId !== code) {
      const prevCode = socket.data.gameId;
      const prevGame = store.games[prevCode];
      socket.leave(`game:${prevCode}`);
      if (prevGame && !hasOtherSocketInGame(prevCode, user.id, socket.id)) {
        if (prevGame.players[user.id]) {
          prevGame.players[user.id].connected = false;
          broadcastGame(prevCode);
        }
        if (prevGame._rtcPeers?.delete(user.id)) {
          notifyRtcPeerLeft(prevGame, user.id);
          broadcastRtcPeers(prevGame);
        }
      }
    }
    socket.data.gameId = code;
    socket.join(`game:${code}`);

    if (!game.players[user.id]) {
      if (game.status === 'lobby' && (!isManager || settingsOf(game).organizerPlays) && user.id !== game.gmUserId) {
        game.players[user.id] = newPlayer(user, 'hunter', true);
      }
    } else {
      game.players[user.id].connected = true;
    }
    if (user.guest) {
      const guestRecord = store.users.find((u) => u.id === user.id);
      if (guestRecord) guestRecord.lastActiveAt = Date.now();
    }
    saveStore(store);
    broadcastGame(code);
    broadcastAdminStats();
    // Son propre tracé, pour le retrouver après une reconnexion.
    const me = game.players[user.id];
    if (me && game.status !== 'lobby') socket.emit('trace:self', { points: me._trace || [] });
    for (const pending of getPendingAlertsForUser(game, user.id)) {
      const isCritical = typeof pending?.payload?.critical === 'boolean'
        ? pending.payload.critical
        : !NON_CRITICAL_ALERT_TYPES.has(pending.type);
      socket.emit('alert:push', { ...pending, critical: isCritical });
    }
  });

  socket.on('alert:ack', ({ gameId, alertId } = {}, callback) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    const ok = ackAlert({ game, alertId, userId: socket.data.userId });
    if (typeof callback === 'function') callback({ ok });
    if (ok) broadcastGame(game.id);
  });

  // --- Signalisation WebRTC en étoile autour du Game Master ---
  function isRtcPairAllowed(game, aId, bId) {
    if (!game || !aId || !bId || aId === bId) return false;
    const aIn = Boolean(game.players[aId] || requireGameMaster(game, aId));
    const bIn = Boolean(game.players[bId] || requireGameMaster(game, bId));
    if (!aIn || !bIn) return false;
    return requireGameMaster(game, aId) || requireGameMaster(game, bId);
  }

  function broadcastRtcPeers(game) {
    const peers = game._rtcPeers
      ? [...game._rtcPeers.entries()].map(([uid, st]) => ({ userId: uid, ...st }))
      : [];
    io.to(`game:${game.id}`).emit('rtc:peers', { peers });
  }

  function notifyRtcPeerLeft(game, uid) {
    if (!game || !uid) return;
    const targets = new Set([
      ...(game._rtcPeers ? game._rtcPeers.keys() : []),
      managerUserId(game),
    ].filter(Boolean));
    for (const peerId of targets) {
      if (isRtcPairAllowed(game, uid, peerId)) {
        emitToUser(game.id, peerId, 'rtc:peerLeft', { userId: uid });
      }
    }
  }

  function clearRtcPeersIfDisabled(game) {
    if (!game || settingsOf(game).enableComms || !game._rtcPeers?.size) return;
    for (const uid of [...game._rtcPeers.keys()]) {
      game._rtcPeers.delete(uid);
      notifyRtcPeerLeft(game, uid);
    }
    broadcastRtcPeers(game);
  }

  socket.on('rtc:join', ({ gameId } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    const uid = socket.data.userId;
    if (!game || !settingsOf(game).enableComms || (!game.players[uid] && !requireGameMaster(game, uid))) return;
    if (!game._rtcPeers) game._rtcPeers = new Map();
    game._rtcPeers.set(uid, { micOpen: false, videoOpen: false });
    broadcastRtcPeers(game);
  });

  socket.on('rtc:leave', ({ gameId } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    const uid = socket.data.userId;
    if (!game || !game._rtcPeers) return;
    if (game._rtcPeers.delete(uid)) {
      notifyRtcPeerLeft(game, uid);
      broadcastRtcPeers(game);
    }
  });

  socket.on('rtc:state', ({ gameId, micOpen, videoOpen } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    const uid = socket.data.userId;
    if (!game || !settingsOf(game).enableComms || !game._rtcPeers?.has(uid)) return;
    game._rtcPeers.set(uid, { micOpen: Boolean(micOpen), videoOpen: Boolean(videoOpen) });
    broadcastRtcPeers(game);
  });

  socket.on('rtc:offer', ({ gameId, targetUserId, sdp } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    if (!game || !settingsOf(game).enableComms || !isRtcPairAllowed(game, socket.data.userId, targetUserId) || !sdp) return;
    emitToUser(game.id, targetUserId, 'rtc:offer', { fromUserId: socket.data.userId, sdp });
  });

  socket.on('rtc:answer', ({ gameId, targetUserId, sdp } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    if (!game || !settingsOf(game).enableComms || !isRtcPairAllowed(game, socket.data.userId, targetUserId) || !sdp) return;
    emitToUser(game.id, targetUserId, 'rtc:answer', { fromUserId: socket.data.userId, sdp });
  });

  socket.on('rtc:ice', ({ gameId, targetUserId, candidate } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    if (!game || !settingsOf(game).enableComms || !isRtcPairAllowed(game, socket.data.userId, targetUserId) || !candidate) return;
    emitToUser(game.id, targetUserId, 'rtc:ice', { fromUserId: socket.data.userId, candidate });
  });

  socket.on('rtc:requestVideo', ({ gameId, targetUserId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || !settingsOf(game).enableComms || !game.players[String(targetUserId || '')]) return;
    emitToUser(game.id, targetUserId, 'rtc:videoRequested', { fromUserId: socket.data.userId });
  });

  socket.on('rtc:callPlayer', ({ gameId, targetUserId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || !settingsOf(game).enableComms || !game.players[String(targetUserId || '')]) return;
    emitToUser(game.id, targetUserId, 'rtc:incomingCall', { fromUserId: socket.data.userId });
  });

  // Tous les réglages restent modifiables jusqu'au lancement.
  socket.on('game:updateSettings', ({ gameId, settings, name } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'lobby') return;
    const prev = settingsOf(game);
    const before = prev.organizerPlays;
    const prevReunionMode = prev.reunionMode;
    game.settings = mergeSettings(game.settings, settings || {});
    if (typeof name === 'string' && name.trim()) game.name = name.trim().slice(0, 80);
    // Si le rôle GM a été délégué, on ne peut plus revenir à « je joue aussi ».
    if (Array.isArray(game.gmHistory) && game.gmHistory.length > 0) {
      game.settings.organizerPlays = false;
    } else if (before !== game.settings.organizerPlays) {
      const mgrId = managerUserId(game);
      const org = findUser(mgrId);
      if (org?.guest) {
        game.settings.organizerPlays = true;
      } else if (game.settings.organizerPlays && org && !game.players[org.id]) {
        game.gmUserId = null;
        game.players[org.id] = newPlayer(org, 'hunter', true);
      } else if (!game.settings.organizerPlays && mgrId) {
        game.gmUserId = mgrId;
        delete game.players[mgrId];
      }
    }
    clearRtcPeersIfDisabled(game);
    syncReunionForMode(game, prevReunionMode, settings || {});
    saveStore(store);
    broadcastGame(game.id);
    if (before !== game.settings.organizerPlays) broadcastAdminStats();
  });

  socket.on('game:setZone', ({ gameId, zone }) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'lobby') return;
    if (
      zone && isValidLatLng(Number(zone.centerLat), Number(zone.centerLng)) &&
      Number(zone.radiusMeters) >= 25 && Number(zone.radiusMeters) <= 20000
    ) {
      game.zone = {
        centerLat: Number(zone.centerLat),
        centerLng: Number(zone.centerLng),
        radiusMeters: Number(zone.radiusMeters),
      };
    } else {
      game.zone = null;
    }
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('game:setReunionPoint', ({ gameId, point }) => {
    const game = organizerGame(gameId);
    if (!game || game.status === 'finished') return;
    if (point && isValidLatLng(Number(point.lat), Number(point.lng))) {
      const pt = { lat: Number(point.lat), lng: Number(point.lng) };
      game.settings = settingsOf(game);
      game.settings.reunionMode = 'manual';
      game.manualReunionPoint = pt;
      game.reunionPoint = pt;
    } else {
      game.manualReunionPoint = null;
      if (game.status === 'lobby') {
        game.reunionPoint = null;
      }
    }
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('game:removePlayer', ({ gameId, targetUserId }) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'lobby') return;
    delete game.players[targetUserId];
    saveStore(store);
    broadcastGame(game.id);
    broadcastAdminStats();
  });

  socket.on('game:delegateGm', ({ gameId, targetUserId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'lobby') return;
    const targetId = String(targetUserId || '');
    if (!targetId || targetId === game.gmUserId || !game.players[targetId]) {
      socket.emit('game:error', { message: 'Le joueur cible doit avoir rejoint le salon.' });
      return;
    }
    const targetUser = findUser(targetId);
    if (!targetUser || targetUser.guest) {
      socket.emit('game:error', { message: 'Seul un joueur disposant d’un compte peut devenir Game Master.' });
      return;
    }
    if (!Array.isArray(game.gmHistory)) game.gmHistory = [];
    game.gmHistory.push({ from: socket.data.userId, to: targetId, at: Date.now() });
    game.gmUserId = targetId;
    game.settings = settingsOf(game);
    game.settings.organizerPlays = false;
    delete game.players[targetId];
    saveStore(store);
    broadcastGame(game.id);
    broadcastAdminStats();
  });

  socket.on('game:start', ({ gameId }) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'lobby') return;
    if (game.gmUserId && game.players[game.gmUserId]) {
      socket.emit('game:error', { message: 'Le Game Master ne peut pas figurer parmi les joueurs.' });
      return;
    }
    const s = settingsOf(game);

    if (!game.zone) {
      socket.emit('game:error', { message: 'Place d’abord le centre de la zone de jeu sur la carte.' });
      return;
    }
    if (s.reunionMode === 'manual' && !game.manualReunionPoint) {
      socket.emit('game:error', { message: 'Place le point de retrouvailles sur la carte, ou passe-le en aléatoire.' });
      return;
    }

    // Tirage au sort parmi les joueurs connectés (organisateur compris s'il joue).
    const connected = Object.values(game.players).filter((p) => p.connected);
    const wanted = s.huntedCount;
    const requiredPlayers = s.expressMode ? 2 : (s.minPlayers || MIN_PLAYERS);
    if (connected.length < requiredPlayers) {
      socket.emit('game:error', {
        message: `Il faut au moins ${requiredPlayers} joueurs connectés pour lancer une partie (actuellement ${connected.length}).`,
      });
      return;
    }
    if (connected.length <= wanted) {
      // Le réglage est en cause, pas le nombre de joueurs : le message doit le dire, sinon
      // l'organisateur cherche des joueurs en plus au lieu de baisser le nombre de chassés.
      socket.emit('game:error', {
        message: `Réglage impossible : ${wanted} chassé(s) pour ${connected.length} joueur(s) connecté(s). Il faut au moins un chasseur : réduis le nombre de chassés à ${connected.length - 1} au plus.`,
      });
      return;
    }
    for (const p of Object.values(game.players)) {
      if (!p.connected) delete game.players[p.userId];
    }
    const shuffled = connected
      .map((p) => ({ p, r: crypto.randomInt(0, 2 ** 32) }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.p);
    shuffled.forEach((p, i) => {
      Object.assign(
        p,
        newPlayer(
          {
            id: p.userId,
            firstName: p.firstName,
            lastName: p.lastName,
            pseudo: p.pseudo,
            avatarId: p.avatarId,
            phone: p.phone,
          },
          i < wanted ? 'hunted' : 'hunter',
          true
        ),
        {
          livePos: p.livePos,
          lastSeenAt: p.lastSeenAt,
          firstName: p.firstName,
          lastName: p.lastName,
          pseudo: p.pseudo,
          avatarId: p.avatarId,
          phone: p.phone,
        }
      );
      if (p.gameRole === 'hunted') {
        assignCaptureCode(game, p);
      }
      p.inventory = [];
      p.activeEffects = {};
    });

    const now = Date.now();
    const z = game.zone;
    game.status = 'running';
    game.paused = false;
    game.pausedAt = null;
    game._beacons = [];
    game._decoys = [];
    game._pendingCaptures = {};
    game.drops = [];
    if (s.boostsEnabled) {
      for (const p of Object.values(game.players)) {
        const starterKind = p.gameRole === 'hunted' ? 'ghost' : 'quick_scan';
        p.inventory = [makeInventoryItem(starterKind)];
      }
      if (s.boostDropCount > 0) {
        const boostKinds = Object.keys(BOOST_CATALOG);
        const pts = spreadRandomPointsInCircle(z.centerLat, z.centerLng, z.radiusMeters, s.boostDropCount);
        game.drops = pts.map((pt) => {
          const kind = boostKinds[crypto.randomInt(0, boostKinds.length)];
          return makeDrop(kind, pt.lat, pt.lng, now);
        });
      }
    }
    game.winner = null;
    game.winReason = null;
    game.startedAt = now;
    game.huntStartsAt = now + s.rallySeconds * 1000;
    game.huntStarted = false;
    game.endsAt = game.huntStartsAt + s.durationSeconds * 1000;
    game.nextPingAt = null;
    const hunters = Object.values(game.players).filter((p) => p.gameRole === 'hunter');
    if (s.rallyMode === 'individual') {
      const pts = spreadRandomPointsInCircle(z.centerLat, z.centerLng, z.radiusMeters, hunters.length);
      hunters.forEach((h, idx) => {
        h.rallyPoint = pts[idx] || { lat: z.centerLat, lng: z.centerLng };
      });
      game.rallyPoint = pts[0] || { lat: z.centerLat, lng: z.centerLng };
    } else {
      for (const h of hunters) h.rallyPoint = null;
      game.rallyPoint = randomPointInCircle(z.centerLat, z.centerLng, z.radiusMeters * 0.7);
    }
    // Extraction : dans la zone finale, pour rester atteignable jusqu'à la fin.
    const endZone = zoneAt(game, game.endsAt - 1);
    game.extractionPoint = s.extractionEnabled
      ? randomPointInCircle(z.centerLat, z.centerLng, (endZone?.radiusMeters || z.radiusMeters) * 0.8)
      : null;
    game.extractionAppearsAt = s.extractionEnabled
      ? Math.max(game.huntStartsAt, game.endsAt - s.extractionLeadSeconds * 1000)
      : null;
    game.extractionAnnounced = false;
    if (s.reunionMode === 'manual' && game.manualReunionPoint) {
      game.reunionPoint = game.manualReunionPoint;
    } else if (s.reunionMode === 'gm') {
      const gmPos = getGmLivePos(game);
      game.reunionPoint = gmPos ? { lat: gmPos.lat, lng: gmPos.lng } : null;
    } else {
      game.reunionPoint = randomPointInCircle(z.centerLat, z.centerLng, z.radiusMeters * 0.8);
    }

    if (s.rallySeconds === 0) {
      game.huntStarted = true;
      triggerHuntedPing(game, now);
    }
    saveStore(store);
    broadcastGame(game.id);
    broadcastAdminStats();
    io.to(`game:${game.id}`).emit('game:phase', { phase: s.rallySeconds > 0 ? 'rally' : 'hunt' });
  });

  socket.on('game:manualPing', ({ gameId }) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running' || !game.huntStarted || game.paused) return;
    triggerHuntedPing(game);
    broadcastGame(game.id);
    io.to(`game:${game.id}`).emit('game:ping', { pingedAt: Date.now() });
  });

  socket.on('gm:forcePing', ({ gameId, userId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running' || game.paused) return;
    const now = Date.now();
    if (userId) {
      const p = game.players[String(userId)];
      if (!p || p.gameRole !== 'hunted' || !isInPlay(p) || p.paused || !p.livePos) return;
      p.pingPos = { lat: p.livePos.lat, lng: p.livePos.lng, pingedAt: now };
      saveStore(store);
    } else {
      triggerHuntedPing(game, now);
    }
    broadcastGame(game.id);
    io.to(`game:${game.id}`).emit('game:ping', { pingedAt: now });
  });

  socket.on('gm:pauseGame', ({ gameId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running' || game.paused) return;
    game.paused = true;
    game.pausedAt = Date.now();
    game._pendingCaptures = {};
    sendAlert({
      game,
      targets: Object.keys(game.players),
      type: 'game-paused',
      title: 'Partie en pause',
      body: 'Le Game Master a mis la partie en pause. Arrête-toi à ta position actuelle et attends la reprise.',
      critical: true,
    });
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:resumeGame', ({ gameId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running' || !game.paused) return;
    const now = Date.now();
    const pausedAt = Number.isFinite(game.pausedAt) ? game.pausedAt : now;
    const pauseMs = Math.max(0, now - pausedAt);

    if (game.endsAt) game.endsAt += pauseMs;
    if (game.huntStartsAt) game.huntStartsAt += pauseMs;
    if (game.nextPingAt) game.nextPingAt += pauseMs;
    if (game.extractionAppearsAt) game.extractionAppearsAt += pauseMs;
    if (game.lastPingAt) game.lastPingAt += pauseMs;
    if (Array.isArray(game._decoys)) {
      for (const d of game._decoys) {
        if (d.expiresAt) d.expiresAt += pauseMs;
      }
    }
    if (Array.isArray(game._beacons)) {
      for (const b of game._beacons) {
        if (b.expiresAt) b.expiresAt += pauseMs;
      }
    }

    for (const p of Object.values(game.players)) {
      if (p.zoneDeadlineAt) p.zoneDeadlineAt += pauseMs;
      if (p.lastSeenAt && p.lastSeenAt <= pausedAt) p.lastSeenAt += pauseMs;
      if (p.activeEffects && typeof p.activeEffects === 'object') {
        for (const field of TIMED_EFFECT_FIELDS) {
          if (Number.isFinite(p.activeEffects[field])) p.activeEffects[field] += pauseMs;
        }
      }
      p._zoneTickAt = now;
    }

    game.paused = false;
    game.pausedAt = null;
    sendAlert({
      game,
      targets: Object.keys(game.players),
      type: 'game-resumed',
      title: 'Reprise de la partie',
      body: 'Le Game Master a relancé la partie. Tu peux reprendre !',
      critical: false,
    });
    saveStore(store);
    for (const p of Object.values(game.players)) {
      if (p.zoneTier > 0 && p.zoneDeadlineAt && !p.paused && isInPlay(p)) {
        emitZoneTier(game, p);
      }
    }
    broadcastGame(game.id);
  });

  socket.on('gm:liveTune', ({ gameId, deltaMinutes, pingIntervalSeconds } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running') return;
    const s = settingsOf(game);
    const now = Date.now();
    const effectiveNow = game.paused && Number.isFinite(game.pausedAt) ? Math.min(now, game.pausedAt) : now;
    let changed = false;

    if (deltaMinutes !== undefined && deltaMinutes !== null) {
      const deltaMin = Number(deltaMinutes);
      if (Number.isFinite(deltaMin) && deltaMin !== 0 && game.endsAt) {
        const deltaMs = Math.round(deltaMin * 60 * 1000);
        const minEnd = Math.max(effectiveNow + 10_000, (game.huntStartsAt || 0) + 10_000);
        const maxEnd = (game.huntStartsAt || effectiveNow) + 6 * 3600 * 1000;
        game.endsAt = Math.min(maxEnd, Math.max(minEnd, game.endsAt + deltaMs));
        if (game.huntStartsAt) {
          s.durationSeconds = Math.max(60, Math.min(6 * 3600, Math.round((game.endsAt - game.huntStartsAt) / 1000)));
        }
        if (s.extractionEnabled && !game.extractionAnnounced && game.extractionAppearsAt) {
          game.extractionAppearsAt = Math.max(
            game.huntStartsAt || effectiveNow,
            game.endsAt - s.extractionLeadSeconds * 1000
          );
        }
        changed = true;
      }
    }

    if (pingIntervalSeconds !== undefined && pingIntervalSeconds !== null) {
      const beforePing = s.pingIntervalSeconds;
      game.settings = mergeSettings(s, { pingIntervalSeconds });
      if (game.settings.pingIntervalSeconds !== beforePing) {
        changed = true;
        if (game.huntStarted && game.nextPingAt) {
          const effSec = getEffectivePingIntervalSec(game, effectiveNow);
          const base = game.lastPingAt || effectiveNow;
          game.nextPingAt = Math.max(effectiveNow, base + effSec * 1000);
        }
      }
    }

    if (!changed) return;
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:shrinkZone', ({ gameId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running' || !game.zone) return;
    const current = zoneAt(game, Date.now());
    const curRadius = current?.radiusMeters || game.zone.radiusMeters;
    const nextRadius = current?.nextRadiusMeters && current.nextRadiusMeters < curRadius
      ? Math.max(25, Math.round(current.nextRadiusMeters))
      : Math.max(25, Math.round(curRadius * 0.8));
    game.zone.radiusMeters = nextRadius;
    game.settings = settingsOf(game);
    if (game.settings.finalRadiusMeters > nextRadius) {
      game.settings.finalRadiusMeters = nextRadius;
    }
    sendAlert({
      game,
      targets: Object.keys(game.players),
      type: 'zone-shrink',
      title: 'Zone réduite',
      body: `La zone de jeu vient d’être réduite à ${nextRadius} m.`,
      critical: false,
    });
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:setZone', ({ gameId, zone } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status === 'finished') return;
    if (
      zone && isValidLatLng(Number(zone.centerLat), Number(zone.centerLng)) &&
      Number(zone.radiusMeters) >= 25 && Number(zone.radiusMeters) <= 20000
    ) {
      game.zone = {
        centerLat: Number(zone.centerLat),
        centerLng: Number(zone.centerLng),
        radiusMeters: Number(zone.radiusMeters),
      };
      if (game.status === 'running') {
        sendAlert({
          game,
          targets: Object.keys(game.players),
          type: 'zone-changed',
          title: 'Zone modifiée',
          body: 'Le Game Master a redéfini la zone de jeu.',
          critical: false,
        });
      }
      saveStore(store);
      broadcastGame(game.id);
    }
  });

  socket.on('gm:updateSettings', ({ gameId, settings, name } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status === 'finished') return;
    const prevReunionMode = settingsOf(game).reunionMode;
    game.settings = mergeSettings(game.settings, settings || {});
    if (game.gmUserId) game.settings.organizerPlays = false;
    if (typeof name === 'string' && name.trim()) game.name = name.trim().slice(0, 80);
    clearRtcPeersIfDisabled(game);
    syncReunionForMode(game, prevReunionMode, settings || {});
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:startHuntNow', ({ gameId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running' || !isRallyPhase(game)) return;
    const now = Date.now();
    const s = settingsOf(game);
    if (game.paused) game.pausedAt = now;
    game.huntStartsAt = now;
    game.huntStarted = true;
    game.endsAt = now + s.durationSeconds * 1000;
    if (s.extractionEnabled) {
      game.extractionAppearsAt = Math.max(now, game.endsAt - s.extractionLeadSeconds * 1000);
    }
    game.nextPingAt = now + s.pingIntervalSeconds * 1000;
    io.to(`game:${game.id}`).emit('game:phase', { phase: 'hunt' });
    sendAlert({
      game,
      targets: Object.keys(game.players),
      type: 'hunt-start',
      title: 'La chasse commence !',
      body: 'Le Game Master a lancé la chasse.',
      critical: true,
    });
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:setPlayerRole', ({ gameId, targetUserId, gameRole } = {}) => {
    const game = organizerGame(gameId);
    const p = game?.players[String(targetUserId || '')];
    if (!game || game.status !== 'running' || !p || p.extracted) return;
    if (gameRole !== 'hunter' && gameRole !== 'hunted') return;
    if (p.gameRole === gameRole) return;

    p.gameRole = gameRole;
    if (gameRole === 'hunted') {
      p.infected = false;
      p.atRally = false;
      assignCaptureCode(game, p);
    } else {
      delete p.captureCode;
      p.pingPos = null;
      p.atRally = false;
      if (settingsOf(game).rallyMode === 'individual' && !p.rallyPoint) {
        p.rallyPoint = game.zone
          ? randomPointInCircle(game.zone.centerLat, game.zone.centerLng, game.zone.radiusMeters * 0.75)
          : game.rallyPoint || null;
      }
    }
    clearNearState(game, p);
    clearPendingCapturesForUser(game, p.userId);
    sendAlert({
      game,
      targets: [p.userId],
      type: 'role-changed',
      title: 'Changement de rôle',
      body: gameRole === 'hunter'
        ? 'Le Game Master t’a passé Chasseur.'
        : 'Le Game Master t’a passé Chassé.',
      payload: { gameRole },
      critical: true,
    });
    checkWinConditions(game);
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:reinstatePlayer', ({ gameId, targetUserId, gameRole } = {}) => {
    const game = organizerGame(gameId);
    const p = game?.players[String(targetUserId || '')];
    if (!game || game.status !== 'running' || !p || p.extracted) return;
    if (gameRole !== undefined && gameRole !== null && gameRole !== 'hunter' && gameRole !== 'hunted') return;

    Object.assign(p, {
      eliminated: false,
      eliminationReason: null,
      eliminatedAt: null,
      captured: false,
      capturedAt: null,
      capturedBy: null,
      outOfZone: false,
      lives: Math.max(1, p.lives || 0),
    });
    clearZoneTier(p);
    clearNearState(game, p);

    if (gameRole === 'hunter' || gameRole === 'hunted') {
      p.gameRole = gameRole;
    }
    if (p.gameRole === 'hunted') {
      p.infected = false;
      p.atRally = false;
      assignCaptureCode(game, p);
    } else {
      delete p.captureCode;
      p.pingPos = null;
      p.atRally = false;
      if (settingsOf(game).rallyMode === 'individual' && !p.rallyPoint) {
        p.rallyPoint = game.zone
          ? randomPointInCircle(game.zone.centerLat, game.zone.centerLng, game.zone.radiusMeters * 0.75)
          : game.rallyPoint || null;
      }
    }

    sendAlert({
      game,
      targets: [p.userId],
      type: 'reinstated',
      title: 'Réintégré',
      body: gameRole
        ? `Vous avez été réintégré dans la partie en tant que ${gameRole === 'hunter' ? 'Chasseur' : 'Chassé'}.`
        : 'Vous avez été réintégré dans la partie.',
      critical: true,
    });
    sendAlert({
      game,
      targets: Object.keys(game.players).filter((id) => id !== p.userId),
      type: 'reinstated-other',
      title: 'Joueur réintégré',
      body: `Attention\u00a0: ${p.pseudo || p.firstName} a été réintégré.`,
      critical: false,
    });
    checkWinConditions(game);
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:setReunionHere', ({ gameId, lat, lng, point } = {}) => {
    const game = organizerGame(gameId);
    if (!game || (game.status === 'finished' && game.revealed)) return;
    const candidate = point && typeof point === 'object' ? point : { lat, lng };
    let latN = Number(candidate?.lat);
    let lngN = Number(candidate?.lng);
    if (!isValidLatLng(latN, lngN)) {
      const gmPos = getGmLivePos(game);
      if (!gmPos) return;
      latN = gmPos.lat;
      lngN = gmPos.lng;
    }
    game.gmLivePos = { lat: latN, lng: lngN, updatedAt: Date.now() };
    game.settings = settingsOf(game);
    game.settings.reunionMode = 'gm';
    game.manualReunionPoint = null;
    game.reunionPoint = { lat: latN, lng: lngN };
    if ((game.status === 'running' && !game.paused) || (game.status === 'finished' && !game.revealed)) {
      const tol = game.settings.pointToleranceMeters;
      for (const p of Object.values(game.players || {})) {
        if (p.livePos) p.atReunion = isNear(p.livePos, game.reunionPoint, tol);
      }
    }
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('gm:position', ({ gameId, lat, lng, accuracy } = {}) => {
    const game = organizerGame(gameId);
    if (!game) return;
    const latN = Number(lat);
    const lngN = Number(lng);
    if (!isValidLatLng(latN, lngN)) return;
    if (handleGmPosition(game, latN, lngN, accuracy, Date.now())) {
      broadcastGame(game.id);
    }
  });

  socket.on('gm:announce', ({ gameId, title, body } = {}) => {
    const game = organizerGame(gameId);
    if (!game) return;
    const cleanTitle = String(title || 'Annonce Game Master').trim().slice(0, 80);
    const cleanBody = String(body || '').trim().slice(0, 400);
    if (!cleanBody) return;
    sendAlert({
      game,
      targets: Object.keys(game.players),
      type: 'gm-announce',
      title: cleanTitle,
      body: cleanBody,
      critical: true,
    });
    io.to(`game:${game.id}`).emit('gm:announce', {
      title: cleanTitle,
      body: cleanBody,
      at: Date.now(),
    });
  });

  socket.on('game:finish', ({ gameId }) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'running') return;
    const end = evaluateEnd({ ...game, paused: false, endsAt: 0 }) || { winner: 'none', reason: '' };
    finishGame(game, end.winner, `Partie arrêtée par l’organisateur. ${end.reason}`.trim());
    broadcastGame(game.id);
  });

  // Correction manuelle par l'organisateur : éliminer ou remettre en jeu un joueur.
  socket.on('player:setEliminated', ({ gameId, targetUserId, eliminated }) => {
    const game = organizerGame(gameId);
    const p = game?.players[targetUserId];
    if (!game || game.status !== 'running' || !p) return;
    if (eliminated) {
      eliminate(p, 'organizer');
      clearPendingCapturesForUser(game, p.userId);
      notifyElimination(game, p);
      sendAlert({
        game,
        targets: [p.userId],
        type: 'eliminated-admin',
        title: 'Éliminé',
        body: 'Tu as été éliminé par le Game Master.',
        critical: true,
      });
      checkWinConditions(game);
    } else {
      Object.assign(p, { eliminated: false, eliminationReason: null, captured: false, capturedBy: null, lives: Math.max(1, p.lives || 0) });
    }
    saveStore(store);
    broadcastGame(game.id);
  });

  socket.on('player:beacon', ({ gameId, kind, lat, lng } = {}, callback) => {
    const code = String(gameId || '').toUpperCase();
    const game = store.games[code];
    const userId = socket.data.userId;
    const sender = game?.players?.[userId];
    if (!game || game.status !== 'running' || !sender || sender.gameRole !== 'hunter' || !isInPlay(sender) || sender.paused) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    if (game.paused) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Partie en pause.' });
      return;
    }
    const latN = Number(lat);
    const lngN = Number(lng);
    if (!isValidLatLng(latN, lngN)) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }

    const now = Date.now();
    const cleanKind = String(kind || 'pin').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 30) || 'pin';
    const beacon = {
      id: crypto.randomUUID(),
      userId,
      senderName: sender.pseudo || sender.firstName,
      kind: cleanKind,
      lat: latN,
      lng: lngN,
      createdAt: now,
      expiresAt: now + BEACON_TTL_MS,
    };
    if (!Array.isArray(game._beacons)) game._beacons = [];
    game._beacons = game._beacons.filter((b) => b.expiresAt > now).slice(-49);
    game._beacons.push(beacon);

    // Balise éphémère diffusée uniquement aux autres chasseurs encore en jeu.
    const room = io.sockets.adapter.rooms.get(`game:${code}`);
    if (room) {
      for (const sid of room) {
        const sock = io.sockets.sockets.get(sid);
        const targetId = sock?.data.userId;
        const target = targetId ? game.players[targetId] : null;
        if (sock && target && target.userId !== userId && target.gameRole === 'hunter' && isInPlay(target)) {
          sock.emit('player:beacon', beacon);
        }
      }
    }
    if (typeof callback === 'function') callback({ ok: true, beacon });
  });

  socket.on('gm:spawnBoost', ({ gameId, kind, lat, lng } = {}, callback) => {
    const game = organizerGame(gameId);
    const meta = BOOST_CATALOG[String(kind || '')];
    const latN = lat === null || lat === '' ? NaN : Number(lat);
    const lngN = lng === null || lng === '' ? NaN : Number(lng);
    if (!game || game.status !== 'running' || !meta || !isValidLatLng(latN, lngN)) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    if (!Array.isArray(game.drops)) game.drops = [];
    const drop = makeDrop(meta.kind, latN, lngN, Date.now());
    game.drops.push(drop);
    saveStore(store);
    broadcastGame(game.id);
    if (typeof callback === 'function') callback({ ok: true, drop });
  });

  socket.on('player:useBoost', ({ gameId, boostId } = {}, callback) => {
    const code = String(gameId || '').toUpperCase();
    const game = store.games[code];
    const p = game?.players?.[socket.data.userId];
    if (!game || game.status !== 'running' || game.paused || !p || !isInPlay(p) || p.paused) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    if (!Array.isArray(p.inventory)) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    const idx = p.inventory.findIndex((item) => item && item.id === String(boostId || ''));
    if (idx === -1) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    const candidate = p.inventory[idx];
    const meta = BOOST_CATALOG[candidate?.kind];
    if (!meta) {
      if (typeof callback === 'function') callback({ ok: false });
      return;
    }
    const now = Date.now();
    if (meta.kind === 'decoy' && !p.livePos && !p.pingPos) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Position GPS requise pour poser un leurre.' });
      return;
    }

    p.inventory.splice(idx, 1);
    if (!p.activeEffects || typeof p.activeEffects !== 'object') p.activeEffects = {};

    if (meta.kind === 'ghost') {
      p.activeEffects.ghostNextPing = true;
    } else if (meta.kind === 'decoy') {
      const decoyPos = p.livePos || p.pingPos;
      if (!Array.isArray(game._decoys)) game._decoys = [];
      game._decoys = game._decoys.filter((d) => d.expiresAt > now);
      game._decoys.push({
        id: randomCode(6),
        userId: p.userId,
        firstName: p.firstName,
        pseudo: p.pseudo || p.firstName,
        lat: decoyPos.lat,
        lng: decoyPos.lng,
        createdAt: now,
        expiresAt: now + 60_000,
      });
    } else if (meta.kind === 'quick_scan') {
      pingHuntedPlayers(game, now);
      io.to(`game:${game.id}`).emit('game:ping', { pingedAt: now });
    } else {
      applyTimedEffect(p, meta.kind, now);
      if (meta.kind === 'zone_shield') {
        dispatchZoneEvents(game, p, tickZone(game, p, now));
      }
    }

    saveStore(store);
    broadcastGame(game.id);
    if (typeof callback === 'function') callback({ ok: true, kind: meta.kind });
  });

  socket.on('player:techPause', ({ gameId, reason } = {}) => {
    const code = String(gameId || '').toUpperCase();
    const game = store.games[code];
    const p = game?.players?.[socket.data.userId];
    if (!game || !p || (game.status !== 'running' && game.status !== 'finished') || !isInPlay(p)) return;
    const now = Date.now();
    const cleanReason = String(reason || 'technical').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 80) || 'technical';
    p.techPause = { at: now, reason: cleanReason };
    saveStore(store);
    const mgrId = managerUserId(game);
    emitToUser(game.id, mgrId, 'player:techPause', {
      userId: p.userId,
      firstName: p.firstName,
      pseudo: p.pseudo || p.firstName,
      reason: cleanReason,
      at: now,
    });
    broadcastGame(game.id);
  });

  socket.on('gm:clearTechPause', ({ gameId, targetUserId, userId } = {}) => {
    const game = organizerGame(gameId);
    if (!game) return;
    const uid = String(targetUserId || userId || '');
    const p = game.players?.[uid];
    if (!p || !p.techPause) return;
    p.techPause = null;
    saveStore(store);
    emitToUser(game.id, p.userId, 'player:techPauseCleared', { userId: p.userId });
    broadcastGame(game.id);
  });

  socket.on('player:position', ({ gameId, lat, lng, accuracy }) => {
    const code = String(gameId || '').toUpperCase();
    const game = store.games[code];
    const userId = socket.data.userId;
    const isGmUser = Boolean(game && userId && requireGameMaster(game, userId));
    if (!game || !userId || (!game.players[userId] && !isGmUser)) return;

    const latN = Number(lat);
    const lngN = Number(lng);
    if (!isValidLatLng(latN, lngN)) return;

    const now = Date.now();
    if (!game.players[userId]) {
      if (handleGmPosition(game, latN, lngN, accuracy, now)) {
        broadcastGame(code);
      }
      return;
    }

    const gmReunionChanged = isGmUser ? handleGmPosition(game, latN, lngN, accuracy, now) : false;
    const player = game.players[userId];
    const prevPos = player.livePos ? { ...player.livePos } : null;
    player.livePos = {
      lat: latN,
      lng: lngN,
      accuracy: Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
      updatedAt: now,
    };

    // Suivi indépendant de la phase : il doit aussi tourner pendant le regroupement (finished, non révélée).
    player.lastSeenAt = now;
    player._unreachableNotified = false;
    if (now - (player._lastGuestTouchAt || 0) > 60_000) {
      player._lastGuestTouchAt = now;
      const guestRecord = store.users.find((u) => u.id === userId);
      if (guestRecord?.guest) guestRecord.lastActiveAt = now;
    }
    const tracking = (game.status === 'running' && !game.paused) || (game.status === 'finished' && !game.revealed);
    if (tracking) {
      if (game.reunionPoint) player.atReunion = isNear(player.livePos, game.reunionPoint, settingsOf(game).pointToleranceMeters);
      const point = recordTrackPoint(game, player, player.livePos, now, isFinalSprint(game, now));
      if (point) {
        appendTracePoint(game.id, userId, point);
        socket.emit('trace:point', point);
      }
    }

    const changed = game.status === 'running' && !game.paused ? applyPositionRules(game, player, prevPos, now) : false;
    if (changed) checkWinConditions(game);

    if (changed || gmReunionChanged || game.status !== 'running') {
      broadcastGame(code);
    } else {
      broadcastPositionDelta(game, player, now);
    }
  });

  socket.on('capture:proximityRequest', ({ gameId, targetUserId } = {}, callback) => {
    const reply = typeof callback === 'function' ? callback : () => {};
    const code = String(gameId || '').trim().toUpperCase();
    const targetId = String(targetUserId || '').trim();
    const game = store.games[code];
    const userId = socket.data.userId;

    if (!game || game.status !== 'running') {
      return reply({ ok: false, error: 'Partie non démarrée ou terminée.' });
    }
    if (game.paused) {
      return reply({ ok: false, error: 'La partie est actuellement en pause.' });
    }
    const now = Date.now();
    if (isRallyPhase(game, now)) {
      return reply({ ok: false, error: 'La chasse n’a pas encore commencé (ralliement en cours).' });
    }
    const s = settingsOf(game);
    if (s.proximityCaptureMode === 'off') {
      return reply({ ok: false, error: 'La capture de proximité est désactivée.' });
    }

    const hunter = game.players?.[userId];
    if (!hunter || hunter.gameRole !== 'hunter') {
      return reply({ ok: false, error: 'Seul un chasseur de cette partie peut capturer.' });
    }
    if (!isInPlay(hunter) || hunter.paused) {
      return reply({ ok: false, error: 'Tu es éliminé ou en pause, tu ne peux pas capturer.' });
    }
    if (hunter.activeEffects?.blackoutUntil > now) {
      return reply({ ok: false, error: 'Impossible de capturer pendant un Blackout.' });
    }
    if (!hasFreshPosition(hunter, now)) {
      return reply({ ok: false, error: 'Ta position GPS est requise ou trop ancienne.' });
    }

    const target = targetId ? game.players?.[targetId] : null;
    if (!target || target.userId === hunter.userId) {
      return reply({ ok: false, error: 'Cible introuvable.' });
    }
    if (target.gameRole !== 'hunted') {
      return reply({ ok: false, error: `${target.firstName} n’est pas un chassé.` });
    }
    if (target.captured || !isInPlay(target) || target.paused) {
      return reply({ ok: false, error: `${target.firstName} n’est plus en jeu.` });
    }
    if (!hasFreshPosition(target, now)) {
      return reply({ ok: false, error: 'Position GPS de la cible indisponible ou expirée.' });
    }

    const dist = haversineMeters(
      Number(hunter.livePos.lat),
      Number(hunter.livePos.lng),
      Number(target.livePos.lat),
      Number(target.livePos.lng)
    );
    if (!Number.isFinite(dist) || dist > PROXIMITY_CAPTURE_METERS) {
      return reply({
        ok: false,
        error: `Cible trop éloignée (${Math.round(dist)} m, max ${PROXIMITY_CAPTURE_METERS} m).`,
      });
    }
    const distanceMeters = Math.round(dist);

    if (s.proximityCaptureMode === 'instant') {
      const result = executeCapture(game, hunter, target, now, 'proximity');
      return reply({ ...result, mode: 'instant' });
    }

    if (!game._pendingCaptures || typeof game._pendingCaptures !== 'object') {
      game._pendingCaptures = {};
    }
    const existing = game._pendingCaptures[target.userId];
    if (existing && existing.expiresAt > now) {
      return reply({
        ok: false,
        error: 'Une demande de confirmation est déjà en attente pour ce joueur.',
        pending: true,
        requestId: existing.requestId,
        expiresAt: existing.expiresAt,
      });
    }

    const requestId = crypto.randomUUID();
    const hunterPseudo = hunter.pseudo || hunter.firstName;
    const expiresAt = now + PROXIMITY_CONFIRM_TTL_MS;
    game._pendingCaptures[target.userId] = {
      requestId,
      hunterId: hunter.userId,
      hunterPseudo,
      targetUserId: target.userId,
      distanceMeters,
      createdAt: now,
      expiresAt,
    };

    emitToUser(game.id, target.userId, 'capture:proximityRequest', {
      gameId: game.id,
      requestId,
      hunterId: hunter.userId,
      hunterPseudo,
      distanceMeters,
      expiresAt,
    });
    void sendPushToUsers([target.userId], {
      type: 'proximity-capture-request',
      title: 'Capture à proximité !',
      body: `${hunterPseudo} te demande de confirmer ta capture (${distanceMeters} m).`,
      gameId: game.id,
      requestId,
      tag: `${game.id}:prox:${target.userId}`,
      critical: true,
    }).catch((err) => console.error('Erreur envoi push proximité:', err.message));

    broadcastGame(game.id);
    return reply({
      ok: true,
      mode: 'confirm',
      pending: true,
      requestId,
      expiresAt,
      distanceMeters,
    });
  });

  socket.on('capture:proximityRespond', ({ gameId, requestId, accept } = {}, callback) => {
    const reply = typeof callback === 'function' ? callback : () => {};
    const code = String(gameId || '').trim().toUpperCase();
    const reqId = String(requestId || '').trim();
    const accepted = Boolean(accept);
    const game = store.games[code];
    const userId = socket.data.userId;

    if (!game || game.status !== 'running') {
      return reply({ ok: false, error: 'Partie non démarrée ou terminée.' });
    }
    if (game.paused) {
      return reply({ ok: false, error: 'La partie est actuellement en pause.' });
    }
    const target = game.players?.[userId];
    if (!target || target.gameRole !== 'hunted' || target.captured || !isInPlay(target) || target.paused) {
      return reply({ ok: false, error: 'Action impossible dans ton état actuel.' });
    }

    const pending = game._pendingCaptures?.[userId];
    const now = Date.now();
    if (!pending || !reqId || pending.requestId !== reqId) {
      return reply({ ok: false, error: 'Demande de capture introuvable.' });
    }
    if (pending.expiresAt <= now) {
      delete game._pendingCaptures[userId];
      broadcastGame(game.id);
      return reply({ ok: false, error: 'Demande de capture expirée.' });
    }

    delete game._pendingCaptures[userId];

    if (accepted) {
      const hunter = game.players?.[pending.hunterId];
      if (!hunter || hunter.gameRole !== 'hunter' || !isInPlay(hunter) || hunter.paused) {
        broadcastGame(game.id);
        return reply({ ok: false, error: 'Le chasseur n’est plus en jeu.' });
      }
      const result = executeCapture(game, hunter, target, now, 'proximity_confirm');
      return reply({ ...result, accepted: true });
    }

    const declinedPayload = {
      gameId: game.id,
      requestId: pending.requestId,
      hunterId: pending.hunterId,
      targetUserId: target.userId,
      targetPseudo: target.pseudo || target.firstName,
    };
    io.to(`game:${game.id}`).emit('capture:proximityDeclined', declinedPayload);
    broadcastGame(game.id);
    return reply({
      ok: true,
      accepted: false,
      declined: true,
      requestId: pending.requestId,
    });
  });

  // Détresse : le joueur sort du jeu (ni capturable, ni pingé, zone gelée, ne compte plus pour la victoire).
  // Lui-même ne peut pas se remettre en jeu : seul l'organisateur lève l'alerte.
  socket.on('player:help', ({ gameId, reason } = {}) => {
    const game = store.games[String(gameId || '').toUpperCase()];
    const p = game?.players[socket.data.userId];
    if (!game || !p || (game.status !== 'running' && game.status !== 'finished') || p.help) return;
    const now = Date.now();
    p.help = {
      at: now,
      lat: p.livePos?.lat ?? null,
      lng: p.livePos?.lng ?? null,
      reason: reason === 'battery' ? 'battery' : 'other',
    };
    setPaused(p, true, now);
    clearPendingCapturesForUser(game, p.userId);
    saveStore(store);
    const mgrId = managerUserId(game);
    emitToUser(game.id, mgrId, 'help:raised', {
      userId: p.userId,
      firstName: p.firstName,
      lat: p.help.lat,
      lng: p.help.lng,
      at: now,
      reason: p.help.reason,
    });
    // Les autres sont prévenus, sans aucune position.
    const room = io.sockets.adapter.rooms.get(`game:${game.id}`);
    for (const sid of room || []) {
      const s = io.sockets.sockets.get(sid);
      if (s && s.data.userId !== p.userId && s.data.userId !== mgrId) {
        s.emit('help:notice', { firstName: p.firstName });
      }
    }
    broadcastGame(game.id);
  });

  // Levée de la détresse : organisateur seul (identité de session), pour un joueur donné.
  socket.on('player:help:clear', ({ gameId, targetUserId } = {}) => {
    const game = organizerGame(gameId);
    if (!game) return;
    const p = game.players[String(targetUserId || '')];
    if (!p || !p.help) return;
    p.help = null;
    const resumeBase = game.paused && Number.isFinite(game.pausedAt) ? game.pausedAt : Date.now();
    setPaused(p, false, resumeBase);
    saveStore(store);
    if (game.status === 'running' && p.zoneDeadlineAt) emitZoneTier(game, p);
    broadcastGame(game.id);
  });

  // Révélation manuelle : organisateur seul, partie terminée. S'il joue, il doit être arrivé.
  socket.on('game:reveal', ({ gameId } = {}) => {
    const game = organizerGame(gameId);
    if (!game || game.status !== 'finished' || game.revealed) return;
    const me = game.players[socket.data.userId];
    if (me && game.reunionPoint && !me.atReunion) return;
    revealGame(game, 'organizer');
  });

  // Revanche en 1 tap : organisateur ou GM uniquement, sur une partie terminée.
  socket.on('game:rematch', ({ gameId } = {}, callback) => {
    const game = organizerGame(gameId);
    const user = findUser(socket.data.userId);
    if (!game || !user || user.isAdmin || game.status !== 'finished') {
      if (typeof callback === 'function') {
        callback({ ok: false, error: 'Impossible de créer une revanche pour cette partie.' });
      }
      return;
    }

    let code = generateGameCode();
    while (store.games[code]) code = generateGameCode();

    const newSettings = mergeSettings({}, settingsOf(game));
    const isDedicatedGm = !newSettings.organizerPlays;

    const suffix = ' (Revanche)';
    const rawBase = String(game.name || '').replace(/(?:\s*\(Revanche\))+\s*$/i, '').trim();
    const cleanBaseName = (rawBase || `Chasse ${code}`).slice(0, 80 - suffix.length).trim();
    const rematchName = `${cleanBaseName}${suffix}`;

    const newGame = {
      id: code,
      name: rematchName,
      organizerId: user.id,
      gmUserId: isDedicatedGm ? user.id : null,
      gmHistory: [],
      settings: newSettings,
      zone: game.zone && isValidLatLng(Number(game.zone.centerLat), Number(game.zone.centerLng))
        ? {
            centerLat: Number(game.zone.centerLat),
            centerLng: Number(game.zone.centerLng),
            radiusMeters: Number(game.zone.radiusMeters),
          }
        : null,
      manualReunionPoint:
        newSettings.reunionMode === 'manual' && game.manualReunionPoint
          ? { lat: Number(game.manualReunionPoint.lat), lng: Number(game.manualReunionPoint.lng) }
          : null,
      reunionPoint:
        newSettings.reunionMode === 'manual' && game.manualReunionPoint
          ? { lat: Number(game.manualReunionPoint.lat), lng: Number(game.manualReunionPoint.lng) }
          : null,
      status: 'lobby',
      paused: false,
      pausedAt: null,
      winner: null,
      winReason: null,
      createdAt: Date.now(),
      startedAt: null,
      endsAt: null,
      lastPingAt: null,
      nextPingAt: null,
      players: {},
    };

    if (newSettings.organizerPlays && !newGame.gmUserId) {
      newGame.players[user.id] = newPlayer(user, 'hunter', false);
    }

    store.games[code] = newGame;
    saveStore(store);
    broadcastAdminStats();

    const payload = { code: newGame.id, gameId: newGame.id, name: newGame.name };
    io.to(`game:${game.id}`).emit('game:rematchCreated', payload);
    if (typeof callback === 'function') callback({ ok: true, ...payload });
  });

  socket.on('disconnect', () => {
    const { gameId, userId } = socket.data || {};
    const game = gameId ? store.games[gameId] : null;
    if (!game || !userId) return;
    if (hasOtherSocketInGame(gameId, userId, socket.id)) return;
    if (game.players[userId]) {
      game.players[userId].connected = false;
      broadcastGame(gameId);
      broadcastAdminStats();
    }
    if (game._rtcPeers?.delete(userId)) {
      notifyRtcPeerLeft(game, userId);
      broadcastRtcPeers(game);
    }
  });
});

if (process.env.NODE_ENV === 'production') {
  const distPath = path.join(__dirname, '..', 'dist');
  app.use(
    express.static(distPath, {
      setHeaders(res, filePath) {
        const name = path.basename(filePath);
        if (name === 'sw.js') {
          // Le service worker doit toujours être relu : sinon une version reste coincée.
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Service-Worker-Allowed', '/');
        } else if (name === 'index.html') {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (name.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
        } else if (/\.(png|svg|ico)$/.test(name)) {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          // Noms versionnés par Vite : immuables.
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  if (req.path.startsWith('/api/')) {
    console.error('Erreur API:', err);
    return res.status(500).json({ error: 'Erreur interne du serveur.' });
  }
  return next(err);
});

server.listen(PORT, () => {
  console.log(`Serveur Parkour Human Track ${APP_VERSION} démarré sur http://localhost:${PORT}`);
});

// Arrêt propre (docker stop) : on sauvegarde l'état en mémoire avant de quitter.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} reçu : sauvegarde et arrêt.`);
  if (adminStatsTimer) {
    clearTimeout(adminStatsTimer);
    adminStatsTimer = null;
  }
  saveStore(store);
  flushTraces();
  io.close();
  server.close(() => {
    closePushDb();
    closeStoreDb();
    process.exit(0);
  });
  setTimeout(() => {
    closePushDb();
    closeStoreDb();
    process.exit(0);
  }, 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
