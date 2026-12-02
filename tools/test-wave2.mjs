import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function cookieHeader(res) {
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

async function api(baseUrl, pathname, { method = 'GET', body, cookie = '' } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data, setCookie: cookieHeader(res) };
}

function connectSocket(baseUrl, cookie) {
  return new Promise((resolve, reject) => {
    const s = ioClient(baseUrl, {
      transports: ['websocket'],
      extraHeaders: cookie ? { Cookie: cookie } : undefined,
    });
    const timer = setTimeout(() => {
      s.close();
      reject(new Error('Socket connect timeout'));
    }, 5000);
    s.once('connect', () => {
      clearTimeout(timer);
      resolve(s);
    });
    s.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout waiting for ${event}`));
    }, timeoutMs);
    function handler(payload) {
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(payload);
      }
    }
    socket.on(event, handler);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pht-wave2-'));
const port = await getFreePort();
const baseUrl = `http://127.0.0.1:${port}`;
const serverProc = spawn(process.execPath, ['server/index.js'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(port),
    DATA_DIR: tmpDir,
    NODE_ENV: 'development',
    MAILER_DRIVER: 'off',
    SESSION_SECRET: 'test-wave2-secret',
    ADMIN_PASSWORD: 'TestAdminPassword!2026',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const sockets = [];
function track(s) {
  sockets.push(s);
  return s;
}

let srvErr = '';
serverProc.stderr.on('data', (d) => { srvErr += d.toString(); });
let srvOut = '';
serverProc.stdout.on('data', (d) => { srvOut += d.toString(); });

try {
  // Attend que le serveur soit prêt.
  let lastFetchErr = null;
  await new Promise((resolve, reject) => {
    const deadline = Date.now() + 8000;
    const poll = async () => {
      try {
        const r = await fetch(`${baseUrl}/api/health`);
        if (r.ok) return resolve();
        lastFetchErr = new Error(`HTTP ${r.status}`);
      } catch (err) {
        lastFetchErr = err;
      }
      if (Date.now() > deadline) {
        return reject(new Error(`Server failed to start: ${lastFetchErr?.message}; out=${srvOut}; err=${srvErr}`));
      }
      setTimeout(poll, 100);
    };
    poll();
  });
  console.log('OK  serveur démarré sur', baseUrl);

  // Création de deux comptes organisateurs/joueurs
  const regOrg = await api(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      firstName: 'Alex',
      lastName: 'Martin',
      pseudo: 'AlexOrga',
      email: 'alex@example.com',
      phone: '',
      password: 'Parkour!2026',
      passwordConfirm: 'Parkour!2026',
    },
  });
  assert.equal(regOrg.status, 201);
  const orgCookie = regOrg.setCookie;

  const regP2 = await api(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      firstName: 'Sam',
      lastName: 'Dupont',
      pseudo: 'SamPlayer',
      email: 'sam@example.com',
      phone: '',
      password: 'Parkour!2026',
      passwordConfirm: 'Parkour!2026',
    },
  });
  assert.equal(regP2.status, 201);
  const p2Cookie = regP2.setCookie;

  // 1. Valeurs par défaut à la création (POST /api/games)
  const gPlay = await api(baseUrl, '/api/games', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      name: 'Session Amis',
      organizerPlays: true,
      rallySeconds: 0,
      zone: { centerLat: 48.85, centerLng: 2.35, radiusMeters: 400 },
    },
  });
  assert.equal(gPlay.status, 201);
  assert.equal(gPlay.data.game.settings.organizerPlays, true);
  assert.equal(gPlay.data.game.settings.autoRevealStats, true);
  assert.equal(gPlay.data.game.settings.enableComms, false);
  assert.equal(gPlay.data.game.gmUserId, null);

  const gGm = await api(baseUrl, '/api/games', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      name: 'Grand Event',
      organizerPlays: false,
      rallySeconds: 0,
      zone: { centerLat: 48.85, centerLng: 2.35, radiusMeters: 500 },
    },
  });
  assert.equal(gGm.status, 201);
  assert.equal(gGm.data.game.settings.organizerPlays, false);
  assert.equal(gGm.data.game.settings.autoRevealStats, false);
  assert.equal(gGm.data.game.settings.enableComms, true);
  assert.equal(gGm.data.game.gmUserId, regOrg.data.user.id);

  const gOverride = await api(baseUrl, '/api/games', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      name: 'Custom Override',
      organizerPlays: true,
      autoRevealStats: false,
      enableComms: true,
    },
  });
  assert.equal(gOverride.status, 201);
  assert.equal(gOverride.data.game.settings.autoRevealStats, false);
  assert.equal(gOverride.data.game.settings.enableComms, true);
  console.log('OK  POST /api/games défauts autoRevealStats & enableComms + overrides');

  // 2. Partie avec organizerPlays=true : updateSettings, comms off/on, finish -> autoReveal immediate + revanche
  const codePlay = gPlay.data.game.id;
  const joinP2 = await api(baseUrl, `/api/games/${codePlay}/join`, {
    method: 'POST',
    cookie: p2Cookie,
    body: {},
  });
  assert.equal(joinP2.status, 200);

  const joinGuest = await api(baseUrl, `/api/games/${codePlay}/join`, {
    method: 'POST',
    body: { nickname: 'Invité1' },
  });
  assert.equal(joinGuest.status, 200);
  const guestCookie = joinGuest.setCookie;
  assert.ok(guestCookie);

  const sOrg = track(await connectSocket(baseUrl, orgCookie));
  const sP2 = track(await connectSocket(baseUrl, p2Cookie));
  const sGuest = track(await connectSocket(baseUrl, guestCookie));

  sOrg.emit('game:join', { gameId: codePlay });
  sP2.emit('game:join', { gameId: codePlay });
  sGuest.emit('game:join', { gameId: codePlay });
  await waitForEvent(sOrg, 'game:state', (st) => st.id === codePlay && st.players.length === 3);

  // Vérifie enableComms=false bloque rtc:join, puis updateSettings active enableComms=true
  sOrg.emit('rtc:join', { gameId: codePlay });
  await new Promise((r) => setTimeout(r, 150));

  const stateCommsOnP = waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === codePlay && st.settings.enableComms === true
  );
  sOrg.emit('game:updateSettings', { gameId: codePlay, settings: { enableComms: true } });
  await stateCommsOnP;

  const rtcJoinedP = waitForEvent(sOrg, 'rtc:peers', (p) => p.peers.length === 1);
  sOrg.emit('rtc:join', { gameId: codePlay });
  await rtcJoinedP;

  // Repasse enableComms=false avant lancement : nettoie les pairs RTC
  const rtcClearedP = waitForEvent(sOrg, 'rtc:peers', (p) => p.peers.length === 0);
  sOrg.emit('game:updateSettings', { gameId: codePlay, settings: { enableComms: false } });
  await rtcClearedP;
  console.log('OK  game:updateSettings accepte autoRevealStats/enableComms et contrôle WebRTC');

  // Lancement de la partie, enregistrement d'un point de tracé, puis game:finish -> révélation immédiate
  const startedP = waitForEvent(sOrg, 'game:state', (st) => st.id === codePlay && st.status === 'running');
  sOrg.emit('game:start', { gameId: codePlay });
  await startedP;

  sP2.emit('player:position', { gameId: codePlay, lat: 48.85, lng: 2.35, accuracy: 5 });
  await waitForEvent(sP2, 'trace:point');

  // Revanche refusée avant la fin
  const rematchEarly = await emitAck(sOrg, 'game:rematch', { gameId: codePlay });
  assert.equal(rematchEarly.ok, false);

  const revealedEvtP = waitForEvent(sP2, 'game:revealed', (d) => d.by === 'auto');
  const finishedStateP = waitForEvent(
    sP2,
    'game:state',
    (st) => st.id === codePlay && st.status === 'finished' && st.revealed === true
  );
  sOrg.emit('game:finish', { gameId: codePlay });
  await revealedEvtP;
  const finishedState = await finishedStateP;
  assert.equal(finishedState.revealedBy, 'auto');
  assert.ok(finishedState.players.every((p) => p.stats && typeof p.stats.distanceM === 'number'));

  // Tracés immédiatement lisibles sans appel à game:reveal
  const tracesRes = await api(baseUrl, `/api/games/${codePlay}/traces`, { cookie: p2Cookie });
  assert.equal(tracesRes.status, 200);
  assert.ok(Array.isArray(tracesRes.data.traces[regP2.data.user.id]));
  assert.equal(tracesRes.data.traces[regP2.data.user.id].length, 1);

  // Appel supplémentaire à game:reveal ne casse rien et ne duplique pas l'historique
  sOrg.emit('game:reveal', { gameId: codePlay });
  await new Promise((r) => setTimeout(r, 150));

  const histRes = await api(baseUrl, '/api/me/history', { cookie: p2Cookie });
  assert.equal(histRes.status, 200);
  assert.equal(histRes.data.history.filter((h) => h.gameId === codePlay).length, 1);
  console.log('OK  autoRevealStats=true révèle stats + tracés immédiatement et enregistre 1 seule entrée d’historique');

  // 3. Revanche en 1 tap (organizerPlays=true)
  // Un non-organisateur ne peut pas déclencher la revanche
  const rematchDenied = await emitAck(sP2, 'game:rematch', { gameId: codePlay });
  assert.equal(rematchDenied.ok, false);

  const rematchP2Evt = waitForEvent(sP2, 'game:rematchCreated');
  const rematchGuestEvt = waitForEvent(sGuest, 'game:rematchCreated');
  const rematchAck = await emitAck(sOrg, 'game:rematch', { gameId: codePlay });
  assert.equal(rematchAck.ok, true);
  assert.notEqual(rematchAck.code, codePlay);
  assert.equal(rematchAck.name, 'Session Amis (Revanche)');

  const [evP2, evGuest] = await Promise.all([rematchP2Evt, rematchGuestEvt]);
  assert.equal(evP2.code, rematchAck.code);
  assert.equal(evGuest.code, rematchAck.code);

  // Le joueur invité existant (avec son cookie, sans nickname) et le joueur inscrit rejoignent sans friction
  const rJoinGuest = await api(baseUrl, `/api/games/${rematchAck.code}/join`, {
    method: 'POST',
    cookie: guestCookie,
    body: {},
  });
  assert.equal(rJoinGuest.status, 200);
  assert.equal(rJoinGuest.data.gameId, rematchAck.code);

  const rJoinP2 = await api(baseUrl, `/api/games/${rematchAck.code}/join`, {
    method: 'POST',
    cookie: p2Cookie,
    body: {},
  });
  assert.equal(rJoinP2.status, 200);

  // Vérifie que l'émetteur (organisateur qui joue) est déjà dans newGame.players et que la revanche démarre
  sOrg.emit('game:join', { gameId: rematchAck.code });
  sP2.emit('game:join', { gameId: rematchAck.code });
  sGuest.emit('game:join', { gameId: rematchAck.code });
  const rematchLobby = await waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === rematchAck.code && st.players.length === 3 && st.players.every((p) => p.connected)
  );
  assert.equal(rematchLobby.settings.autoRevealStats, true);
  assert.equal(rematchLobby.settings.enableComms, false);
  assert.deepEqual(rematchLobby.zone, gPlay.data.game.zone);

  const rematchStartedP = waitForEvent(sOrg, 'game:state', (st) => st.id === rematchAck.code && st.status === 'running');
  sOrg.emit('game:start', { gameId: rematchAck.code });
  await rematchStartedP;
  sOrg.emit('game:finish', { gameId: rematchAck.code });
  await waitForEvent(sOrg, 'game:state', (st) => st.id === rematchAck.code && st.status === 'finished');

  // Double revanche : ne doit pas empiler "(Revanche) (Revanche)"
  const rematch2Ack = await emitAck(sOrg, 'game:rematch', { gameId: rematchAck.code });
  assert.equal(rematch2Ack.ok, true);
  assert.equal(rematch2Ack.name, 'Session Amis (Revanche)');
  console.log('OK  game:rematch (mode joueur) + nom propre sans doublon + join sans friction pour invité');

  // 4. Mode GM dédié : préservation complète (autoRevealStats=false, enableComms=true, gm:updateSettings, rematch GM)
  const codeGm = gGm.data.game.id;
  await api(baseUrl, `/api/games/${codeGm}/join`, { method: 'POST', cookie: p2Cookie, body: {} });
  await api(baseUrl, `/api/games/${codeGm}/join`, { method: 'POST', cookie: guestCookie, body: {} });
  const joinGuest2 = await api(baseUrl, `/api/games/${codeGm}/join`, { method: 'POST', body: { nickname: 'Invité2' } });
  assert.equal(joinGuest2.status, 200);
  const sGuest2 = track(await connectSocket(baseUrl, joinGuest2.setCookie));

  sOrg.emit('game:join', { gameId: codeGm });
  sP2.emit('game:join', { gameId: codeGm });
  sGuest.emit('game:join', { gameId: codeGm });
  sGuest2.emit('game:join', { gameId: codeGm });
  const gmLobby = await waitForEvent(sOrg, 'game:state', (st) => st.id === codeGm && st.players.length === 3);
  assert.equal(gmLobby.gmUserId, regOrg.data.user.id);

  // gm:updateSettings accepte enableComms et autoRevealStats et conserve organizerPlays=false
  const gmUpdatedP = waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === codeGm && st.settings.enableComms === false && st.settings.autoRevealStats === false
  );
  sOrg.emit('gm:updateSettings', {
    gameId: codeGm,
    settings: { enableComms: false, organizerPlays: true },
  });
  const gmUpdated = await gmUpdatedP;
  assert.equal(gmUpdated.settings.organizerPlays, false);

  const gmReEnabledP = waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === codeGm && st.settings.enableComms === true
  );
  sOrg.emit('gm:updateSettings', { gameId: codeGm, settings: { enableComms: true } });
  await gmReEnabledP;

  // WebRTC fonctionne pour le GM
  const gmRtcP = waitForEvent(sOrg, 'rtc:peers', (p) => p.peers.some((x) => x.userId === regOrg.data.user.id));
  sOrg.emit('rtc:join', { gameId: codeGm });
  await gmRtcP;

  const gmStartedP = waitForEvent(sOrg, 'game:state', (st) => st.id === codeGm && st.status === 'running');
  sOrg.emit('game:start', { gameId: codeGm });
  await gmStartedP;

  sOrg.emit('game:finish', { gameId: codeGm });
  const gmFinished = await waitForEvent(sP2, 'game:state', (st) => st.id === codeGm && st.status === 'finished');
  assert.equal(gmFinished.revealed, false);
  assert.equal(gmFinished.players[0].stats, undefined);

  const tracesBeforeReveal = await api(baseUrl, `/api/games/${codeGm}/traces`, { cookie: p2Cookie });
  assert.equal(tracesBeforeReveal.status, 403);

  const gmManualRevealP = waitForEvent(sP2, 'game:revealed', (d) => d.by === 'organizer');
  sOrg.emit('game:reveal', { gameId: codeGm });
  await gmManualRevealP;
  const tracesAfterReveal = await api(baseUrl, `/api/games/${codeGm}/traces`, { cookie: p2Cookie });
  assert.equal(tracesAfterReveal.status, 200);
  const histAfterGmReveal = await api(baseUrl, '/api/me/history', { cookie: p2Cookie });
  assert.equal(histAfterGmReveal.data.history.filter((h) => h.gameId === codeGm).length, 1);

  const gmRematchAck = await emitAck(sOrg, 'game:rematch', { gameId: codeGm });
  assert.equal(gmRematchAck.ok, true);
  assert.equal(gmRematchAck.name, 'Grand Event (Revanche)');

  // Le GM rejoint la revanche en mode GM (isGm: true) et reste hors de players[]
  const gmJoinRematch = await api(baseUrl, `/api/games/${gmRematchAck.code}/join`, {
    method: 'POST',
    cookie: orgCookie,
    body: {},
  });
  assert.equal(gmJoinRematch.status, 200);
  assert.equal(gmJoinRematch.data.isGm, true);

  await api(baseUrl, `/api/games/${gmRematchAck.code}/join`, { method: 'POST', cookie: p2Cookie, body: {} });
  await api(baseUrl, `/api/games/${gmRematchAck.code}/join`, { method: 'POST', cookie: guestCookie, body: {} });
  await api(baseUrl, `/api/games/${gmRematchAck.code}/join`, { method: 'POST', cookie: joinGuest2.setCookie, body: {} });

  sOrg.emit('game:join', { gameId: gmRematchAck.code });
  sP2.emit('game:join', { gameId: gmRematchAck.code });
  sGuest.emit('game:join', { gameId: gmRematchAck.code });
  sGuest2.emit('game:join', { gameId: gmRematchAck.code });

  const gmRematchLobby = await waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === gmRematchAck.code && st.players.length === 3 && st.players.every((p) => p.connected)
  );
  assert.equal(gmRematchLobby.gmUserId, regOrg.data.user.id);
  assert.equal(gmRematchLobby.settings.organizerPlays, false);
  assert.equal(gmRematchLobby.settings.enableComms, true);
  assert.equal(gmRematchLobby.settings.autoRevealStats, false);
  assert.ok(!gmRematchLobby.players.some((p) => p.userId === regOrg.data.user.id));

  const gmRematchRunP = waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === gmRematchAck.code && st.status === 'running'
  );
  sOrg.emit('game:start', { gameId: gmRematchAck.code });
  const gmRematchRunning = await gmRematchRunP;

  // Active autoRevealStats en cours de partie via gm:updateSettings puis fin via checkWinConditions
  const gmAutoRevOnP = waitForEvent(
    sOrg,
    'game:state',
    (st) => st.id === gmRematchAck.code && st.settings.autoRevealStats === true
  );
  sOrg.emit('gm:updateSettings', {
    gameId: gmRematchAck.code,
    settings: { autoRevealStats: true },
  });
  await gmAutoRevOnP;

  const huntedPlayer = gmRematchRunning.players.find((p) => p.gameRole === 'hunted');
  assert.ok(huntedPlayer);
  const autoRevealWinP = waitForEvent(sP2, 'game:revealed', (d) => d.by === 'auto');
  const autoFinStateP = waitForEvent(
    sP2,
    'game:state',
    (st) => st.id === gmRematchAck.code && st.status === 'finished' && st.revealed === true
  );
  sOrg.emit('player:setEliminated', {
    gameId: gmRematchAck.code,
    targetUserId: huntedPlayer.userId,
    eliminated: true,
  });
  await autoRevealWinP;
  await autoFinStateP;
  console.log('OK  mode GM dédié préservé (settings, WebRTC, reveal manuel/auto, revanche GM démarrable)');

  console.log('TOUS LES TESTS VAGUE 2 PASSENT');
} finally {
  for (const s of sockets) s.close();
  serverProc.kill('SIGTERM');
  await new Promise((r) => serverProc.once('exit', r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
