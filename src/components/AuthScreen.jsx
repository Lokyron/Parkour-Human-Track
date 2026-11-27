import { useState } from 'react';
import { Compass, Shield } from 'lucide-react';
import { ScanButton } from './QrScanner.jsx';

const inputClass =
  'w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500';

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
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 mb-3">
          <Compass className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Parkour Human Track</h1>
        <p className="text-sm text-slate-400 mt-1">Atelier Chasse à l’homme</p>
      </div>

      {mode === 'player' ? (
        <form
          onSubmit={handleJoin}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl"
        >
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Code de la partie *</label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ex: A7K9M2"
              maxLength={8}
              className={`${inputClass} font-mono uppercase tracking-wider`}
              required
            />
            <ScanButton
              className="w-full mt-2"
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
            <label className="block text-xs font-medium text-slate-400 mb-1">Prénom ou pseudo *</label>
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
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-3 text-sm transition cursor-pointer"
          >
            {loading ? 'Connexion...' : 'Rejoindre la partie'}
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleAdmin}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl"
        >
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Mot de passe organisateur</label>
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
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold py-3 text-sm transition cursor-pointer"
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
        className="mt-5 inline-flex items-center justify-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 cursor-pointer"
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
