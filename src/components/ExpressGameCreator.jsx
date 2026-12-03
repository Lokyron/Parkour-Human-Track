import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, Skull, Trees, X, Zap } from 'lucide-react';

const LAST_PSEUDO_KEY = 'pht:lastPseudo';

export const EXPRESS_PRESETS = [
  {
    id: 'parc',
    label: 'Parc (15 min)',
    shortLabel: 'Parc 15m',
    badge: 'Rapide',
    hint: '15 min • Classique • Terrain compact',
    icon: Trees,
    accent: 'cyan',
  },
  {
    id: 'quartier',
    label: 'Quartier (30 min)',
    shortLabel: 'Quartier 30m',
    badge: 'Classique',
    hint: '30 min • Classique • Poursuite urbaine',
    icon: MapPin,
    accent: 'violet',
  },
  {
    id: 'zombie',
    label: 'Zombie Express (20 min)',
    shortLabel: 'Zombie 20m',
    badge: 'Contamination',
    hint: '20 min • Les capturés chassent',
    icon: Skull,
    accent: 'danger',
  },
];

export function readSavedPseudo() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_PSEUDO_KEY) || '' : '';
  } catch {
    return '';
  }
}

export function saveLastPseudo(pseudo) {
  const clean = String(pseudo || '').trim();
  if (!clean) return;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_PSEUDO_KEY, clean);
  } catch {
    // Stockage local indisponible (navigation privée)
  }
}

/**
 * Tente une géolocalisation rapide sans jamais bloquer la création si refusée ou lente.
 */
export function getQuickPosition(timeoutMs = 3000) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (coords) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      resolve(coords);
    };
    const guard = setTimeout(() => finish(null), timeoutMs + 150);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos?.coords?.latitude;
          const lng = pos?.coords?.longitude;
          finish(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null);
        },
        () => finish(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15000 }
      );
    } catch {
      finish(null);
    }
  });
}

export async function createExpressGame({ pseudo, preset }) {
  const cleanPseudo = String(pseudo || '').trim();
  const coords = await getQuickPosition(3000);
  const body = { preset };
  if (cleanPseudo) body.pseudo = cleanPseudo;
  if (coords) {
    body.lat = coords.lat;
    body.lng = coords.lng;
  }

  const res = await fetch('/api/games/express', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.game?.id) {
    throw new Error(data.error || 'Impossible de créer la partie Express.');
  }
  if (cleanPseudo) saveLastPseudo(cleanPseudo);
  return data;
}

const ACCENT_ACTIVE = {
  cyan: 'border-cyan bg-cyan/12 shadow-[0_0_16px_rgba(0,229,255,0.2)]',
  violet: 'border-violet bg-violet/15 shadow-[0_0_16px_rgba(192,132,252,0.2)]',
  danger: 'border-danger bg-danger/12 shadow-[0_0_16px_rgba(255,42,95,0.22)]',
};

const ACCENT_ICON = {
  cyan: 'text-cyan bg-cyan/15 border-cyan/35',
  violet: 'text-violet bg-violet/15 border-violet/35',
  danger: 'text-danger bg-danger/15 border-danger/35',
};

const ACCENT_BADGE = {
  cyan: 'badge-cyan',
  violet: 'badge-violet',
  danger: 'badge-danger',
};

const PILL_SLIDER = {
  cyan: 'bg-cyan/20 border-cyan/40 shadow-[0_0_12px_rgba(0,229,255,0.18)]',
  violet: 'bg-violet/20 border-violet/45 shadow-[0_0_12px_rgba(192,132,252,0.18)]',
  danger: 'bg-danger/20 border-danger/45 shadow-[0_0_12px_rgba(255,42,95,0.2)]',
};

const PILL_TEXT_ACTIVE = {
  cyan: 'text-cyan',
  violet: 'text-violet',
  danger: 'text-danger',
};

/**
 * Sélecteur compact en pilules segmentées avec indicateur glissant à rebond (harmonisé avec le cadran Salon).
 */
