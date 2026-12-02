import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Flag,
  LifeBuoy,
  Megaphone,
  Pause,
  Play,
  RotateCcw,
  Shrink,
  Skull,
  X,
} from 'lucide-react';
import { buzz, unlockAudio } from '../feedback.js';

const AlertContext = createContext({
  enqueueAlert: () => {},
  bindSocket: () => {},
});

const TOAST_TTL_MS = 5000;

// Types considérés critiques par défaut si le serveur ne précise pas `critical`.
const CRITICAL_TYPES = new Set([
  'captured',
  'eliminated',
  'eliminated-admin',
  'eliminated-zone',
  'extracted',
  'sos',
  'help',
  'game-start',
  'game-started',
  'game-paused',
  'hunt-start',
  'game-end',
  'game-finished',
  'infected',
  'role-changed',
  'start',
  'end',
]);

const ALERT_STYLE = {
  captured: { cls: 'fs-danger', border: 'border-danger/50', icon: Skull, accent: 'text-danger' },
  eliminated: { cls: 'fs-danger', border: 'border-danger/50', icon: Skull, accent: 'text-danger' },
  'eliminated-admin': { cls: 'fs-danger', border: 'border-danger/50', icon: Skull, accent: 'text-danger' },
  'eliminated-zone': { cls: 'fs-danger', border: 'border-danger/50', icon: Skull, accent: 'text-danger' },
  extracted: { cls: 'fs-cyan', border: 'border-cyan/50', icon: Flag, accent: 'text-cyan' },
  sos: { cls: 'fs-danger', border: 'border-danger/50', icon: LifeBuoy, accent: 'text-danger' },
  help: { cls: 'fs-danger', border: 'border-danger/50', icon: LifeBuoy, accent: 'text-danger' },
  'game-start': { cls: 'fs-cyan', border: 'border-cyan/50', icon: Flag, accent: 'text-cyan' },
  'game-started': { cls: 'fs-cyan', border: 'border-cyan/50', icon: Flag, accent: 'text-cyan' },
  'game-paused': {
    cls: 'fs-danger',
    border: 'border-amber-400/60',
    icon: Pause,
    accent: 'text-amber-300',
    tag: 'PAUSE GLOBALE',
  },
  'game-resumed': {
    cls: 'fs-cyan',
    border: 'border-cyan/50',
    icon: Play,
    accent: 'text-cyan',
    tag: 'REPRISE',
  },
  'hunt-start': { cls: 'fs-danger', border: 'border-danger/50', icon: AlertTriangle, accent: 'text-danger' },
  'game-end': { cls: 'fs-violet', border: 'border-violet/50', icon: Flag, accent: 'text-violet' },
  'game-finished': { cls: 'fs-violet', border: 'border-violet/50', icon: Flag, accent: 'text-violet' },
  infected: { cls: 'fs-danger', border: 'border-danger/50', icon: Skull, accent: 'text-danger' },
  'role-changed': { cls: 'fs-violet', border: 'border-violet/50', icon: RotateCcw, accent: 'text-violet' },
  capture: { cls: 'fs-cyan', border: 'border-cyan/45', icon: AlertTriangle, accent: 'text-cyan' },
  reinstated: { cls: 'fs-cyan', border: 'border-cyan/45', icon: RotateCcw, accent: 'text-cyan' },
  'reinstated-other': { cls: 'fs-violet', border: 'border-violet/45', icon: RotateCcw, accent: 'text-violet' },
  'zone-shrink': { cls: 'fs-danger', border: 'border-danger/45', icon: Shrink, accent: 'text-danger' },
  'zone-changed': { cls: 'fs-violet', border: 'border-violet/45', icon: AlertTriangle, accent: 'text-violet' },
  'zone-safe': { cls: 'fs-cyan', border: 'border-cyan/45', icon: Check, accent: 'text-cyan' },
  'player-beacon': { cls: 'fs-cyan', border: 'border-cyan/45', icon: AlertTriangle, accent: 'text-cyan' },
  'player-unreachable': { cls: 'fs-danger', border: 'border-danger/45', icon: AlertTriangle, accent: 'text-danger' },
  'gm-announce': { cls: 'fs-cyan', border: 'border-cyan/45', icon: Megaphone, accent: 'text-cyan' },
};

function isCriticalAlert(alert) {
  if (typeof alert?.critical === 'boolean') return alert.critical;
  if (typeof alert?.payload?.critical === 'boolean') return alert.payload.critical;
  return CRITICAL_TYPES.has(alert?.type);
}

export function useAlerts() {
  return useContext(AlertContext);
}

