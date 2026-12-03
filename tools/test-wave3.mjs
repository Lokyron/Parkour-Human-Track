import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pht-wave3-'));
process.env.DATA_DIR = path.join(tmpRoot, 'default-data');
process.env.SESSION_SECRET = 'wave3-test-session-secret';
process.env.ADMIN_PASSWORD = 'Wave3AdminPassword!2026';

const { BOOST_CATALOG: SHARED_BOOSTS } = await import('../shared/boosts.js');
const { BOOST_CATALOG: RULES_BOOSTS } = await import('../server/rules.js');
const {
  closeStoreDb,
  getStoreDb,
  loadStore,
  purgeInactiveGuests,
  saveStore,
} = await import('../server/store.js');
const {
  changeUserPassword,
  closeAccountsDb,
  consumePasswordResetToken,
  consumeTotpStep,
  createAccount,
  createPasswordResetToken,
  ensureGlobalAdmin,
  getRawUserById,
  initAccountsDb,
  setPendingTotpSecret,
} = await import('../server/accounts.js');
const {
  clearFailures,
  createToken,
  isRateLimited,
  purgeExpiredFailures,
  recordFailure,
  verifyTokenPayload,
} = await import('../server/auth.js');
const { hotp, verifyTotp, verifyTotpStep } = await import('../server/totp.js');
const {
  closePushDb,
  createVapidJwt,
  deletePushSubscription,
  encryptWebPushPayload,
  generateVapidKeys,
  getVapidKeys,
  getVapidPublicKey,
  initPush,
  listPushSubscriptionsForUsers,
  savePushSubscription,
  sendPushToUsers,
  validatePushSubscription,
} = await import('../server/push.js');
const { sendMail } = await import('../server/mailer.js');

