import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { ArrowLeft, Award, Compass, Download, Flag, History, Mail, MessageSquareWarning, Monitor, Moon, Phone, Send, Sun, Trash2 } from 'lucide-react';
import { AvatarBadge, AvatarPicker } from './AvatarBadge.jsx';
import MobileBottomNav from './MobileBottomNav.jsx';
import { getThemePreference, setThemePreference } from '../theme.js';

const OUTCOME_LABEL = {
  won: { label: 'Victoire', cls: 'badge-cyan' },
  extracted: { label: 'Extrait', cls: 'badge-cyan' },
  captured: { label: 'Capturé', cls: 'badge-danger' },
  eliminated: { label: 'Éliminé', cls: 'badge-danger' },
  lost: { label: 'Défaite', cls: 'badge-muted' },
  finished: { label: 'Terminée', cls: 'badge-violet' },
};

function formatDistance(meters) {
  if (!meters) return '0 m';
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

function formatDuration(seconds) {
  const m = Math.floor((seconds || 0) / 60);
  const s = Math.floor((seconds || 0) % 60);
  return `${m} min ${String(s).padStart(2, '0')} s`;
}

export default function AccountScreen({ user, onBack, onAccountDeleted, onUserUpdated, onOpenLegal }) {
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState([]);
  const [themePref, setThemePref] = useState(() => getThemePreference());
  const [stats, setStats] = useState(null);
  const [claims, setClaims] = useState([]);
  const [claimSubject, setClaimSubject] = useState('');
  const [claimGameId, setClaimGameId] = useState('');
  const [claimMessage, setClaimMessage] = useState('');
  const [claimFeedback, setClaimFeedback] = useState(null);
  const [replyDrafts, setReplyDrafts] = useState({});
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Profil
  const [pseudo, setPseudo] = useState(user.pseudo || '');
  const [firstName, setFirstName] = useState(user.firstName || '');
  const [lastName, setLastName] = useState(user.lastName || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState(null);

  // Mot de passe
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [pwdFeedback, setPwdFeedback] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setPseudo(user.pseudo || '');
    setFirstName(user.firstName || '');
    setLastName(user.lastName || '');
    setPhone(user.phone || '');
  }, [user.pseudo, user.firstName, user.lastName, user.phone]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/me/history').then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch('/api/me/claims').then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
    ])
      .then(([histRes, claimRes]) => {
        if (cancelled) return;
        if (!histRes.ok) {
          setError(histRes.d.error || 'Impossible de charger l’historique.');
          return;
        }
        setHistory(histRes.d.history || []);
        setStats(histRes.d.stats || null);
        if (claimRes.ok) setClaims(claimRes.d.claims || []);
      })
      .catch(() => {
        if (!cancelled) setError('Réseau indisponible.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const s = io({ transports: ['websocket', 'polling'] });
    s.on('claim:update', (updated) => {
      setClaims((prev) => {
        const exists = prev.some((c) => c.id === updated.id);
        return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
      });
    });

    return () => {
      cancelled = true;
      s.disconnect();
    };
  }, [user.id]);

  async function handleAvatarChange(nextAvatarId) {
    try {
      const res = await fetch('/api/me/avatar', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarId: nextAvatarId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.user) onUserUpdated?.(data.user);
    } catch {
      // ignore
    }
  }

  async function handleUpdateProfile(e) {
    e.preventDefault();
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      const res = await fetch('/api/account/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pseudo, firstName, lastName, phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Mise à jour impossible.');
      onUserUpdated?.(data.user || { ...user, pseudo, firstName, lastName, phone });
      setProfileFeedback({ ok: true, text: 'Profil mis à jour.' });
    } catch (err) {
      setProfileFeedback({ ok: false, text: err.message });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPwdFeedback(null);
    try {
      const res = await fetch('/api/me/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, newPasswordConfirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Modification impossible.');
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      setPwdFeedback({ ok: true, text: 'Mot de passe mis à jour.' });
    } catch (err) {
      setPwdFeedback({ ok: false, text: err.message });
    }
  }

  async function handleClaimReply(claimId) {
    const body = (replyDrafts[claimId] || '').trim();
    if (!body) return;
    try {
      const res = await fetch(`/api/claims/${encodeURIComponent(claimId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.claim) {
        setClaims((prev) => prev.map((c) => (c.id === claimId ? data.claim : c)));
        setReplyDrafts((prev) => ({ ...prev, [claimId]: '' }));
      }
    } catch {
      // ignore
    }
  }

  async function handleDeleteHistoryItem(id) {
    try {
      const res = await fetch(`/api/me/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) setHistory((prev) => prev.filter((item) => item.id !== id));
    } catch {
      // ignore
    }
  }

  async function handleClearHistory() {
    try {
      const res = await fetch('/api/me/history', { method: 'DELETE' });
      if (res.ok) setHistory([]);
    } catch {
      // ignore
    }
  }

  async function handleDeleteAccount(e) {
    e.preventDefault();
    setDeleteError('');
    if (deleteConfirm.trim().toUpperCase() !== 'SUPPRIMER') {
      setDeleteError('Saisis exactement le mot SUPPRIMER pour valider.');
      return;
    }
    setDeletingAccount(true);
    try {
      const res = await fetch('/api/me', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: deleteConfirm.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Suppression impossible.');
      onAccountDeleted?.();
    } catch (err) {
      setDeleteError(err.message);
      setDeletingAccount(false);
    }
  }

  async function handleSubmitClaim(e) {
    e.preventDefault();
    setClaimFeedback(null);
    try {
      const res = await fetch('/api/claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: claimSubject,
          gameId: claimGameId,
          message: claimMessage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Envoi impossible.');
      setClaims((prev) => [data.claim, ...prev]);
      setClaimSubject('');
      setClaimGameId('');
      setClaimMessage('');
      setClaimFeedback({ ok: true, text: 'Réclamation envoyée à l’administrateur.' });
    } catch (err) {
      setClaimFeedback({ ok: false, text: err.message });
    }
  }

  return (
    <>
      <div className="min-h-screen px-4 py-6 pb-24 md:pb-8 max-w-2xl mx-auto space-y-5 animate-screen-in">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-h-10 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> Retour au tableau de bord
      </button>

      <section className="panel p-5 space-y-4 animate-panel-in stagger-1">
        <div className="flex items-center gap-3">
          <AvatarBadge avatarId={user.avatarId} size="lg" />
          <div>
            <h1 className="font-display text-lg font-bold text-ink">{user.pseudo || user.firstName}</h1>
            <p className="text-xs text-muted">
              {user.firstName} {user.lastName}
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-violet/20">
          <p className="hud-label text-violet">Apparence de l’interface</p>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Choisir le thème de l’application">
            {[
              { id: 'auto', label: 'Auto', Icon: Monitor },
              { id: 'dark', label: 'Sombre', Icon: Moon },
              { id: 'light', label: 'Clair', Icon: Sun },
            ].map((opt) => {
              const Icon = opt.Icon;
              const active = themePref === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setThemePref(opt.id);
                    setThemePreference(opt.id);
                  }}
                  className={`btn-cyber min-h-11 text-xs ${active ? 'btn-primary' : 'btn-ghost'}`}
                >
                  <Icon className="w-4 h-4" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-xs text-muted mb-2">Avatar du profil</p>
          <AvatarPicker value={user.avatarId || 'ghost'} onChange={handleAvatarChange} />
        </div>

        <form onSubmit={handleUpdateProfile} className="space-y-3 pt-3 border-t border-violet/20">
          <p className="text-xs font-semibold text-ink">Informations du profil</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="account-profile-pseudo" className="block text-[11px] text-muted mb-1">
                Pseudo *
              </label>
              <input
                id="account-profile-pseudo"
                type="text"
                value={pseudo}
                onChange={(e) => setPseudo(e.target.value)}
                autoComplete="nickname"
                maxLength={30}
                className="neon-input text-xs"
                required
              />
            </div>
            <div>
              <label htmlFor="account-profile-phone" className="block text-[11px] text-muted mb-1">
                Téléphone (SOS)
              </label>
              <input
                id="account-profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                placeholder="06 12 34 56 78"
                className="neon-input text-xs"
              />
            </div>
            <div>
              <label htmlFor="account-profile-firstname" className="block text-[11px] text-muted mb-1">
                Prénom *
              </label>
              <input
                id="account-profile-firstname"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                autoComplete="given-name"
                className="neon-input text-xs"
                required
              />
            </div>
            <div>
              <label htmlFor="account-profile-lastname" className="block text-[11px] text-muted mb-1">
                Nom *
              </label>
              <input
                id="account-profile-lastname"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoComplete="family-name"
                className="neon-input text-xs"
                required
              />
            </div>
          </div>
          {profileFeedback && (
            <p
              role={profileFeedback.ok ? 'status' : 'alert'}
              className={`text-xs ${profileFeedback.ok ? 'text-cyan' : 'text-danger'}`}
            >
              {profileFeedback.text}
            </p>
          )}
          <button type="submit" disabled={savingProfile} className="btn-cyber btn-primary px-4 min-h-9 text-xs">
            {savingProfile ? 'Enregistrement...' : 'Enregistrer le profil'}
          </button>
        </form>

        <form onSubmit={handleChangePassword} className="space-y-2.5 pt-3 border-t border-violet/20">
          <p className="text-xs font-semibold text-ink">Changer mon mot de passe</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label htmlFor="account-pwd-current" className="sr-only">Mot de passe actuel</label>
              <input
                id="account-pwd-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Actuel *"
                autoComplete="current-password"
                className="neon-input text-xs"
                required
              />
            </div>
            <div>
              <label htmlFor="account-pwd-new" className="sr-only">Nouveau mot de passe</label>
              <input
                id="account-pwd-new"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nouveau (10+ car.) *"
                autoComplete="new-password"
                className="neon-input text-xs"
                required
              />
            </div>
            <div>
              <label htmlFor="account-pwd-confirm" className="sr-only">Confirmer le nouveau mot de passe</label>
              <input
                id="account-pwd-confirm"
                type="password"
                value={newPasswordConfirm}
                onChange={(e) => setNewPasswordConfirm(e.target.value)}
                placeholder="Confirmer *"
                autoComplete="new-password"
                className="neon-input text-xs"
                required
              />
            </div>
          </div>
          {pwdFeedback && (
            <p
              role={pwdFeedback.ok ? 'status' : 'alert'}
              className={`text-xs ${pwdFeedback.ok ? 'text-cyan' : 'text-danger'}`}
            >
              {pwdFeedback.text}
            </p>
          )}
          <button type="submit" className="btn-cyber btn-ghost px-4 min-h-9 text-xs">
            Mettre à jour le mot de passe
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-muted pt-1">
          {user.email && (
            <div className="flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 text-cyan" />
              <span>{user.email}</span>
            </div>
          )}
          {user.phone && (
            <div className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-cyan" />
              <span>{user.phone}</span>
            </div>
          )}
        </div>
      </section>

      {stats && (
        <section className="space-y-3 animate-panel-in stagger-2" aria-label="Statistiques personnelles">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="hud-box">
              <div className="hud-label">Parties</div>
              <div className="hud-val">{stats.totalGames}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Victoires</div>
              <div className="hud-val text-cyan">{stats.wins}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Captures</div>
              <div className="hud-val">{stats.captures}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Distance</div>
              <div className="hud-val">{formatDistance(stats.distanceMeters)}</div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="hud-box">
              <div className="hud-label">Chasseur</div>
              <div className="hud-val">{stats.asHunter ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Chassé</div>
              <div className="hud-val text-violet">{stats.asHunted ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Extractions</div>
              <div className="hud-val text-cyan">{stats.extractions ?? 0}</div>
            </div>
          </div>
        </section>
      )}

      <section className="panel p-5 space-y-3 animate-panel-in stagger-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-cyan" />
            <h2 className="font-display text-sm font-semibold tracking-wider text-ink">
              Historique des parties
            </h2>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="text-[11px] text-danger hover:underline cursor-pointer"
            >
              Tout effacer
            </button>
          )}
        </div>
        <p className="text-[11px] text-muted">
          Les données de chaque partie sont conservées au maximum 1 an et supprimables à tout moment.
        </p>

        {loading && <p className="text-xs text-muted">Chargement...</p>}
        {error && <p className="text-xs text-danger">{error}</p>}
        {!loading && !error && history.length === 0 && (
          <p className="text-xs text-muted">Aucune partie terminée enregistrée pour le moment.</p>
        )}

        <div className="space-y-2.5">
          {history.map((item) => {
            const out = OUTCOME_LABEL[item.outcome] || OUTCOME_LABEL.finished;
            return (
              <div key={item.id} className="card-sub p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-ink">{item.name}</span>
                    <span className="font-tech text-[11px] text-muted">{item.code}</span>
                    <span className={`badge ${out.cls}`}>{out.label}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-muted flex-wrap">
                    <span className="inline-flex items-center gap-1">
                      {item.role === 'gm' ? <Flag className="w-3 h-3 text-violet" /> : <Compass className="w-3 h-3 text-cyan" />}
                      {item.role === 'gm'
                        ? 'Game Master'
                        : item.gameRole === 'hunted'
                          ? 'Chassé'
                          : 'Chasseur'}
                    </span>
                    {item.stats?.distanceMeters > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Award className="w-3 h-3" /> {formatDistance(item.stats.distanceMeters)}
                      </span>
                    )}
                    {item.stats?.movingSeconds > 0 && (
                      <span>{formatDuration(item.stats.movingSeconds)}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-muted">
                  <span>
                    {new Date(item.finishedAt).toLocaleDateString('fr-FR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteHistoryItem(item.id)}
                    aria-label={`Supprimer ${item.name} de l’historique`}
                    title="Supprimer cette partie de mon historique"
                    className="p-1.5 rounded text-muted hover:text-danger cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel p-5 space-y-4">
        <div className="flex items-center gap-2">
          <MessageSquareWarning className="w-4 h-4 text-violet" />
          <h2 className="font-display text-sm font-semibold tracking-wider text-ink">
            Mes réclamations
          </h2>
        </div>

        <form onSubmit={handleSubmitClaim} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2.5">
            <div>
              <label htmlFor="account-claim-subject" className="sr-only">Sujet de la réclamation</label>
              <input
                id="account-claim-subject"
                type="text"
                value={claimSubject}
                onChange={(e) => setClaimSubject(e.target.value)}
                placeholder="Sujet de la réclamation *"
                maxLength={120}
                className="neon-input text-xs"
                required
              />
            </div>
            <div>
              <label htmlFor="account-claim-game" className="sr-only">Code de partie (optionnel)</label>
              <input
                id="account-claim-game"
                type="text"
                value={claimGameId}
                onChange={(e) => setClaimGameId(e.target.value.toUpperCase())}
                placeholder="Code partie (opt.)"
                maxLength={12}
                className="neon-input text-xs font-tech uppercase"
              />
            </div>
          </div>
          <div>
            <label htmlFor="account-claim-message" className="sr-only">Message de la réclamation</label>
            <textarea
              id="account-claim-message"
              value={claimMessage}
              onChange={(e) => setClaimMessage(e.target.value)}
              placeholder="Décris le problème rencontré..."
              rows={3}
              maxLength={2000}
              className="neon-input w-full text-xs"
              required
            />
          </div>
          {claimFeedback && (
            <p
              role={claimFeedback.ok ? 'status' : 'alert'}
              className={`text-xs ${claimFeedback.ok ? 'text-cyan' : 'text-danger'}`}
            >
              {claimFeedback.text}
            </p>
          )}
          <button type="submit" className="btn-cyber btn-ghost px-4 min-h-10 text-xs">
            Envoyer une réclamation
          </button>
        </form>

        {claims.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-violet/20">
            {claims.map((c) => (
              <div key={c.id} className="card-sub p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">{c.subject}</span>
                  <span className="badge badge-muted">{c.status}</span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {(c.messages || [{ id: c.id, senderRole: 'user', body: c.message, createdAt: c.createdAt }]).map((m) => (
                    <div
                      key={m.id}
                      className={`p-2 rounded-lg text-xs ${
                        m.senderRole === 'admin'
                          ? 'bg-violet/15 border border-violet/35 text-ink'
                          : 'bg-deep/60 border border-cyan/20 text-muted'
                      }`}
                    >
                      <span className="text-[10px] font-medium block mb-0.5 text-cyan">
                        {m.senderRole === 'admin' ? 'Administrateur' : 'Moi'}
                      </span>
                      {m.body}
                    </div>
                  ))}
                </div>
                {c.status !== 'resolved' && (
                  <div className="flex gap-2 pt-1">
                    <label htmlFor={`claim-reply-${c.id}`} className="sr-only">Répondre à la réclamation</label>
                    <input
                      id={`claim-reply-${c.id}`}
                      type="text"
                      value={replyDrafts[c.id] || ''}
                      onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      placeholder="Répondre..."
                      className="neon-input flex-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleClaimReply(c.id)}
                      aria-label="Envoyer la réponse"
                      className="btn-cyber btn-primary px-3 min-h-9 text-xs inline-flex items-center gap-1"
                    >
                      <Send className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel p-5 space-y-4">
        <h2 className="font-display text-sm font-semibold tracking-wider text-ink">
          Mes données personnelles (RGPD)
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/api/me/export"
            download="human-track-donnees.json"
            className="btn-cyber btn-ghost px-4 min-h-10 text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-cyan" /> Exporter mes données (JSON)
          </a>
          <button
            type="button"
            onClick={() => onOpenLegal?.('privacy')}
            className="text-xs text-muted hover:text-cyan cursor-pointer"
          >
            Politique de confidentialité
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal?.('legal')}
            className="text-xs text-muted hover:text-cyan cursor-pointer"
          >
            Mentions légales
          </button>
        </div>
      </section>

      {!user.isAdmin && (
        <section className="panel border-danger/40 p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold tracking-wider text-danger">
            Supprimer mon compte
          </h2>
          <p className="text-xs text-muted leading-relaxed">
            La suppression de ton compte efface définitivement ton profil, ton historique de parties et tes réclamations. Pour confirmer, saisis le mot <strong className="text-ink">SUPPRIMER</strong> ci-dessous.
          </p>
          <form onSubmit={handleDeleteAccount} className="flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="account-delete-confirm" className="sr-only">Saisis SUPPRIMER pour confirmer</label>
            <input
              id="account-delete-confirm"
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Saisis SUPPRIMER"
              className="neon-input flex-1 text-xs font-tech uppercase"
              required
            />
            <button
              type="submit"
              disabled={deletingAccount || deleteConfirm.trim().toUpperCase() !== 'SUPPRIMER'}
              className="btn-cyber btn-danger px-4 min-h-10 text-xs disabled:opacity-40"
            >
              {deletingAccount ? 'Suppression...' : 'Supprimer définitivement'}
            </button>
          </form>
          {deleteError && <p role="alert" className="text-xs text-danger">{deleteError}</p>}
        </section>
      )}

      </div>

      <MobileBottomNav
        activeTab="account"
        isOrganizer={!user.guest && user.platformRole === 'organizer'}
        isGuest={Boolean(user.guest)}
        onSelect={(tab) => {
          if (tab !== 'account') onBack?.(tab);
        }}
      />
    </>
  );
}