export function ExpressPresetPills({ value, onChange, disabled = false }) {
  const activeIndex = Math.max(0, EXPRESS_PRESETS.findIndex((p) => p.id === value));
  const activePreset = EXPRESS_PRESETS[activeIndex] || EXPRESS_PRESETS[0];

  return (
    <div
      role="group"
      aria-label="Format Partie Express"
      className="relative grid grid-cols-3 p-1 rounded-xl bg-deep/90 border border-slate-400/20"
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-[9px] border transition-[transform,background-color,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.34,1.42,0.64,1)] motion-reduce:transition-none ${PILL_SLIDER[activePreset.accent]}`}
        style={{
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />
      {EXPRESS_PRESETS.map((preset) => {
        const Icon = preset.icon;
        const selected = value === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            title={preset.hint}
            onClick={() => onChange(preset.id)}
            className={`relative z-10 inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 min-h-[34px] rounded-[9px] text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors duration-200 cursor-pointer disabled:opacity-60 ${
              selected ? PILL_TEXT_ACTIVE[preset.accent] : 'text-muted hover:text-ink'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{preset.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ExpressPresetGrid({ value, onChange, disabled = false }) {
  return (
    <div
      role="group"
      aria-label="Format Partie Express"
      className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
    >
      {EXPRESS_PRESETS.map((preset) => {
        const Icon = preset.icon;
        const selected = value === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            onClick={() => onChange(preset.id)}
            className={`card-sub p-3 text-left flex sm:flex-col items-center sm:items-start gap-3 sm:gap-2 transition cursor-pointer disabled:opacity-60 ${
              selected ? ACCENT_ACTIVE[preset.accent] : 'hover:border-cyan/45'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-auto sm:w-full shrink-0">
              <span
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ACCENT_ICON[preset.accent]}`}
                aria-hidden="true"
              >
                <Icon className="w-4 h-4" />
              </span>
              <span className={`hidden sm:inline-flex badge !text-[10px] !py-0.5 !px-2 ${ACCENT_BADGE[preset.accent]}`}>
                {preset.badge}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className={`block text-xs font-bold ${selected ? 'text-ink' : 'text-ink/90'}`}>
                  {preset.label}
                </span>
                <span className={`sm:hidden badge !text-[10px] !py-0.5 !px-2 shrink-0 ${ACCENT_BADGE[preset.accent]}`}>
                  {preset.badge}
                </span>
              </div>
              <span className="block text-[11px] text-muted mt-0.5 leading-snug">
                {preset.hint}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function ExpressGameModal({ open, initialPseudo = '', onClose, onCreated }) {
  const [pseudo, setPseudo] = useState(() => initialPseudo || readSavedPseudo());
  const [preset, setPreset] = useState('parc');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setPseudo((prev) => prev || initialPseudo || readSavedPseudo());
  }, [open, initialPseudo]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    const clean = pseudo.trim();
    if (!clean) {
      setError('Indique ton pseudo pour créer le salon.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const data = await createExpressGame({ pseudo: clean, preset });
      onCreated?.(data);
    } catch (err) {
      setError(err.message || 'Impossible de créer le salon Express.');
    } finally {
      setLoading(false);
    }
  }

  const content = (
    <div
      className="fixed inset-0 z-[2500] bg-deep/88 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4 animate-backdrop-in"
      onClick={() => !loading && onClose?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pht-express-modal-title"
        className="panel panel-cyan w-full max-w-xl rounded-t-2xl sm:rounded-2xl p-5 space-y-4 max-h-[92vh] overflow-y-auto animate-modal-in"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-tech text-[11px] uppercase tracking-widest text-cyan flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 shrink-0" />
              Lancement rapide sans GM
            </p>
            <h2 id="pht-express-modal-title" className="font-display text-lg font-extrabold text-ink mt-0.5">
              Partie Express (2 taps)
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Duel dès 2 joueurs, ralliement 0 s, stats immédiates en fin de partie.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="btn-cyber btn-ghost p-2 min-h-[44px] min-w-[44px] shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="express-landing-pseudo" className="hud-label block mb-1.5">
              Ton pseudo
            </label>
            <input
              id="express-landing-pseudo"
              type="text"
              value={pseudo}
              onChange={(e) => setPseudo(e.target.value)}
              placeholder="Ex : Alex"
              maxLength={32}
              autoComplete="nickname"
              disabled={loading}
              required
              className="neon-input min-h-[46px] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <span className="hud-label block">Choisis un format</span>
            <ExpressPresetGrid value={preset} onChange={setPreset} disabled={loading} />
          </div>

          {error && (
            <div role="alert" className="text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-3.5 py-2.5">
              {error}
            </div>
          )}

          <p className="text-[11px] text-muted">
            La zone se centre automatiquement sur ta position GPS (si autorisée) et reste modifiable dans le lobby.
          </p>

          <button
            type="submit"
            disabled={loading}
            className="btn-cyber btn-primary w-full min-h-[50px] text-sm font-bold"
          >
            <Zap className="w-4 h-4 shrink-0" />
            {loading ? 'Création du salon...' : 'Créer le salon maintenant'}
          </button>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
