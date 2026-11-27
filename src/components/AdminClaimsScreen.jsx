import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, MessageSquareWarning, Shield } from 'lucide-react';

const STATUS_BADGE = {
  open: { label: 'Ouverte', cls: 'badge-danger' },
  in_review: { label: 'En cours', cls: 'badge-violet' },
  resolved: { label: 'Résolue', cls: 'badge-cyan' },
};

export default function AdminClaimsScreen({ onBack }) {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draftNotes, setDraftNotes] = useState({});
  const [savingId, setSavingId] = useState(null);

  async function loadClaims() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/claims');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Chargement impossible.');
      setClaims(data.claims || []);
      const notes = {};
      for (const c of data.claims || []) notes[c.id] = c.adminNote || '';
      setDraftNotes(notes);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadClaims();
  }, []);

  async function updateStatus(claim, status) {
    setSavingId(claim.id);
    setError('');
    try {
      const res = await fetch(`/api/admin/claims/${encodeURIComponent(claim.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, adminNote: draftNotes[claim.id] || '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Mise à jour impossible.');
      setClaims((prev) =>
        prev.map((c) => (c.id === claim.id ? { ...c, ...data.claim } : c))
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="min-h-screen px-4 py-6 max-w-3xl mx-auto space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-h-10 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> Retour au tableau de bord
      </button>

      <header className="panel p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-violet/15 border border-violet/40 text-violet flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-ink">
              Administration des réclamations
            </h1>
            <p className="text-xs text-muted">
              Suivi global des signalements et litiges de la plateforme Human Track
            </p>
          </div>
        </div>
        <button type="button" onClick={loadClaims} className="btn-cyber btn-ghost px-3 min-h-9 text-xs">
          Actualiser
        </button>
      </header>

      {error && (
        <div className="text-xs text-danger bg-danger/10 border border-danger/30 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {loading && <p className="text-xs text-muted">Chargement des réclamations...</p>}

      {!loading && claims.length === 0 && (
        <div className="panel p-6 text-center text-xs text-muted">
          Aucune réclamation enregistrée pour le moment.
        </div>
      )}

      <div className="space-y-3">
        {claims.map((c) => {
          const st = STATUS_BADGE[c.status] || STATUS_BADGE.open;
          return (
            <div key={c.id} className="panel p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <MessageSquareWarning className="w-4 h-4 text-cyan" />
                    <h2 className="font-display text-sm font-bold text-ink">{c.subject}</h2>
                    <span className={`badge ${st.cls}`}>{st.label}</span>
                    {c.gameId && <span className="font-tech text-[11px] text-cyan">Partie {c.gameId}</span>}
                  </div>
                  <p className="text-[11px] text-muted mt-1">
                    Par <strong className="text-ink">{c.authorPseudo}</strong> ({c.authorEmail}) •{' '}
                    {new Date(c.createdAt).toLocaleString('fr-FR')}
                  </p>
                </div>
              </div>

              <p className="text-xs text-ink bg-deep/60 border border-violet/20 rounded-xl p-3 whitespace-pre-wrap">
                {c.message}
              </p>

              <div className="space-y-2">
                <label className="block text-[11px] text-muted">Réponse / note administrateur</label>
                <textarea
                  value={draftNotes[c.id] ?? ''}
                  onChange={(e) => setDraftNotes((prev) => ({ ...prev, [c.id]: e.target.value }))}
                  rows={2}
                  maxLength={1000}
                  placeholder="Note visible par le joueur..."
                  className="neon-input w-full text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingId === c.id}
                    onClick={() => updateStatus(c, 'in_review')}
                    className="btn-cyber btn-ghost px-3 min-h-9 text-xs inline-flex items-center gap-1.5"
                  >
                    <Clock className="w-3.5 h-3.5 text-violet" /> En cours
                  </button>
                  <button
                    type="button"
                    disabled={savingId === c.id}
                    onClick={() => updateStatus(c, 'resolved')}
                    className="btn-cyber btn-primary px-3 min-h-9 text-xs inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Marquer résolue
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
