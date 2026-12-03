const RETRY_DELAYS_MS = [2000, 10000, 30000];
const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

function resolveDriver() {
  const explicit = (process.env.MAIL_DRIVER || '').trim().toLowerCase();
  if (explicit === 'off' || explicit === 'console' || explicit === 'brevo') return explicit;
  if (process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.trim()) return 'brevo';
  return 'console';
}

function renderTemplate(template, params = {}) {
  if (template === 'welcome') {
    const name = params.pseudo || params.firstName || 'Joueur';
    return {
      subject: 'Bienvenue sur Parkour Human Track',
      textContent: `Bonjour ${name},\n\nTon compte Parkour Human Track est actif. Tu peux désormais rejoindre des parties, consulter ton historique et organiser des sessions.\n`,
    };
  }
  if (template === 'password-reset') {
    const name = params.pseudo || params.firstName || 'Joueur';
    return {
      subject: 'Réinitialisation de ton mot de passe',
      textContent: `Bonjour ${name},\n\nUtilise ce lien valable 60 minutes pour choisir un nouveau mot de passe :\n${params.resetUrl || ''}\n\nSi tu n'es pas à l'origine de cette demande, ignore cet e-mail.\n`,
    };
  }
  if (template === 'offline-notice') {
    return {
      subject: 'Notification hors ligne — Parkour Human Track',
      textContent: params.message || 'Un événement important nécessite ton attention sur Parkour Human Track.',
    };
  }
  return {
    subject: 'Parkour Human Track',
    textContent: String(params.message || ''),
  };
}

async function deliverBrevo({ to, subject, textContent }) {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (process.env.MAIL_FROM || 'noreply@chase.lokyron.fr').trim();
  const res = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { name: 'Parkour Human Track', email: senderEmail },
      to: [{ email: to }],
      subject,
      textContent,
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Brevo HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
}

function enqueueWithRetry(task, attempt = 0) {
  Promise.resolve()
    .then(task)
    .catch((err) => {
      if (attempt < RETRY_DELAYS_MS.length) {
        const delay = RETRY_DELAYS_MS[attempt];
        setTimeout(() => enqueueWithRetry(task, attempt + 1), delay).unref?.();
      } else {
        console.error('[mailer] Échec définitif après 3 tentatives:', err.message);
      }
    });
}

export function sendMail({ to, template, params = {} }) {
  const driver = resolveDriver();
  if (driver === 'off' || !to) return;

  const { subject, textContent } = renderTemplate(template, params);
  if (driver === 'console') {
    console.log(`[mailer:console] -> ${to} | ${subject}\n${textContent}`);
    return;
  }

  enqueueWithRetry(() => deliverBrevo({ to, subject, textContent }));
}