export function AlertProvider({ children }) {
  const [criticalQueue, setCriticalQueue] = useState([]);
  const [toasts, setToasts] = useState([]);
  const seenIdsRef = useRef(new Set());
  const socketRef = useRef(null);
  const gameIdRef = useRef(null);
  const timersRef = useRef(new Map());
  const toastsRef = useRef([]);
  const ackBtnRef = useRef(null);

  toastsRef.current = toasts;

  const ackOnServer = useCallback((alert) => {
    const s = socketRef.current;
    const gId = gameIdRef.current;
    if (s && gId && alert?.id) {
      s.emit('alert:ack', { gameId: gId, alertId: alert.id }, () => {});
    }
  }, []);

  const dismissToast = useCallback((key) => {
    const timer = timersRef.current.get(key);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(key);
    }
    const target = toastsRef.current.find((t) => t._key === key);
    if (target) ackOnServer(target);
    setToasts((prev) => prev.filter((t) => t._key !== key));
  }, [ackOnServer]);

  const enqueueAlert = useCallback((alert) => {
    if (!alert) return;
    if (alert.id && seenIdsRef.current.has(alert.id)) return;
    if (alert.id) seenIdsRef.current.add(alert.id);

    const critical = isCriticalAlert(alert);
    unlockAudio();
    buzz(alert.type || 'gm-announce', { critical });

    if (critical) {
      setCriticalQueue((prev) => [...prev, alert]);
      return;
    }

    const key = alert.id || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const toast = { ...alert, _key: key };

    setToasts((prev) => {
      // On borne le nombre de toasts simultanés pour ne jamais masquer la carte en course.
      const kept = prev.slice(-3);
      return [...kept, toast];
    });

    const timer = setTimeout(() => {
      dismissToast(key);
    }, TOAST_TTL_MS);
    timersRef.current.set(key, timer);
  }, [dismissToast]);

  const bindSocket = useCallback((socket, gameId) => {
    socketRef.current = socket || null;
    gameIdRef.current = gameId || null;
  }, []);

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) {
      clearTimeout(timer);
    }
    timersRef.current.clear();
  }, []);

  const currentCritical = criticalQueue[0] || null;

  const handleAck = useCallback(() => {
    if (!currentCritical) return;
    ackOnServer(currentCritical);
    setCriticalQueue((prev) => prev.slice(1));
  }, [ackOnServer, currentCritical]);

  useEffect(() => {
    if (!currentCritical) return;
    ackBtnRef.current?.focus();
  }, [currentCritical]);

  useEffect(() => {
    if (!currentCritical) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleAck();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCritical, handleAck]);

  const style = currentCritical ? ALERT_STYLE[currentCritical.type] || ALERT_STYLE['gm-announce'] : null;
  const Icon = style?.icon || AlertTriangle;

  return (
    <AlertContext.Provider value={{ enqueueAlert, bindSocket }}>
      {children}

      {/* Toasts non bloquants pour les alertes courantes (auto-fermés après 5 s) */}
      {toasts.length > 0 && (
        <div
          className="fixed top-3 inset-x-0 z-[2900] flex flex-col items-center gap-2 px-3 pt-[env(safe-area-inset-top,0px)] pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((toast) => {
            const tStyle = ALERT_STYLE[toast.type] || ALERT_STYLE['gm-announce'];
            const ToastIcon = tStyle.icon || Megaphone;
            return (
              <div
                key={toast._key}
                role="status"
                className={`pointer-events-auto w-full max-w-md panel ${tStyle.border} px-3.5 py-2.5 shadow-lg animate-fade-in flex items-start gap-2.5`}
              >
                <ToastIcon className={`w-4 h-4 mt-0.5 shrink-0 ${tStyle.accent}`} />
                <div className="min-w-0 flex-1">
                  {toast.title && (
                    <p className={`text-xs font-display font-bold ${tStyle.accent} truncate`}>
                      {toast.title}
                    </p>
                  )}
                  {toast.body && (
                    <p className="text-xs text-ink/90 leading-snug mt-0.5 break-words">
                      {toast.body}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast._key)}
                  className="shrink-0 -mr-1 -mt-0.5 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-muted hover:text-ink cursor-pointer"
                  aria-label="Fermer l’alerte"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modale bloquante réservée aux alertes critiques */}
      {currentCritical && style && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="pht-alert-title"
          aria-describedby="pht-alert-body"
          className={`fullscreen-event ${style.cls}`}
          style={{ zIndex: 3000 }}
        >
          <Icon className={`w-20 h-20 ${style.accent} pht-elim-icon`} />
          <p
            id="pht-alert-title"
            className={`mt-6 text-3xl sm:text-4xl font-display font-black tracking-wider ${style.accent} pht-elim-title text-center`}
          >
            {currentCritical.title}
          </p>
          <p id="pht-alert-body" className="mt-4 text-sm sm:text-base text-ink max-w-md text-center leading-relaxed">
            {currentCritical.body}
          </p>
          {criticalQueue.length > 1 && (
            <p className="mt-3 text-xs text-muted font-tech">
              +{criticalQueue.length - 1} autre(s) alerte(s) en attente
            </p>
          )}
          <button
            ref={ackBtnRef}
            type="button"
            autoFocus
            onClick={handleAck}
            className="btn-cyber btn-primary mt-8 min-h-12 px-8 text-sm inline-flex items-center gap-2"
          >
            <Check className="w-4 h-4" /> Compris
          </button>
        </div>
      )}
    </AlertContext.Provider>
  );
}
