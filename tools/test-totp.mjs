import assert from 'node:assert/strict';
import { buildOtpAuthUri, generateTotpSecret, hotp, verifyTotp } from '../server/totp.js';

const secret = generateTotpSecret();
assert.ok(secret.length >= 16);

const now = 1_700_000_000_000;
const step = Math.floor(now / 30_000);
const code = hotp(secret, step);
assert.equal(code.length, 6);
assert.equal(verifyTotp(secret, code, { now }), true);
assert.equal(verifyTotp(secret, '000000', { now }), code === '000000');

const uri = buildOtpAuthUri({ secret, label: 'Admin' });
assert.ok(uri.startsWith('otpauth://totp/'));
assert.ok(uri.includes(secret));
console.log('OK  TOTP génération, vérification et URI otpauth');
