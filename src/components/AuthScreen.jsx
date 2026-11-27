import { useState } from 'react';
import { Compass, Shield } from 'lucide-react';
import { ScanButton } from './QrScanner.jsx';

const inputClass = 'neon-input w-full';

export default function AuthScreen({ onAuthenticated, initialJoinCode = '' }) {
  const [mode, setMode] = useState('player');
  const [code, setCode] = useState(initialJoinCode);
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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

  async function handleJoin(e) {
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

  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8 max-w-md mx-auto">
      <div className="text-center mb-6">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-cyan/10 border border-cyan/30 text-cyan mb-3">
          <Compass className="w-7 h-7" />
        </div>
        <h1 className="brand-title font-display text-2xl font-bold tracking-tight">Parkour Human Track</h1>
        <p className="text-sm text-muted mt-1">Atelier Chasse à l’homme</p>
      </div>

      {mode === 'player' ? (
        <form
          onSubmit={handleJoin}
          className="panel animate-fade-in p-5 space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Code de la partie *</label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ex: A7K9M2"
              maxLength={8}
              className={`${inputClass} font-tech uppercase tracking-[0.3em]`}
              required
            />
            <ScanButton
              className="btn-cyber btn-ghost w-full mt-2"
              onResult={(r) => {
                if (r.type === 'capture') setError('Ce QR sert à capturer un chassé. Rejoins d’abord la partie avec le QR d’invitation de l’organisateur.');
                else {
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
              placeholder="Ex: Théo"
              maxLength={30}
              className={inputClass}
              autoFocus={Boolean(initialJoinCode)}
              required
            />
          </div>

          {error && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-cyber btn-primary w-full min-h-11 disabled:opacity-50"
          >
            {loading ? 'Connexion...' : 'Rejoindre la partie'}
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleAdmin}
          className="panel animate-fade-in p-5 space-y-4"
        >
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

          {error && (
            <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-cyber btn-admin w-full min-h-11 disabled:opacity-50"
          >
            {loading ? 'Connexion...' : 'Se connecter'}
          </button>
        </form>
      )}

      <button
        type="button"
        onClick={() => {
          setError('');
          setMode(mode === 'player' ? 'admin' : 'player');
        }}
        className="mt-5 inline-flex items-center justify-center gap-1.5 text-xs text-violet hover:text-magenta min-h-11 px-3 cursor-pointer"
      >
        {mode === 'player' ? (
          <>
            <Shield className="w-3.5 h-3.5" /> Accès organisateur
          </>
        ) : (
          'Je suis un joueur'
        )}
      </button>
    </div>
  );
}