try {
  // 1. shared/boosts.js consommé par server/rules.js
  assert.strictEqual(RULES_BOOSTS, SHARED_BOOSTS);
  for (const kind of ['ghost', 'decoy', 'radar_reverse', 'zone_shield', 'quick_scan', 'compass', 'spotlight', 'blackout', 'siren']) {
    assert.ok(RULES_BOOSTS[kind]?.label);
    assert.ok(RULES_BOOSTS[kind]?.emoji);
  }
  console.log('OK  shared/boosts.js consommé par server/rules.js');

  // 2. store.js SQLite (WAL, migration auto depuis data.json, normalize, exclusion _*, purge invités)
  {
    const storeDir = path.join(tmpRoot, 'store-migration');
    fs.mkdirSync(storeDir, { recursive: true });
    const now = Date.now();
    const hourMs = 3600 * 1000;

    const legacyData = {
      users: [
        { id: 'g-orphan-old', firstName: 'Ancien', guest: true, createdAt: now - 26 * hourMs },
        { id: 'g-finished-old', firstName: 'Fini', guest: true, createdAt: now - 25 * hourMs },
        { id: 'g-active-old', firstName: 'EnCours', guest: true, createdAt: now - 30 * hourMs },
        { id: 'g-recent', firstName: 'Recent', guest: true, createdAt: now - 2 * hourMs },
        { id: 'u-registered', firstName: 'Compte', guest: false, createdAt: now - 72 * hourMs },
      ],
      games: {
        MIG001: {
          id: 'MIG001',
          status: 'running',
          createdAt: now - 30 * hourMs,
          _beacons: [{ id: 'b1' }],
          players: {
            'g-active-old': {
              userId: 'g-active-old',
              zoneTier: 2,
              zoneDeadlineAt: now + 10_000,
              zoneFrozen: true,
              _trace: [{ t: 1, lat: 48.85, lng: 2.35 }],
              _nearState: { other: true },
            },
          },
        },
        FIN001: {
          id: 'FIN001',
          status: 'finished',
          createdAt: now - 48 * hourMs,
          players: {
            'g-finished-old': {
              userId: 'g-finished-old',
              lastSeenAt: now - 25 * hourMs,
            },
          },
        },
      },
    };
    fs.writeFileSync(path.join(storeDir, 'data.json'), JSON.stringify(legacyData));

    const loaded = loadStore(storeDir);
    assert.ok(fs.existsSync(path.join(storeDir, 'games.db')));

    const gdb = getStoreDb(storeDir);
    assert.equal(gdb.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    assert.equal(gdb.prepare('PRAGMA synchronous').get().synchronous, 1);

    // normalize() appliqué
    assert.equal(loaded.games.MIG001.players['g-active-old'].zoneDeadlineAt, null);
    assert.equal(loaded.games.MIG001.players['g-active-old'].zoneFrozen, false);

    // Exclusion des champs préfixés "_" dans games.db
    const rowGame = gdb.prepare('SELECT dataJson FROM games WHERE id = ?').get('MIG001');
    const parsedGameRow = JSON.parse(rowGame.dataJson);
    assert.equal(parsedGameRow._beacons, undefined);
    assert.equal(parsedGameRow.players['g-active-old']._trace, undefined);
    assert.equal(parsedGameRow.players['g-active-old']._nearState, undefined);

    // Purge au démarrage : orphelins > 24h et invités en partie terminée > 24h supprimés ; actif & récent & compte conservés
    const ids = new Set(loaded.users.map((u) => u.id));
    assert.equal(ids.has('g-orphan-old'), false);
    assert.equal(ids.has('g-finished-old'), false);
    assert.equal(ids.has('g-active-old'), true);
    assert.equal(ids.has('g-recent'), true);
    assert.equal(ids.has('u-registered'), true);

    // Persistance incrémentale saveStore + relecture
    loaded.games.NEW001 = { id: 'NEW001', status: 'lobby', createdAt: now, players: {} };
    loaded.users.push({ id: 'g-expired-later', firstName: 'Exp', guest: true, createdAt: now - 26 * hourMs });
    saveStore(loaded, storeDir);
    assert.equal(purgeInactiveGuests(loaded, { now }), 1);

    closeStoreDb();
    const reopened = loadStore(storeDir);
    assert.ok(reopened.games.NEW001);
    assert.equal(reopened.users.some((u) => u.id === 'g-expired-later'), false);
    closeStoreDb();

    // data.json corrompu doit lever une erreur
    const corruptDir = path.join(tmpRoot, 'store-corrupt');
    fs.mkdirSync(corruptDir, { recursive: true });
    fs.writeFileSync(path.join(corruptDir, 'data.json'), '{invalid-json');
    assert.throws(() => loadStore(corruptDir));
    closeStoreDb();
  }
  console.log('OK  store.js SQLite WAL, migration data.json, exclusion _, et purge invités');

  // 3. Migration douce accounts.db + révocation tokenVersion + rate-limit purge
  {
    const legacyAccDbPath = path.join(tmpRoot, 'legacy-accounts.db');
    const rawLegacy = new DatabaseSync(legacyAccDbPath);
    rawLegacy.exec(`
      CREATE TABLE users (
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
        createdAt INTEGER NOT NULL
      );
    `);
    rawLegacy.close();

    const migratedDb = initAccountsDb(legacyAccDbPath);
    const cols = migratedDb.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    assert.ok(cols.includes('tokenVersion'));
    assert.ok(cols.includes('lastTotpStep'));
    closeAccountsDb();

    const accDbPath = path.join(tmpRoot, 'accounts.db');
    initAccountsDb(accDbPath);
    const created = await createAccount({
      firstName: 'Camille',
      lastName: 'Durand',
      pseudo: 'CamilleW3',
      email: 'camille@example.com',
      phone: '',
      password: 'Parkour!Wave3_2026',
    });
    assert.ok(created.user);
    assert.equal(created.user.tokenVersion, 0);

    const tok0 = createToken(created.user.id, 60_000, created.user.tokenVersion);
    const p0 = verifyTokenPayload(tok0);
    assert.equal(p0.uid, created.user.id);
    assert.equal(p0.tv, 0);

    const changed = await changeUserPassword({
      userId: created.user.id,
      currentPassword: 'Parkour!Wave3_2026',
      newPassword: 'Parkour!Wave3_New1',
    });
    assert.equal(changed.user.tokenVersion, 1);
    assert.notEqual(p0.tv, changed.user.tokenVersion);

    const tok1 = createToken(created.user.id, 60_000, changed.user.tokenVersion);
    assert.equal(verifyTokenPayload(tok1).tv, 1);

    const reset = createPasswordResetToken('camille@example.com');
    const resetDone = await consumePasswordResetToken(reset.token, 'Parkour!Wave3_New2');
    assert.equal(resetDone.user.tokenVersion, 2);
    assert.notEqual(verifyTokenPayload(tok1).tv, resetDone.user.tokenVersion);

    // 4. Anti-rejeu TOTP
    const admin = await ensureGlobalAdmin({
      email: 'admin-w3@example.com',
      pseudo: 'AdminW3',
      password: 'AdminWave3Password!2026',
    });
    const secret = 'JBSWY3DPEHPK3PXP';
    setPendingTotpSecret(admin.id, secret);

    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    const code = hotp(secret, step);
    assert.equal(verifyTotp(secret, code, { now }), true);

    const rawBefore = getRawUserById(admin.id);
    const matchedStep = verifyTotpStep(secret, code, { now, lastStep: rawBefore.lastTotpStep ?? null });
    assert.equal(matchedStep, step);
    assert.equal(consumeTotpStep(admin.id, matchedStep), true);

    const rawAfter = getRawUserById(admin.id);
    assert.equal(rawAfter.lastTotpStep, step);
    // Rejeu au même step ou dans la fenêtre glissante suivantes -> rejeté
    assert.equal(verifyTotpStep(secret, code, { now, lastStep: rawAfter.lastTotpStep }), null);
    assert.equal(verifyTotpStep(secret, code, { now: now + 30_000, lastStep: rawAfter.lastTotpStep }), null);
    assert.equal(consumeTotpStep(admin.id, step), false);
    // Step précédent rejeté
    const prevCode = hotp(secret, step - 1);
    assert.equal(verifyTotpStep(secret, prevCode, { now, lastStep: rawAfter.lastTotpStep }), null);
    // Step suivant accepté
    const nextCode = hotp(secret, step + 1);
    const nextMatched = verifyTotpStep(secret, nextCode, { now: now + 30_000, lastStep: rawAfter.lastTotpStep });
    assert.equal(nextMatched, step + 1);
    assert.equal(consumeTotpStep(admin.id, nextMatched), true);

    closeAccountsDb();
  }
  console.log('OK  tokenVersion révocation & TOTP anti-rejeu');

  // 5. Rate-limit par IP+identifiant et purge Map failures
  {
    for (let i = 0; i < 5; i++) recordFailure('login:10.0.0.1:alice');
    assert.equal(isRateLimited('login:10.0.0.1:alice'), true);
    assert.equal(isRateLimited('login:10.0.0.1:bob'), false);
    clearFailures('login:10.0.0.1:alice');
    assert.equal(isRateLimited('login:10.0.0.1:alice'), false);

    recordFailure('expired:test', -1000);
    const purged = purgeExpiredFailures(Date.now());
    assert.ok(purged >= 1);
    assert.equal(isRateLimited('expired:test', 1), false);
  }
  console.log('OK  rate-limit cloisonné et purge des entrées expirées');

  // 6. server/push.js (VAPID keys, signature JWT ES256, chiffrement RFC 8291 aes128gcm, 404/410 cleanup)
  {
    const pushDir = path.join(tmpRoot, 'push-data');
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    initPush({ dataDir: pushDir });
    const vapidFile = path.join(pushDir, 'vapid.json');
    assert.ok(fs.existsSync(vapidFile));
    const keys1 = getVapidKeys(pushDir);
    assert.equal(Buffer.from(keys1.publicKey, 'base64url').length, 65);
    assert.equal(Buffer.from(keys1.publicKey, 'base64url')[0], 0x04);
    assert.equal(Buffer.from(keys1.privateKey, 'base64url').length, 32);

    // Rechargement persistant
    closePushDb();
    initPush({ dataDir: pushDir });
    assert.equal(getVapidPublicKey(pushDir), keys1.publicKey);

    // Override par env
    const override = generateVapidKeys();
    process.env.VAPID_PUBLIC_KEY = override.publicKey;
    process.env.VAPID_PRIVATE_KEY = override.privateKey;
    assert.equal(getVapidPublicKey(pushDir), override.publicKey);
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    // JWT ES256 vérifiable par crypto.verify
    const jwt = createVapidJwt({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      publicKey: keys1.publicKey,
      privateKey: keys1.privateKey,
    });
    const [hdrB64, payB64, sigB64] = jwt.split('.');
    const header = JSON.parse(Buffer.from(hdrB64, 'base64url').toString('utf-8'));
    const claims = JSON.parse(Buffer.from(payB64, 'base64url').toString('utf-8'));
    assert.equal(header.alg, 'ES256');
    assert.equal(claims.aud, 'https://fcm.googleapis.com');

    const pubBuf = Buffer.from(keys1.publicKey, 'base64url');
    const pubKeyObj = crypto.createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: pubBuf.subarray(1, 33).toString('base64url'),
        y: pubBuf.subarray(33, 65).toString('base64url'),
      },
      format: 'jwk',
    });
    assert.equal(
      crypto.verify(
        'sha256',
        Buffer.from(`${hdrB64}.${payB64}`),
        { key: pubKeyObj, dsaEncoding: 'ieee-p1363' },
        Buffer.from(sigB64, 'base64url')
      ),
      true
    );

    // Chiffrement RFC 8291 aes128gcm + déchiffrement complet côté abonné
    const uaEcdh = crypto.createECDH('prime256v1');
    uaEcdh.generateKeys();
    const uaPub = uaEcdh.getPublicKey(null, 'uncompressed');
    const authSecret = crypto.randomBytes(16);
    const p256dh = uaPub.toString('base64url');
    const auth = authSecret.toString('base64url');

    const invalidSub = validatePushSubscription({ endpoint: 'http://insecure.local/push', keys: { p256dh, auth } });
    assert.ok(invalidSub.error);
    const validSub = validatePushSubscription({
      endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/test-sub-1',
      keys: { p256dh, auth },
    });
    assert.equal(validSub.error, undefined);

    savePushSubscription({ userId: 'u-push-1', ...validSub });
    assert.equal(listPushSubscriptionsForUsers(['u-push-1']).length, 1);

    const payloadObj = { type: 'captured', title: 'Capturé !', body: 'Par Alex' };
    const { body: encryptedBody } = encryptWebPushPayload(payloadObj, p256dh, auth);

    // Déchiffrement RFC 8291/8188
    const salt = encryptedBody.subarray(0, 16);
    const rs = encryptedBody.readUInt32BE(16);
    const idlen = encryptedBody.readUInt8(20);
    assert.equal(rs, 4096);
    assert.equal(idlen, 65);
    const asPub = encryptedBody.subarray(21, 21 + idlen);
    const cipherAndTag = encryptedBody.subarray(21 + idlen);
    const ciphertext = cipherAndTag.subarray(0, cipherAndTag.length - 16);
    const tag = cipherAndTag.subarray(cipherAndTag.length - 16);

    const shared = uaEcdh.computeSecret(asPub);
    const ikm = Buffer.from(
      crypto.hkdfSync(
        'sha256',
        shared,
        authSecret,
        Buffer.concat([Buffer.from('WebPush: info\x00', 'utf8'), uaPub, asPub]),
        32
      )
    );
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\x00', 'utf8'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\x00', 'utf8'), 12));
    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(tag);
    const plainPadded = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    assert.equal(plainPadded[plainPadded.length - 1], 0x02);
    const plainJson = JSON.parse(plainPadded.subarray(0, plainPadded.length - 1).toString('utf-8'));
    assert.deepEqual(plainJson, payloadObj);

    // Envoi + auto-suppression sur 410
    const origFetch = globalThis.fetch;
    try {
      let seenHeaders = null;
      globalThis.fetch = async (_url, opts) => {
        seenHeaders = opts.headers;
        assert.ok(opts.signal instanceof AbortSignal);
        return new Response('', { status: 410 });
      };
      const res410 = await sendPushToUsers(['u-push-1'], payloadObj, { dataDir: pushDir });
      assert.equal(seenHeaders['Content-Encoding'], 'aes128gcm');
      assert.ok(seenHeaders.Authorization.startsWith('vapid t='));
      assert.equal(res410.removed, 1);
      assert.equal(listPushSubscriptionsForUsers(['u-push-1']).length, 0);

      // Mailer utilise AbortSignal
      process.env.MAIL_DRIVER = 'brevo';
      process.env.BREVO_API_KEY = 'dummy-key';
      let mailerSignal = null;
      globalThis.fetch = async (_url, opts) => {
        mailerSignal = opts.signal;
        return new Response('{}', { status: 201 });
      };
      sendMail({ to: 'test@example.com', template: 'welcome', params: { pseudo: 'Test' } });
      await new Promise((r) => setTimeout(r, 30));
      assert.ok(mailerSignal instanceof AbortSignal);
    } finally {
      globalThis.fetch = origFetch;
      delete process.env.MAIL_DRIVER;
      delete process.env.BREVO_API_KEY;
    }

    assert.equal(deletePushSubscription('https://missing.example/push'), false);
    closePushDb();
  }
  console.log('OK  server/push.js (VAPID, JWT ES256, aes128gcm RFC 8291, purge 410) & mailer AbortSignal');

  console.log('TOUS LES TESTS VAGUE 3 PASSENT');
} finally {
  closePushDb();
  closeStoreDb();
  closeAccountsDb();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
