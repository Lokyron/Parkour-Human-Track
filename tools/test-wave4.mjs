import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';
import { DEFAULT_SETTINGS, MIN_PLAYERS, mergeSettings } from '../server/rules.js';

// 1. Tests unitaires des nouveaux réglages dans server/rules.js
{
  assert.equal(DEFAULT_SETTINGS.expressMode, false);
  assert.equal(DEFAULT_SETTINGS.minPlayers, MIN_PLAYERS);
  assert.equal(DEFAULT_SETTINGS.minPlayers, 3);
  assert.equal(DEFAULT_SETTINGS.proximityCaptureMode, 'off');

  const valid = mergeSettings({}, {
    expressMode: true,
    minPlayers: 2,
    proximityCaptureMode: 'confirm',
  });
  assert.equal(valid.expressMode, true);
  assert.equal(valid.minPlayers, 2);
  assert.equal(valid.proximityCaptureMode, 'confirm');

  const clampedLow = mergeSettings(valid, { minPlayers: 1, proximityCaptureMode: 'instant' });
  assert.equal(clampedLow.minPlayers, 2);
  assert.equal(clampedLow.proximityCaptureMode, 'instant');

  const clampedHigh = mergeSettings(valid, { minPlayers: 42.6 });
  assert.equal(clampedHigh.minPlayers, 10);

  const ignoredInvalid = mergeSettings(valid, {
    expressMode: 'oui',
    minPlayers: null,
    proximityCaptureMode: 'bogus',
  });
  assert.equal(ignoredInvalid.expressMode, true);
  assert.equal(ignoredInvalid.minPlayers, 2);
  assert.equal(ignoredInvalid.proximityCaptureMode, 'confirm');

  const ignoredEmpty = mergeSettings({}, { minPlayers: '', expressMode: 1 });
  assert.equal(ignoredEmpty.minPlayers, 3);
  assert.equal(ignoredEmpty.expressMode, false);
  console.log('OK  server/rules.js DEFAULT_SETTINGS & mergeSettings (expressMode, minPlayers, proximityCaptureMode)');
}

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

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 5000) {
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pht-wave4-'));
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
    SESSION_SECRET: 'test-wave4-secret',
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

  let expressCreationsCount = 0;

  // 2. Préservation 100 % du mode Game Master & POST /api/games classique vs expressMode
  const regOrg = await api(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      firstName: 'Claire',
      lastName: 'Morin',
      pseudo: 'ClaireGM',
      email: 'claire-gm@example.com',
      phone: '',
      password: 'Parkour!2026',
      passwordConfirm: 'Parkour!2026',
    },
  });
  assert.equal(regOrg.status, 201);
  const orgCookie = regOrg.setCookie;

  const gmGameRes = await api(baseUrl, '/api/games', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      name: 'Classique GM',
      organizerPlays: false,
      zone: { centerLat: 48.85, centerLng: 2.35, radiusMeters: 400 },
    },
  });
  assert.equal(gmGameRes.status, 201);
  const gmGame = gmGameRes.data.game;
  assert.equal(gmGame.settings.expressMode, false);
  assert.equal(gmGame.settings.minPlayers, 3);
  assert.equal(gmGame.settings.proximityCaptureMode, 'off');
  assert.equal(gmGame.settings.enableComms, true);
  assert.equal(gmGame.settings.autoRevealStats, false);
  assert.equal(gmGame.gmUserId, regOrg.data.user.id);

  const gmP1 = await api(baseUrl, `/api/games/${gmGame.id}/join`, {
    method: 'POST',
    body: { nickname: 'GMJoueur1' },
  });
  const gmP2 = await api(baseUrl, `/api/games/${gmGame.id}/join`, {
    method: 'POST',
    body: { nickname: 'GMJoueur2' },
  });
  assert.equal(gmP1.status, 200);
  assert.equal(gmP2.status, 200);

  const sGm = track(await connectSocket(baseUrl, orgCookie));
  const sGmP1 = track(await connectSocket(baseUrl, gmP1.setCookie));
  const sGmP2 = track(await connectSocket(baseUrl, gmP2.setCookie));
  sGm.emit('game:join', { gameId: gmGame.id });
  sGmP1.emit('game:join', { gameId: gmGame.id });
  sGmP2.emit('game:join', { gameId: gmGame.id });
  await waitForEvent(sGm, 'game:state', (st) => st.id === gmGame.id && st.players.length === 2);

  const gmStartErrP = waitForEvent(sGm, 'game:error');
  sGm.emit('game:start', { gameId: gmGame.id });
  const gmStartErr = await gmStartErrP;
  assert.match(gmStartErr.message, /3 joueurs/);

  const expViaPostGames = await api(baseUrl, '/api/games', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      name: 'Express via POST /api/games',
      expressMode: true,
    },
  });
  assert.equal(expViaPostGames.status, 201);
  assert.equal(expViaPostGames.data.game.settings.expressMode, true);
  assert.equal(expViaPostGames.data.game.settings.minPlayers, 2);
  assert.equal(expViaPostGames.data.game.settings.rallySeconds, 0);
  assert.equal(expViaPostGames.data.game.settings.autoRevealStats, true);
  assert.equal(expViaPostGames.data.game.settings.enableComms, false);
  assert.equal(expViaPostGames.data.game.settings.proximityCaptureMode, 'confirm');

  const expOverride = await api(baseUrl, '/api/games', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      expressMode: true,
      proximityCaptureMode: 'instant',
      rallySeconds: 45,
    },
  });
  assert.equal(expOverride.status, 201);
  assert.equal(expOverride.data.game.settings.proximityCaptureMode, 'instant');
  assert.equal(expOverride.data.game.settings.rallySeconds, 45);
  console.log('OK  Mode GM préservé (min 3 joueurs) & POST /api/games avec expressMode=true');

  // 3. POST /api/games/express : invité sans compte + presets + zones
  const missingPseudo = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    body: { preset: 'parc', lat: 48.8566, lng: 2.3522 },
  });
  assert.equal(missingPseudo.status, 400);

  const expressParc = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    body: {
      pseudo: 'DuelHost',
      preset: 'parc',
      lat: 48.8566,
      lng: 2.3522,
      // Vérifie que les défauts Express sont forcés même si le client tente d'autres valeurs
      organizerPlays: false,
      enableComms: true,
      rallySeconds: 120,
      minPlayers: 5,
    },
  });
  expressCreationsCount += 1;
  assert.equal(expressParc.status, 201);
  assert.ok(expressParc.setCookie.startsWith('pht_session='));
  const hostCookie = expressParc.setCookie;
  const hostUser = expressParc.data.user;
  const parcGame = expressParc.data.game;
  assert.equal(hostUser.guest, true);
  assert.equal(hostUser.pseudo, 'DuelHost');
  assert.equal(parcGame.players.length, 1);
  assert.equal(parcGame.players[0].userId, hostUser.id);
  assert.deepEqual(parcGame.zone, { centerLat: 48.8566, centerLng: 2.3522, radiusMeters: 250 });
  assert.equal(parcGame.settings.durationSeconds, 15 * 60);
  assert.equal(parcGame.settings.pingIntervalSeconds, 90);
  assert.equal(parcGame.settings.gameMode, 'classic');
  assert.equal(parcGame.settings.organizerPlays, true);
  assert.equal(parcGame.settings.expressMode, true);
  assert.equal(parcGame.settings.minPlayers, 2);
  assert.equal(parcGame.settings.rallySeconds, 0);
  assert.equal(parcGame.settings.autoRevealStats, true);
  assert.equal(parcGame.settings.enableComms, false);
  assert.equal(parcGame.settings.proximityCaptureMode, 'confirm');

  const expressQuartier = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    cookie: orgCookie,
    body: {
      preset: 'quartier',
      zone: { centerLat: 45.76, centerLng: 4.83, radiusMeters: 650 },
    },
  });
  expressCreationsCount += 1;
  assert.equal(expressQuartier.status, 201);
  assert.equal(expressQuartier.data.game.settings.durationSeconds, 30 * 60);
  assert.equal(expressQuartier.data.game.settings.pingIntervalSeconds, 180);
  assert.equal(expressQuartier.data.game.settings.gameMode, 'classic');
  assert.deepEqual(expressQuartier.data.game.zone, { centerLat: 45.76, centerLng: 4.83, radiusMeters: 650 });

  const expressZombie = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    cookie: hostCookie,
    body: {
      preset: 'zombie',
      lat: 48.86,
      lng: 2.34,
    },
  });
  expressCreationsCount += 1;
  assert.equal(expressZombie.status, 201);
  assert.equal(expressZombie.data.game.settings.durationSeconds, 20 * 60);
  assert.equal(expressZombie.data.game.settings.pingIntervalSeconds, 120);
  assert.equal(expressZombie.data.game.settings.gameMode, 'zombie');
  assert.deepEqual(expressZombie.data.game.zone, { centerLat: 48.86, centerLng: 2.34, radiusMeters: 400 });

  const expressNoZone = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    cookie: hostCookie,
    body: { preset: 'parc' },
  });
  expressCreationsCount += 1;
  assert.equal(expressNoZone.status, 201);
  assert.equal(expressNoZone.data.game.zone, null);
  console.log('OK  POST /api/games/express (invité, presets parc/quartier/zombie, zones)');

  // 4. Duel à 2 joueurs & capture de proximité (confirm : refus puis acceptation)
  const duelCode = parcGame.id;
  const joinDuel = await api(baseUrl, `/api/games/${duelCode}/join`, {
    method: 'POST',
    body: { nickname: 'DuelGuest' },
  });
  assert.equal(joinDuel.status, 200);
  const p2Cookie = joinDuel.setCookie;
  const p2User = joinDuel.data.user;

  const sHost = track(await connectSocket(baseUrl, hostCookie));
  const sP2 = track(await connectSocket(baseUrl, p2Cookie));
  sHost.emit('game:join', { gameId: duelCode });
  sP2.emit('game:join', { gameId: duelCode });
  await waitForEvent(
    sHost,
    'game:state',
    (st) => st.id === duelCode && st.players.length === 2 && st.players.every((p) => p.connected)
  );

  const startedHostP = waitForEvent(sHost, 'game:state', (st) => st.id === duelCode && st.status === 'running');
  const startedP2P = waitForEvent(sP2, 'game:state', (st) => st.id === duelCode && st.status === 'running');
  sHost.emit('game:start', { gameId: duelCode });
  const [stHostStart, stP2Start] = await Promise.all([startedHostP, startedP2P]);
  assert.equal(stHostStart.phase, 'hunt');

  const hunterEntry = stHostStart.players.find((p) => p.gameRole === 'hunter');
  const huntedEntry = stHostStart.players.find((p) => p.gameRole === 'hunted');
  assert.ok(hunterEntry && huntedEntry);

  const hunterIsHost = hunterEntry.userId === hostUser.id;
  const sHunter = hunterIsHost ? sHost : sP2;
  const sHunted = hunterIsHost ? sP2 : sHost;
  const hunterId = hunterEntry.userId;
  const huntedId = huntedEntry.userId;

  // Trop loin (> 10 m) -> pas de cible de proximité et requête refusée
  sHunter.emit('player:position', { gameId: duelCode, lat: 48.8566, lng: 2.3522, accuracy: 5 });
  sHunted.emit('player:position', { gameId: duelCode, lat: 48.8569, lng: 2.3522, accuracy: 5 }); // ~33 m
  await new Promise((r) => setTimeout(r, 150));

  const tooFarAck = await emitAck(sHunter, 'capture:proximityRequest', {
    gameId: duelCode,
    targetUserId: huntedId,
  });
  assert.equal(tooFarAck.ok, false);

  // Rapprochement <= 10 m (~4.4 m) -> proximityTargets apparaît côté chasseur
  const hunterTargetsP = waitForEvent(
    sHunter,
    'game:state',
    (st) => st.id === duelCode && Array.isArray(st.proximityTargets) && st.proximityTargets.some((t) => t.userId === huntedId)
  );
  sHunted.emit('player:position', { gameId: duelCode, lat: 48.85664, lng: 2.3522, accuracy: 4 });
  const hunterTargetsState = await hunterTargetsP;
  assert.equal(hunterTargetsState.proximityTargets.length, 1);
  assert.equal(hunterTargetsState.proximityTargets[0].userId, huntedId);
  assert.equal(hunterTargetsState.proximityTargets[0].pending, false);
  assert.ok(hunterTargetsState.proximityTargets[0].distanceMeters <= 10);

  // Demande en mode confirm -> pendingCaptureRequest exposé sur me du chassé
  const huntedPendingP = waitForEvent(
    sHunted,
    'game:state',
    (st) => {
      const me = st.players?.find((p) => p.userId === huntedId);
      return st.id === duelCode && Boolean(me?.pendingCaptureRequest);
    }
  );
  const reqConfirm1 = await emitAck(sHunter, 'capture:proximityRequest', {
    gameId: duelCode,
    targetUserId: huntedId,
  });
  assert.equal(reqConfirm1.ok, true);
  assert.equal(reqConfirm1.mode, 'confirm');
  assert.equal(reqConfirm1.pending, true);
  assert.ok(reqConfirm1.requestId);

  const huntedPendingState = await huntedPendingP;
  const huntedMe = huntedPendingState.players.find((p) => p.userId === huntedId);
  assert.equal(huntedMe.pendingCaptureRequest.requestId, reqConfirm1.requestId);
  assert.equal(huntedMe.pendingCaptureRequest.hunterId, hunterId);
  assert.ok(huntedMe.pendingCaptureRequest.expiresAt > Date.now());

  // Le chasseur ne peut pas répondre à sa propre demande
  const selfRespondDenied = await emitAck(sHunter, 'capture:proximityRespond', {
    gameId: duelCode,
    requestId: reqConfirm1.requestId,
    accept: true,
  });
  assert.equal(selfRespondDenied.ok, false);

  // Refus par le chassé -> capture:proximityDeclined émis au chasseur / room, partie continue
  const declinedEvtP = waitForEvent(
    sHunter,
    'capture:proximityDeclined',
    (d) => d.requestId === reqConfirm1.requestId && d.targetUserId === huntedId
  );
  const clearedPendingP = waitForEvent(
    sHunted,
    'game:state',
    (st) => {
      const me = st.players?.find((p) => p.userId === huntedId);
      return st.id === duelCode && me?.pendingCaptureRequest === null;
    }
  );
  const declineAck = await emitAck(sHunted, 'capture:proximityRespond', {
    gameId: duelCode,
    requestId: reqConfirm1.requestId,
    accept: false,
  });
  assert.equal(declineAck.ok, true);
  assert.equal(declineAck.accepted, false);
  assert.equal(declineAck.declined, true);
  const declinedEvt = await declinedEvtP;
  assert.equal(declinedEvt.hunterId, hunterId);
  await clearedPendingP;

  // Nouvelle demande + acceptation -> executeCapture(..., 'proximity_confirm') + fin de duel
  const reqConfirm2 = await emitAck(sHunter, 'capture:proximityRequest', {
    gameId: duelCode,
    targetUserId: huntedId,
  });
  assert.equal(reqConfirm2.ok, true);

  const duelFinishedP = waitForEvent(
    sHunter,
    'game:state',
    (st) => st.id === duelCode && st.status === 'finished'
  );
  const acceptAck = await emitAck(sHunted, 'capture:proximityRespond', {
    gameId: duelCode,
    requestId: reqConfirm2.requestId,
    accept: true,
  });
  assert.equal(acceptAck.ok, true);
  assert.equal(acceptAck.accepted, true);
  assert.equal(acceptAck.source, 'proximity_confirm');

  const duelFinishedState = await duelFinishedP;
  assert.equal(duelFinishedState.winner, 'hunters');
  assert.equal(duelFinishedState.revealed, true);
  const capturedHunted = duelFinishedState.players.find((p) => p.userId === huntedId);
  assert.equal(capturedHunted.captured, true);
  assert.equal(capturedHunted.eliminated, true);
  console.log('OK  Duel 2 joueurs Express + capture de proximité confirm (refus + acceptation)');

  // 5. Capture de proximité mode 'instant' + mode zombie
  const expressInstantRes = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    cookie: hostCookie,
    body: { preset: 'zombie', lat: 48.85, lng: 2.35 },
  });
  expressCreationsCount += 1;
  assert.equal(expressInstantRes.status, 201);
  const instCode = expressInstantRes.data.game.id;

  const joinInst = await api(baseUrl, `/api/games/${instCode}/join`, {
    method: 'POST',
    cookie: p2Cookie,
    body: {},
  });
  assert.equal(joinInst.status, 200);

  sHost.emit('game:join', { gameId: instCode });
  sP2.emit('game:join', { gameId: instCode });
  await waitForEvent(
    sHost,
    'game:state',
    (st) => st.id === instCode && st.players.length === 2 && st.players.every((p) => p.connected)
  );

  const instModeSetP = waitForEvent(
    sHost,
    'game:state',
    (st) => st.id === instCode && st.settings.proximityCaptureMode === 'instant'
  );
  sHost.emit('game:updateSettings', {
    gameId: instCode,
    settings: { proximityCaptureMode: 'instant' },
  });
  await instModeSetP;

  const instStartHostP = waitForEvent(sHost, 'game:state', (st) => st.id === instCode && st.status === 'running');
  const instStartP2P = waitForEvent(sP2, 'game:state', (st) => st.id === instCode && st.status === 'running');
  sHost.emit('game:start', { gameId: instCode });
  const [stInstHost] = await Promise.all([instStartHostP, instStartP2P]);

  const instHunter = stInstHost.players.find((p) => p.gameRole === 'hunter');
  const instHunted = stInstHost.players.find((p) => p.gameRole === 'hunted');
  const sInstHunter = instHunter.userId === hostUser.id ? sHost : sP2;
  const sInstHunted = instHunter.userId === hostUser.id ? sP2 : sHost;

  const instTargetsP = waitForEvent(
    sInstHunter,
    'game:state',
    (st) => st.id === instCode && Array.isArray(st.proximityTargets) && st.proximityTargets.length === 1
  );
  sInstHunter.emit('player:position', { gameId: instCode, lat: 48.85, lng: 2.35, accuracy: 4 });
  sInstHunted.emit('player:position', { gameId: instCode, lat: 48.85003, lng: 2.35, accuracy: 4 }); // ~3.3 m
  await instTargetsP;

  const instFinishedP = waitForEvent(
    sInstHunter,
    'game:state',
    (st) => st.id === instCode && st.status === 'finished'
  );
  const instAck = await emitAck(sInstHunter, 'capture:proximityRequest', {
    gameId: instCode,
    targetUserId: instHunted.userId,
  });
  assert.equal(instAck.ok, true);
  assert.equal(instAck.mode, 'instant');
  assert.equal(instAck.infected, true);
  assert.equal(instAck.source, 'proximity');

  const instFinished = await instFinishedP;
  assert.equal(instFinished.winner, 'hunters');
  const infectedPlayer = instFinished.players.find((p) => p.userId === instHunted.userId);
  assert.equal(infectedPlayer.infected, true);
  assert.equal(infectedPlayer.gameRole, 'hunter');
  console.log('OK  Capture de proximité instant (mode zombie)');

  // 5b. Vérifie que POST /api/capture (QR factorisé via executeCapture) fonctionne toujours
  const qrCodeGameId = expressQuartier.data.game.id;
  const joinQr = await api(baseUrl, `/api/games/${qrCodeGameId}/join`, {
    method: 'POST',
    cookie: p2Cookie,
    body: {},
  });
  assert.equal(joinQr.status, 200);
  const sQrOrg = track(await connectSocket(baseUrl, orgCookie));
  sQrOrg.emit('game:join', { gameId: qrCodeGameId });
  sP2.emit('game:join', { gameId: qrCodeGameId });
  await waitForEvent(
    sQrOrg,
    'game:state',
    (st) => st.id === qrCodeGameId && st.players.length === 2 && st.players.every((p) => p.connected)
  );
  const qrStartOrgP = waitForEvent(sQrOrg, 'game:state', (st) => st.id === qrCodeGameId && st.status === 'running');
  const qrStartP2P = waitForEvent(sP2, 'game:state', (st) => st.id === qrCodeGameId && st.status === 'running');
  sQrOrg.emit('game:start', { gameId: qrCodeGameId });
  const [stQrOrg, stQrP2] = await Promise.all([qrStartOrgP, qrStartP2P]);
  const qrHunterIsOrg = stQrOrg.players.find((p) => p.gameRole === 'hunter')?.userId === regOrg.data.user.id;
  const qrHunterCookie = qrHunterIsOrg ? orgCookie : p2Cookie;
  const captureCode = qrHunterIsOrg ? stQrP2.myCaptureCode : stQrOrg.myCaptureCode;
  assert.ok(captureCode);
  const qrCapRes = await api(baseUrl, '/api/capture', {
    method: 'POST',
    cookie: qrHunterCookie,
    body: { code: captureCode, gameId: qrCodeGameId },
  });
  assert.equal(qrCapRes.status, 200);
  assert.equal(qrCapRes.data.ok, true);
  assert.equal(qrCapRes.data.gameId, qrCodeGameId);
  console.log('OK  POST /api/capture (QR factorisé via executeCapture)');

  // 6. Rate-limit sur POST /api/games/express (10 créations / 10 min)
  while (expressCreationsCount < 10) {
    const r = await api(baseUrl, '/api/games/express', {
      method: 'POST',
      cookie: hostCookie,
      body: { preset: 'parc' },
    });
    assert.equal(r.status, 201);
    expressCreationsCount += 1;
  }
  const rateLimitedRes = await api(baseUrl, '/api/games/express', {
    method: 'POST',
    cookie: hostCookie,
    body: { preset: 'parc' },
  });
  assert.equal(rateLimitedRes.status, 429);
  console.log('OK  Rate-limit POST /api/games/express (10 créations / 10 min -> 429 à la 11e)');

  // Vérifie également l'ID utilisateur utilisé
  assert.ok(p2User.id);

  console.log('TOUS LES TESTS VAGUE 4 PASSENT');
} finally {
  for (const s of sockets) {
    try { s.close(); } catch {}
  }
  serverProc.kill('SIGTERM');
  await new Promise((resolve) => serverProc.once('exit', resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
