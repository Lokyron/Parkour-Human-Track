import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  authenticateAccount,
  changeUserPassword,
  closeAccountsDb,
  consumePasswordResetToken,
  createAccount,
  createPasswordResetToken,
  ensureGlobalAdmin,
  getUserAggregateStats,
  getUserById,
  getUserHistory,
  initAccountsDb,
  migrateFromStore,
  recordGameHistory,
  validatePasswordStrength,
} from '../server/accounts.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pht-accounts-'));
const dbPath = path.join(tmpDir, 'accounts.db');

try {
  initAccountsDb(dbPath);

  // 1. Robustesse mot de passe
  assert.ok(validatePasswordStrength('court1A!'));
  assert.ok(validatePasswordStrength('toutenminuscules12'));
  assert.ok(validatePasswordStrength('Password123'));
  assert.equal(validatePasswordStrength('Parkour!2026'), null);
  console.log('OK  robustesse mot de passe');

  // 2. Création de compte et unicité pseudo / email
  const created = await createAccount({
    firstName: 'Théo',
    lastName: 'Caffin',
    pseudo: 'Lokyron',
    email: 'theo@example.com',
    phone: '0612345678',
    password: 'Parkour!2026',
  });
  assert.ok(created.user);
  assert.equal(created.user.pseudo, 'Lokyron');

  const dupEmail = await createAccount({
    firstName: 'Autre',
    lastName: 'User',
    pseudo: 'AutrePseudo',
    email: 'THEO@example.com',
    phone: '',
    password: 'Parkour!2026',
  });
  assert.ok(dupEmail.error);

  const dupPseudo = await createAccount({
    firstName: 'Autre',
    lastName: 'User',
    pseudo: 'lokyron',
    email: 'autre@example.com',
    phone: '',
    password: 'Parkour!2026',
  });
  assert.ok(dupPseudo.error);
  console.log('OK  création et unicité pseudo/email');

  // 3. Connexion par email ou pseudo
  assert.ok((await authenticateAccount('Lokyron', 'Parkour!2026')).user);
  assert.ok((await authenticateAccount('theo@example.com', 'Parkour!2026')).user);
  assert.ok((await authenticateAccount('Lokyron', 'Mauvais!2026')).error);
  assert.ok((await authenticateAccount('Lokyron', undefined)).error);
  console.log('OK  authentification email et pseudo');

  // 4. Réinitialisation par jeton à usage unique et changement de mot de passe
  const reset = createPasswordResetToken('theo@example.com');
  assert.ok(reset?.token);
  const consumed = await consumePasswordResetToken(reset.token, 'Nouveau!2026');
  assert.ok(consumed.user);
  const reused = await consumePasswordResetToken(reset.token, 'Encore!2026');
  assert.ok(reused.error);
  assert.ok((await authenticateAccount('Lokyron', 'Nouveau!2026')).user);
  const changed = await changeUserPassword({
    userId: created.user.id,
    currentPassword: 'Nouveau!2026',
    newPassword: 'Change!2026',
  });
  assert.ok(changed.user);
  assert.ok((await authenticateAccount('Lokyron', 'Change!2026')).user);
  const admin = await ensureGlobalAdmin({
    email: 'admin@example.com',
    pseudo: 'AdminTest',
    password: 'AdminPass!2026',
  });
  assert.ok(admin?.isAdmin);
  assert.ok((await authenticateAccount('AdminTest', 'AdminPass!2026')).user?.isAdmin);
  console.log('OK  jeton de réinitialisation, changement de mot de passe et admin async');

  // 5. Migration depuis data.json
  const migratedCount = migrateFromStore({
    users: [
      { id: 'u-legacy-1', firstName: 'Ancien', lastName: 'Orga', email: 'ancien@example.com', platformRole: 'organizer', isAdmin: false, createdAt: 1000 },
      { id: 'u-guest-1', firstName: 'Invité', guest: true, platformRole: 'participant', isAdmin: false, createdAt: 1000 },
    ],
  });
  assert.equal(migratedCount, 1);
  const legacy = getUserById('u-legacy-1');
  assert.equal(legacy.mustResetPassword, true);
  assert.equal(getUserById('u-guest-1'), null);
  console.log('OK  migration comptes sans invités');

  // 6. Historique de partie et stats agrégées
  recordGameHistory(
    {
      id: 'ABC123',
      name: 'Session Parc',
      organizerId: created.user.id,
      winner: 'hunted',
      startedAt: 1000,
      finishedAt: 2000,
      players: {
        [created.user.id]: {
          userId: created.user.id,
          gameRole: 'hunted',
          extracted: true,
          stats: { capturesCount: 0, distanceMeters: 1450, movingSeconds: 320 },
        },
        'u-guest-1': {
          userId: 'u-guest-1',
          gameRole: 'hunter',
          stats: { capturesCount: 1, distanceMeters: 900, movingSeconds: 200 },
        },
      },
    },
    (id) => getUserById(id)
  );
  const history = getUserHistory(created.user.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].outcome, 'extracted');
  const stats = getUserAggregateStats(created.user.id);
  assert.equal(stats.totalGames, 1);
  assert.equal(stats.extractions, 1);
  assert.equal(stats.distanceMeters, 1450);
  console.log('OK  historique et statistiques agrégées');
  console.log('TOUS LES TESTS COMPTES PASSENT');
} finally {
  closeAccountsDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
