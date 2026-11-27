import { useEffect, useState } from 'react';
import { ArrowLeft, Info, Shield } from 'lucide-react';
import HumanTrackLogo from './HumanTrackLogo.jsx';
import { ScanButton } from './QrScanner.jsx';

const inputClass = 'neon-input w-full';

function checkPasswordClient(password) {
  if (password.length < 10) return '10 caractères minimum.';
  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/[0-9]/.test(password)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(password)) classes += 1;
  if (classes < 3) return 'Combine au moins 3 types : minuscules, majuscules, chiffres, spéciaux.';
  return null;
}

export default function AuthForms({
  initialMode = 'login',
  initialJoinCode = '',
  initialResetToken = '',
  onAuthenticated,
  onBack,
  onOpenLegal,
}) {
  const [mode, setMode] = useState(initialMode);
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Connexion
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [totpChallenge, setTotpChallenge] = useState('');
  const [totpCode, setTotpCode] = useState('');

  // Inscription
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [pseudo, setPseudo] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [rgpdAccepted, setRgpdAccepted] = useState(false);

  // Invité
  const [code, setCode] = useState(initialJoinCode);
  const [nickname, setNickname] = useState('');

  // Réinitialisation
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken);

  async function post(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Erreur de connexion');
    return data;
  }

  async function joinIfNeeded(user) {
    const clean = initialJoinCode.trim().toUpperCase();
    if (!clean) {
      onAuthenticated(user);
      return;
    }
    try {
      const joined = await post(`/api/games/${encodeURIComponent(clean)}/join`, {});
      onAuthenticated(joined.user || user, joined.gameId);
    } catch {
      onAuthenticated(user);
    }
  }

  function switchMode(next) {
    setError('');
    setInfo('');
    setMode(next);
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await post('/api/auth/login', { identifier, password });
      if (data.requiresTotp && data.challengeToken) {
        setTotpChallenge(data.challengeToken);
        setTotpCode('');
        setMode('totp');
        return;
      }
      await joinIfNeeded(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTotpVerify(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await post('/api/auth/totp/verify', {
        challengeToken: totpChallenge,
        code: totpCode,
      });
      await joinIfNeeded(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    const pwdErr = checkPasswordClient(password);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    if (password !== passwordConfirm) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (!rgpdAccepted) {
      setError('Merci d’accepter la politique de confidentialité pour créer un compte.');
      return;
    }
    setLoading(true);
    try {
      const data = await post('/api/auth/register', {
        firstName,
        lastName,
        pseudo,
        email,
        phone,
        password,
        passwordConfirm,
      });
      await joinIfNeeded(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleForgot(e) {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const data = await post('/api/auth/password/forgot', { email: resetEmail });
      setInfo(data.message || 'Si un compte existe, un lien de réinitialisation a été généré.');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e) {
    e.preventDefault();
    setError('');
    const pwdErr = checkPasswordClient(password);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    if (password !== passwordConfirm) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (!rgpdAccepted) {
      setError('Merci d’accepter la politique de confidentialité pour créer un compte.');
      return;
    }
    setLoading(true);
    try {
      const data = await post('/api/auth/password/reset', {
        token: resetToken,
        password,
        passwordConfirm,
      });
      await joinIfNeeded(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGuestJoin(e) {
    e.preventDefault();
    setError('');
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode || !nickname.trim()) {
      setError('Renseigne le code de la partie et ton prénom ou pseudo.');
      return;
    }
    setLoading(true);
    try {
      const data = await post(`/api/games/${encodeURIComponent(cleanCode)}/join`, { nickname });
      onAuthenticated(data.user, data.gameId);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAdmin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await post('/api/auth/admin', { password });
      onAuthenticated(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const strengthHint = mode === 'register' || mode === 'reset' ? checkPasswordClient(password) : null;

  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8 max-w-md mx-auto">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="self-start inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink mb-4 min-h-10 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Retour à l’accueil
        </button>
      )}

      <div className="text-center mb-5">
        <div className="inline-flex items-center justify-center mb-2">
          <HumanTrackLogo size={48} />
        </div>
        <h1 className="brand-title font-display text-2xl font-bold tracking-wider">
          HUMAN TRACK
        </h1>
        {initialJoinCode && (
          <p className="text-xs text-cyan mt-1">
            Partie invitée{'\u00a0'}: <span className="font-tech tracking-widest">{initialJoinCode}</span>
          </p>
        )}
      </div>

      {mode === 'login' && (
        <form onSubmit={handleLogin} className="panel animate-fade-in p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">Se connecter</h2>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">E-mail ou pseudo *</label>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username"
              className={inputClass}
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Mot de passe *</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className={inputClass}
              required
            />
          </div>
          {error && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}
          <button type="submit" disabled={loading} className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50">
            {loading ? 'Connexion...' : 'Se connecter'}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
            <button type="button" onClick={() => switchMode('forgot')} className="text-muted hover:text-cyan cursor-pointer">
              Mot de passe oublié{'\u00a0'}?
            </button>
            <button type="button" onClick={() => switchMode('register')} className="text-cyan hover:underline cursor-pointer">
              Créer un compte
            </button>
          </div>
        </form>
      )}

      {mode === 'totp' && (
        <form onSubmit={handleTotpVerify} className="panel animate-fade-in p-5 space-y-4">
          <div className="flex items-center gap-2 text-violet">
            <Shield className="w-4 h-4" />
            <h2 className="font-display text-sm font-semibold tracking-wider text-ink">
              Double authentification (TOTP)
            </h2>
          </div>
          <p className="text-xs text-muted">
            Saisis le code à 6 chiffres généré par ton application d’authentification.
          </p>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Code à 6 chiffres *</label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className={`${inputClass} font-tech text-center tracking-[0.4em] text-lg`}
              autoFocus
              required
            />
          </div>
          {error && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}
          <button type="submit" disabled={loading} className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50">
            {loading ? 'Vérification...' : 'Valider le code'}
          </button>
          <div className="text-center text-xs">
            <button type="button" onClick={() => switchMode('login')} className="text-muted hover:text-ink cursor-pointer">
              Retour à la connexion
            </button>
          </div>
        </form>
      )}

      {mode === 'register' && (
        <form onSubmit={handleRegister} className="panel animate-fade-in p-5 space-y-3.5">
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">Créer un compte</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Prénom *</label>
              <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputClass} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Nom *</label>
              <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputClass} required />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Pseudo *</label>
            <input type="text" value={pseudo} onChange={(e) => setPseudo(e.target.value)} maxLength={30} className={inputClass} required />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Adresse e-mail *</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={inputClass} required />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Téléphone (utile en cas de SOS)</label>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="06 12 34 56 78" className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Mot de passe *</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className={inputClass} required />
            {password && strengthHint && (
              <p className="text-[11px] text-amber-300 mt-1">{strengthHint}</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Confirmer le mot de passe *</label>
            <input type="password" value={passwordConfirm} onChange={(e) => setPasswordConfirm(e.target.value)} autoComplete="new-password" className={inputClass} required />
          </div>
          <label className="flex items-start gap-2.5 text-[11px] text-muted leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={rgpdAccepted}
              onChange={(e) => setRgpdAccepted(e.target.checked)}
              className="mt-0.5 accent-cyan"
              required
            />
            <span>
              J’ai au moins 15 ans (ou l’autorisation de mon représentant légal) et j’accepte la{' '}
              <button
                type="button"
                onClick={() => onOpenLegal?.('privacy')}
                className="text-cyan underline cursor-pointer"
              >
                politique de confidentialité (RGPD)
              </button>{' '}
              ainsi que le traitement de ma géolocalisation pendant les parties (conservée au maximum 1 an).
            </span>
          </label>
          {error && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}
          <button type="submit" disabled={loading} className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50">
            {loading ? 'Création...' : 'Créer mon compte'}
          </button>
          <div className="text-center text-xs pt-1">
            <button type="button" onClick={() => switchMode('login')} className="text-cyan hover:underline cursor-pointer">
              Déjà inscrit{'\u00a0'}? Se connecter
            </button>
          </div>
        </form>
      )}

      {mode === 'forgot' && (
        <form onSubmit={handleForgot} className="panel animate-fade-in p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">Mot de passe oublié</h2>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Adresse e-mail du compte *</label>
            <input type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} className={inputClass} required />
          </div>
          {error && <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">{error}</div>}
          {info && <div className="text-xs text-cyan bg-cyan/10 border border-cyan/30 rounded-xl px-3 py-2">{info}</div>}
          <button type="submit" disabled={loading} className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50">
            {loading ? 'Envoi...' : 'Recevoir le lien'}
          </button>
          <div className="text-center text-xs">
            <button type="button" onClick={() => switchMode('login')} className="text-muted hover:text-ink cursor-pointer">
              Retour à la connexion
            </button>
          </div>
        </form>
      )}

      {mode === 'reset' && (
        <form onSubmit={handleReset} className="panel animate-fade-in p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">Nouveau mot de passe</h2>
          {!initialResetToken && (
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Jeton de réinitialisation *</label>
              <input type="text" value={resetToken} onChange={(e) => setResetToken(e.target.value)} className={inputClass} required />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Nouveau mot de passe *</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className={inputClass} required />
            {password && strengthHint && <p className="text-[11px] text-amber-300 mt-1">{strengthHint}</p>}
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Confirmer le mot de passe *</label>
            <input type="password" value={passwordConfirm} onChange={(e) => setPasswordConfirm(e.target.value)} autoComplete="new-password" className={inputClass} required />
          </div>
          <label className="flex items-start gap-2.5 text-[11px] text-muted leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={rgpdAccepted}
              onChange={(e) => setRgpdAccepted(e.target.checked)}
              className="mt-0.5 accent-cyan"
              required
            />
            <span>
              J’ai au moins 15 ans (ou l’autorisation de mon représentant légal) et j’accepte la{' '}
              <button
                type="button"
                onClick={() => onOpenLegal?.('privacy')}
                className="text-cyan underline cursor-pointer"
              >
                politique de confidentialité (RGPD)
              </button>{' '}
              ainsi que le traitement de ma géolocalisation pendant les parties (conservée au maximum 1 an).
            </span>
          </label>
          {error && <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">{error}</div>}
          <button type="submit" disabled={loading} className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50">
            {loading ? 'Validation...' : 'Enregistrer le mot de passe'}
          </button>
        </form>
      )}

      {mode === 'guest' && (
        <form onSubmit={handleGuestJoin} className="panel animate-fade-in p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">Rejoindre en invité</h2>

          <div className="flex gap-2.5 text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2.5 leading-relaxed">
            <Info className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
            <span>
              Mode invité{'\u00a0'}: tu peux jouer sans compte, mais ton historique et tes statistiques ne seront pas conservés. Crée un compte pour revoir tes parties passées ou en organiser.
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">Code de la partie *</label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ex : A7K9M2"
              maxLength={8}
              className={`${inputClass} font-tech uppercase tracking-[0.3em]`}
              required
            />
            <ScanButton
              className="btn-cyber btn-ghost w-full mt-2"
              onResult={(r) => {
                if (r.type === 'capture') {
                  setError('Ce QR sert à capturer un chassé. Rejoins d’abord la partie avec le QR d’invitation.');
                } else {
                  setError('');
                  setCode(r.code);
                }
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">Prénom ou pseudo *</label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Ex : Théo"
              maxLength={30}
              className={inputClass}
              autoFocus={Boolean(initialJoinCode)}
              required
            />
          </div>

          {error && <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">{error}</div>}

          <button type="submit" disabled={loading} className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50">
            {loading ? 'Connexion...' : 'Rejoindre la partie'}
          </button>

          <div className="text-center text-xs pt-1">
            <button type="button" onClick={() => switchMode('register')} className="text-cyan hover:underline cursor-pointer">
              Créer un compte pour garder mon historique
            </button>
          </div>
        </form>
      )}

      {mode === 'admin' && (
        <form onSubmit={handleAdmin} className="panel animate-fade-in p-5 space-y-4">
          <div className="flex items-center gap-2 text-violet">
            <Shield className="w-4 h-4" />
            <h2 className="font-display text-sm font-semibold tracking-wider">Accès de secours organisateur</h2>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Mot de passe organisateur</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className={inputClass}
              required
            />
          </div>
          {error && <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">{error}</div>}
          <button type="submit" disabled={loading} className="btn-cyber btn-admin w-full min-h-11 disabled:opacity-50">
            {loading ? 'Connexion...' : 'Se connecter'}
          </button>
        </form>
      )}
    </div>
  );
}
