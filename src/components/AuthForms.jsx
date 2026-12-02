import { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Info, Shield } from 'lucide-react';
import HumanTrackLogo from './HumanTrackLogo.jsx';
import { ScanButton } from './QrScanner.jsx';

const inputClass = 'neon-input w-full';

const MODE_PATHS = {
  login: '/connexion',
  register: '/inscription',
  forgot: '/mot-de-passe-oublie',
  reset: '/reinitialisation',
  guest: '/rejoindre',
};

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

function PasswordInput({ id, value, onChange, autoComplete, visible, onToggleVisible, required = true }) {
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        className={`${inputClass} pr-10`}
        required={required}
      />
      <button
        type="button"
        onClick={onToggleVisible}
        aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        aria-pressed={visible}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted hover:text-ink cursor-pointer"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

export default function AuthForms({
  initialMode = 'login',
  initialJoinCode = '',
  initialResetToken = '',
  onAuthenticated,
  onModeChange,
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
  const [showPassword, setShowPassword] = useState(false);
  const [totpChallenge, setTotpChallenge] = useState('');
  const [totpCode, setTotpCode] = useState('');

  // Inscription
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [pseudo, setPseudo] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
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
    setPassword('');
    setPasswordConfirm('');
    setShowPassword(false);
    setShowPasswordConfirm(false);
    setMode(next);
    if (onModeChange) {
      onModeChange(next);
    } else if (MODE_PATHS[next] && window.location.pathname !== MODE_PATHS[next]) {
      window.history.replaceState(null, '', MODE_PATHS[next]);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await post('/api/auth/login', { identifier, password });
      if (data.requiresTotp && data.challengeToken) {
        setPassword('');
        setShowPassword(false);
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

  const strengthHint = mode === 'register' || mode === 'reset' ? checkPasswordClient(password) : null;

  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8 max-w-md mx-auto animate-screen-in">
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
            <label htmlFor="auth-login-identifier" className="block text-xs font-medium text-muted mb-1">
              E-mail ou pseudo *
            </label>
            <input
              id="auth-login-identifier"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username"
              className={inputClass}
              required
            />
          </div>
          <div>
            <label htmlFor="auth-login-password" className="block text-xs font-medium text-muted mb-1">
              Mot de passe *
            </label>
            <PasswordInput
              id="auth-login-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              visible={showPassword}
              onToggleVisible={() => setShowPassword((v) => !v)}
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
            <label htmlFor="auth-totp-code" className="block text-xs font-medium text-muted mb-1">
              Code à 6 chiffres *
            </label>
            <input
              id="auth-totp-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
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
              <label htmlFor="auth-register-firstname" className="block text-xs font-medium text-muted mb-1">
                Prénom *
              </label>
              <input
                id="auth-register-firstname"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                autoComplete="given-name"
                className={inputClass}
                required
              />
            </div>
            <div>
              <label htmlFor="auth-register-lastname" className="block text-xs font-medium text-muted mb-1">
                Nom *
              </label>
              <input
                id="auth-register-lastname"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoComplete="family-name"
                className={inputClass}
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="auth-register-pseudo" className="block text-xs font-medium text-muted mb-1">
              Pseudo *
            </label>
            <input
              id="auth-register-pseudo"
              type="text"
              value={pseudo}
              onChange={(e) => setPseudo(e.target.value)}
              autoComplete="nickname"
              maxLength={30}
              className={inputClass}
              required
            />
          </div>
          <div>
            <label htmlFor="auth-register-email" className="block text-xs font-medium text-muted mb-1">
              Adresse e-mail *
            </label>
            <input
              id="auth-register-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className={inputClass}
              required
            />
          </div>
          <div>
            <label htmlFor="auth-register-phone" className="block text-xs font-medium text-muted mb-1">
              Téléphone (utile en cas de SOS)
            </label>
            <input
              id="auth-register-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              placeholder="06 12 34 56 78"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="auth-register-password" className="block text-xs font-medium text-muted mb-1">
              Mot de passe *
            </label>
            <PasswordInput
              id="auth-register-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              visible={showPassword}
              onToggleVisible={() => setShowPassword((v) => !v)}
            />
            {password && strengthHint && (
              <p className="text-[11px] text-amber-300 mt-1">{strengthHint}</p>
            )}
          </div>
          <div>
            <label htmlFor="auth-register-password-confirm" className="block text-xs font-medium text-muted mb-1">
              Confirmer le mot de passe *
            </label>
            <PasswordInput
              id="auth-register-password-confirm"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              autoComplete="new-password"
              visible={showPasswordConfirm}
              onToggleVisible={() => setShowPasswordConfirm((v) => !v)}
            />
          </div>
          <label htmlFor="auth-register-rgpd" className="flex items-start gap-2.5 text-[11px] text-muted leading-relaxed cursor-pointer">
            <input
              id="auth-register-rgpd"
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
            <label htmlFor="auth-forgot-email" className="block text-xs font-medium text-muted mb-1">
              Adresse e-mail du compte *
            </label>
            <input
              id="auth-forgot-email"
              type="email"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              autoComplete="email"
              className={inputClass}
              required
            />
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
              <label htmlFor="auth-reset-token" className="block text-xs font-medium text-muted mb-1">
                Jeton de réinitialisation *
              </label>
              <input
                id="auth-reset-token"
                type="text"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                autoComplete="one-time-code"
                className={inputClass}
                required
              />
            </div>
          )}
          <div>
            <label htmlFor="auth-reset-password" className="block text-xs font-medium text-muted mb-1">
              Nouveau mot de passe *
            </label>
            <PasswordInput
              id="auth-reset-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              visible={showPassword}
              onToggleVisible={() => setShowPassword((v) => !v)}
            />
            {password && strengthHint && <p className="text-[11px] text-amber-300 mt-1">{strengthHint}</p>}
          </div>
          <div>
            <label htmlFor="auth-reset-password-confirm" className="block text-xs font-medium text-muted mb-1">
              Confirmer le mot de passe *
            </label>
            <PasswordInput
              id="auth-reset-password-confirm"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              autoComplete="new-password"
              visible={showPasswordConfirm}
              onToggleVisible={() => setShowPasswordConfirm((v) => !v)}
            />
          </div>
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
            <label htmlFor="auth-guest-code" className="block text-xs font-medium text-muted mb-1">
              Code de la partie *
            </label>
            <input
              id="auth-guest-code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ex : A7K9M2"
              autoComplete="off"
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
            <label htmlFor="auth-guest-nickname" className="block text-xs font-medium text-muted mb-1">
              Prénom ou pseudo *
            </label>
            <input
              id="auth-guest-nickname"
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Ex : Théo"
              autoComplete="nickname"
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

          <div className="flex flex-col items-center gap-1.5 text-xs pt-1">
            <button type="button" onClick={() => switchMode('login')} className="text-muted hover:text-cyan cursor-pointer">
              Déjà inscrit{'\u00a0'}? Se connecter
            </button>
            <button type="button" onClick={() => switchMode('register')} className="text-cyan hover:underline cursor-pointer">
              Créer un compte pour garder mon historique
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
