import assert from 'node:assert/strict';
import { sendMail } from '../server/mailer.js';

process.env.MAIL_DRIVER = 'off';
assert.doesNotThrow(() => {
  sendMail({ to: 'test@example.com', template: 'welcome', params: { pseudo: 'Test' } });
});

process.env.MAIL_DRIVER = 'console';
assert.doesNotThrow(() => {
  sendMail({
    to: 'test@example.com',
    template: 'password-reset',
    params: { pseudo: 'Test', resetUrl: 'http://localhost:3001/?reset=abc' },
  });
  sendMail({
    to: 'test@example.com',
    template: 'offline-notice',
    params: { message: 'Test hors ligne' },
  });
});

console.log('OK  mailer pilotes off et console');
