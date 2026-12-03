import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { io } from 'socket.io-client';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  Gamepad2,
  KeyRound,
  LogOut,
  MessageSquareWarning,
  Search,
  Send,
  Shield,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { AvatarBadge, AvatarPicker } from './AvatarBadge.jsx';

const STATUS_BADGE = {
  open: { label: 'Ouverte', cls: 'badge-danger' },
  in_review: { label: 'En cours', cls: 'badge-violet' },
  resolved: { label: 'Résolue', cls: 'badge-cyan' },
};

const GAME_STATUS = {
  lobby: { label: 'Salon', cls: 'badge-muted' },
  running: { label: 'En cours', cls: 'badge-cyan' },
  finished: { label: 'Terminée', cls: 'badge-violet' },
};

const TAB_ORDER = ['live', 'claims', 'users', 'security'];

export default function AdminClaimsScreen({ user, onUserUpdated, onBack, onLogout }) {
  const [tab, setTab] = useState('live'); // 'live' | 'claims' | 'users' | 'security'
  const prevTabIndexRef = useRef(0);
  const currentTabIndex = TAB_ORDER.indexOf(tab);
  const tabSlideClass =
    currentTabIndex >= prevTabIndexRef.current ? 'animate-tab-slide-right' : 'animate-tab-slide-left';

  useEffect(() => {
    prevTabIndexRef.current = currentTabIndex;
  }, [currentTabIndex]);
  const [stats, setStats] = useState(null);
  const [claims, setClaims] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [totpSetup, setTotpSetup] = useState(null); // { secret, otpauthUri }
  const [totpCode, setTotpCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      fetch('/api/admin/claims').then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch('/api/admin/users').then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
    ])
      .then(([claimsRes, usersRes]) => {
        if (!claimsRes.ok) {
          setError(claimsRes.d.error || 'Chargement impossible.');
          return;
        }
        setClaims(claimsRes.d.claims || []);
        if (claimsRes.d.stats) setStats(claimsRes.d.stats);
        if (claimsRes.d.claims?.[0]) setSelectedId(claimsRes.d.claims[0].id);
        if (usersRes.ok) setUsersList(usersRes.d.users || []);
      })
      .catch(() => setError('Réseau indisponible.'))
      .finally(() => setLoading(false));

    const s = io({ transports: ['websocket', 'polling'] });
    s.on('connect', () => s.emit('admin:join'));
    s.on('admin:stats', (nextStats) => setStats(nextStats));
    s.on('admin:claim', (updated) => {
      setClaims((prev) => {
        const exists = prev.some((c) => c.id === updated.id);
        return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
      });
    });

    return () => s.disconnect();
  }, []);

  async function sendReply(e) {
    e.preventDefault();
    const targetId = selectedClaim?.id;
    if (!targetId || !replyText.trim()) return;
    try {
      const res = await fetch(`/api/claims/${encodeURIComponent(targetId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Envoi impossible.');
      setClaims((prev) => prev.map((c) => (c.id === targetId ? data.claim : c)));
      setReplyText('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function setStatus(id, status) {
    try {
      const res = await fetch(`/api/admin/claims/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Mise à jour impossible.');
      setClaims((prev) => prev.map((c) => (c.id === id ? data.claim : c)));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleResetUserPassword(u) {
    setError('');
    setAdminNotice('');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/reset-password`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Réinitialisation impossible.');
      setAdminNotice(`Lien de réinitialisation généré pour ${u.pseudo} (${u.email}) : ${data.resetUrl}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteUser(u) {
    setError('');
    setAdminNotice('');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Suppression impossible.');
      setUsersList((prev) => prev.filter((item) => item.id !== u.id));
      setDeleteTarget(null);
      setAdminNotice(`Compte ${u.pseudo} supprimé définitivement.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleStartTotp() {
    setError('');
    setAdminNotice('');
    const password = window.prompt('Mot de passe administrateur actuel requis pour configurer la 2FA :');
    if (!password) return;
    try {
      const res = await fetch('/api/admin/totp/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Configuration impossible.');
      setTotpSetup(data);
      setTotpCode('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmTotp(e) {
    e.preventDefault();
    setError('');
    try {
      const res = await fetch('/api/admin/totp/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Code invalide.');
      setTotpSetup(null);
      setTotpCode('');
      if (data.user) onUserUpdated?.(data.user);
      setAdminNotice('Double authentification (TOTP) activée sur le compte administrateur.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDisableTotp(e) {
    e.preventDefault();
    setError('');
    try {
      const res = await fetch('/api/admin/totp/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Code invalide.');
      setTotpCode('');
      if (data.user) onUserUpdated?.(data.user);
      setAdminNotice('Double authentification (TOTP) désactivée.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleChangeAdminPassword(e) {
    e.preventDefault();
    setError('');
    setAdminNotice('');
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
      setAdminNotice('Mot de passe administrateur mis à jour.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAdminAvatarChange(nextAvatarId) {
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

  const selectedClaim = claims.find((c) => c.id === selectedId) || claims[0] || null;
  const openCount = claims.filter((c) => c.status !== 'resolved').length;
  const filteredUsers = usersList.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return `${u.pseudo} ${u.firstName} ${u.lastName} ${u.email}`.toLowerCase().includes(q);
  });

  return (
    <div className="min-h-screen px-4 py-6 max-w-5xl mx-auto space-y-5 animate-screen-in">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-h-10 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Retour
        </button>
      )}

      <header className="panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-violet/15 border border-violet/40 text-violet flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-ink">
              Dashboard Administrateur
            </h1>
            <p className="text-xs text-muted">
              Supervision temps réel de la plateforme Human Track
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('live')}
            className={`btn-cyber px-3.5 min-h-10 text-xs inline-flex items-center gap-1.5 ${tab === 'live' ? 'btn-primary' : 'btn-ghost'}`}
          >
            <Activity className="w-4 h-4" /> Temps réel
          </button>
          <button
            type="button"
            onClick={() => setTab('claims')}
            className={`btn-cyber px-3.5 min-h-10 text-xs inline-flex items-center gap-1.5 ${tab === 'claims' ? 'btn-primary' : 'btn-ghost'}`}
          >
            <MessageSquareWarning className="w-4 h-4" /> Réclamations ({openCount})
          </button>
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`btn-cyber px-3.5 min-h-10 text-xs inline-flex items-center gap-1.5 ${tab === 'users' ? 'btn-primary' : 'btn-ghost'}`}
          >
            <Users className="w-4 h-4" /> Utilisateurs ({usersList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('security')}
            className={`btn-cyber px-3.5 min-h-10 text-xs inline-flex items-center gap-1.5 ${tab === 'security' ? 'btn-primary' : 'btn-ghost'}`}
          >
            <User className="w-4 h-4" /> Mon compte
          </button>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="btn-cyber btn-ghost px-3 min-h-10 text-xs inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" /> Déconnexion
            </button>
          )}
        </div>
      </header>

      {adminNotice && (
        <div className="text-xs text-cyan bg-cyan/10 border border-cyan/30 rounded-xl px-4 py-2.5 break-all">
          {adminNotice}
        </div>
      )}

      {error && (
        <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {tab === 'live' && (
        <div key="live" className={`space-y-5 ${tabSlideClass}`}>
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="hud-box">
              <div className="hud-label">Parties en cours</div>
              <div className="hud-val text-cyan">{stats?.runningGames ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Salons en attente</div>
              <div className="hud-val">{stats?.lobbyGames ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Joueurs connectés</div>
              <div className="hud-val text-violet">{stats?.connectedPlayers ?? 0}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">Comptes inscrits</div>
              <div className="hud-val">{stats?.registeredUsers ?? 0}</div>
            </div>
          </section>

          <section className="panel p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold tracking-wider text-ink flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-cyan" /> Parties sur la plateforme ({stats?.totalGames ?? 0})
              </h2>
              <span className="font-tech text-[11px] text-cyan">EN DIRECT</span>
            </div>

            {!stats?.games?.length ? (
              <p className="text-xs text-muted">Aucune partie active ou récente en mémoire.</p>
            ) : (
              <div className="space-y-2">
                {stats.games.map((g) => {
                  const st = GAME_STATUS[g.status] || GAME_STATUS.lobby;
                  return (
                    <div key={g.id} className="card-sub p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="font-tech text-xs text-cyan">{g.id}</span>
                        <span className="text-sm font-medium text-ink">{g.name}</span>
                        <span className={`badge ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-cyan" />
                          {g.connectedCount}/{g.playerCount} connecté(s)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'claims' && (
        <div key="claims" className={`grid grid-cols-1 lg:grid-cols-[0.9fr_1.3fr] gap-4 ${tabSlideClass}`}>
          <section className="panel p-3 space-y-2 max-h-[70vh] overflow-y-auto">
            <h2 className="font-display text-xs font-semibold tracking-wider text-muted uppercase px-1">
              Conversations ({claims.length})
            </h2>
            {loading && <p className="text-xs text-muted px-1">Chargement...</p>}
            {!loading && claims.length === 0 && (
              <p className="text-xs text-muted px-1">Aucune réclamation pour le moment.</p>
            )}
            {claims.map((c) => {
              const st = STATUS_BADGE[c.status] || STATUS_BADGE.open;
              const active = selectedClaim?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                    active ? 'bg-cyan/10 border-cyan/50' : 'card-sub hover:border-violet/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarBadge avatarId={c.authorAvatarId} size="sm" />
                      <span className="text-xs font-semibold text-ink truncate">{c.subject}</span>
                    </div>
                    <span className={`badge ${st.cls} shrink-0`}>{st.label}</span>
                  </div>
                  <p className="text-[11px] text-muted truncate">
                    {c.authorPseudo} {c.gameId ? `• ${c.gameId}` : ''}
                  </p>
                </button>
              );
            })}
          </section>

          <section className="panel p-4 flex flex-col gap-3 min-h-[420px] max-h-[70vh]">
            {!selectedClaim ? (
              <div className="flex-1 flex items-center justify-center text-xs text-muted">
                Sélectionne une réclamation pour lire et répondre en direct.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet/25 pb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-ink">{selectedClaim.subject}</h3>
                    <p className="text-[11px] text-muted">
                      {selectedClaim.authorPseudo} ({selectedClaim.authorEmail})
                      {selectedClaim.gameId ? ` • Partie ${selectedClaim.gameId}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStatus(selectedClaim.id, 'in_review')}
                      className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px] inline-flex items-center gap-1"
                    >
                      <Clock className="w-3 h-3 text-violet" /> En cours
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(selectedClaim.id, 'resolved')}
                      className="btn-cyber btn-primary px-2.5 min-h-8 text-[11px] inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Résolue
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {(selectedClaim.messages || []).map((m) => {
                    const isAdminMsg = m.senderRole === 'admin';
                    return (
                      <div
                        key={m.id}
                        className={`p-3 rounded-xl text-xs max-w-[85%] ${
                          isAdminMsg
                            ? 'ml-auto bg-violet/20 border border-violet/40 text-ink'
                            : 'mr-auto bg-deep/70 border border-cyan/25 text-ink'
                        }`}
                      >
                        <p className="text-[10px] text-muted mb-1">
                          {isAdminMsg ? 'Administrateur' : selectedClaim.authorPseudo} •{' '}
                          {new Date(m.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </p>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={sendReply} className="flex gap-2 pt-2 border-t border-violet/25">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Répondre en direct..."
                    maxLength={2000}
                    className="neon-input flex-1 text-xs"
                  />
                  <button type="submit" className="btn-cyber btn-primary px-4 min-h-10 text-xs inline-flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5" /> Envoyer
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'users' && (
        <div key="users" className={`space-y-4 ${tabSlideClass}`}>
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Rechercher un compte par pseudo, nom ou e-mail..."
              className="neon-input w-full pl-10 text-xs"
            />
          </div>

          <div className="space-y-2.5">
            {filteredUsers.map((u) => (
              <div key={u.id} className="panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarBadge avatarId={u.avatarId} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-ink">{u.pseudo}</span>
                      {u.isAdmin && <span className="badge badge-violet">Admin global</span>}
                      {u.mustResetPassword && <span className="badge badge-danger">MDP à réinitialiser</span>}
                    </div>
                    <p className="text-xs text-muted truncate">
                      {u.firstName} {u.lastName} • {u.email} {u.phone ? `• ${u.phone}` : ''}
                    </p>
                  </div>
                </div>

                {!u.isAdmin && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleResetUserPassword(u)}
                      className="btn-cyber btn-ghost px-3 min-h-9 text-xs inline-flex items-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-cyan" /> Reset MDP
                    </button>
                    <a
                      href={`/api/admin/users/${encodeURIComponent(u.id)}/export`}
                      className="btn-cyber btn-ghost px-3 min-h-9 text-xs inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Export RGPD
                    </a>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(u)}
                      className="btn-cyber btn-danger px-3 min-h-9 text-xs inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Supprimer
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div key="security" className={`grid grid-cols-1 lg:grid-cols-2 gap-4 ${tabSlideClass}`}>
          <section className="panel p-5 space-y-4">
            <div className="flex items-center gap-3">
              <AvatarBadge avatarId={user?.avatarId} size="lg" />
              <div>
                <h2 className="font-display text-base font-bold text-ink">{user?.pseudo || 'Admin'}</h2>
                <p className="text-xs text-muted">{user?.email || 'admin@humantrack.local'}</p>
              </div>
            </div>
            <div>
              <p className="text-xs text-muted mb-2">Avatar du profil</p>
              <AvatarPicker value={user?.avatarId || 'ghost'} onChange={handleAdminAvatarChange} />
            </div>

            <form onSubmit={handleChangeAdminPassword} className="space-y-3 pt-3 border-t border-violet/20">
              <h3 className="font-display text-sm font-bold text-ink">Changer mon mot de passe</h3>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Mot de passe actuel *"
                autoComplete="current-password"
                className="neon-input w-full text-xs"
                required
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nouveau mot de passe (10+ car., 3 types) *"
                autoComplete="new-password"
                className="neon-input w-full text-xs"
                required
              />
              <input
                type="password"
                value={newPasswordConfirm}
                onChange={(e) => setNewPasswordConfirm(e.target.value)}
                placeholder="Confirmer le nouveau mot de passe *"
                autoComplete="new-password"
                className="neon-input w-full text-xs"
                required
              />
              <button type="submit" className="btn-cyber btn-primary px-4 min-h-10 text-xs">
                Mettre à jour le mot de passe
              </button>
            </form>
          </section>

          <section className="panel p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-ink">
                Double authentification administrateur (TOTP)
              </h2>
              <span className={`badge ${user?.totpEnabled ? 'badge-cyan' : 'badge-muted'}`}>
                {user?.totpEnabled ? 'Activée' : 'Désactivée'}
              </span>
            </div>

          {!user?.totpEnabled && !totpSetup && (
            <div className="space-y-3">
              <p className="text-xs text-muted leading-relaxed">
                Protège le compte administrateur avec un code à 6 chiffres (Google Authenticator, FreeOTP, 1Password, Authy...).
              </p>
              <button type="button" onClick={handleStartTotp} className="btn-cyber btn-primary px-4 min-h-10 text-xs">
                Activer la 2FA (TOTP)
              </button>
            </div>
          )}

          {totpSetup && (
            <form onSubmit={handleConfirmTotp} className="space-y-4">
              <p className="text-xs text-muted">
                Scanne ce QR code dans ton application d’authentification, puis saisis le code à 6 chiffres pour confirmer.
              </p>
              <div className="bg-white p-3 rounded-xl inline-block">
                <QRCodeSVG value={totpSetup.otpauthUri} size={180} />
              </div>
              <p className="text-[11px] text-muted font-tech break-all">
                Clé manuelle{'\u00a0'}: <span className="text-cyan">{totpSetup.secret}</span>
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Code 6 chiffres"
                  className="neon-input flex-1 text-xs font-tech tracking-widest"
                  required
                />
                <button type="submit" className="btn-cyber btn-primary px-4 min-h-10 text-xs">
                  Confirmer
                </button>
              </div>
            </form>
          )}

          {user?.totpEnabled && (
            <form onSubmit={handleDisableTotp} className="space-y-3 pt-2 border-t border-violet/20">
              <p className="text-xs text-muted">
                Pour désactiver la 2FA, saisis un code TOTP valide.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Code 6 chiffres"
                  className="neon-input flex-1 text-xs font-tech tracking-widest"
                  required
                />
                <button type="submit" className="btn-cyber btn-danger px-4 min-h-10 text-xs">
                  Désactiver la 2FA
                </button>
              </div>
            </form>
          )}
          </section>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-[2100] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4 animate-backdrop-in"
          onClick={() => setDeleteTarget(null)}
        >
          <div className="panel max-w-sm w-full p-5 space-y-4 animate-modal-in" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-base font-bold text-danger">
              Supprimer le compte utilisateur
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              Confirmer la suppression définitive du compte <strong className="text-ink">{deleteTarget.pseudo}</strong> ({deleteTarget.email}) et de toutes ses données{'\u00a0'}?
            </p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setDeleteTarget(null)} className="btn-cyber btn-ghost px-4 min-h-10 text-xs">
                Annuler
              </button>
              <button
                type="button"
                onClick={() => handleDeleteUser(deleteTarget)}
                className="btn-cyber btn-danger px-4 min-h-10 text-xs"
              >
                Supprimer définitivement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
