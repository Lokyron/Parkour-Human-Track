import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Megaphone, RotateCcw, Shrink, Skull } from 'lucide-react';
import { buzz, unlockAudio } from '../feedback.js';

const AlertContext = createContext({
  enqueueAlert: () => {},
  bindSocket: () => {},
});

const ALERT_STYLE = {
  captured: { cls: 'fs-danger', icon: Skull, accent: 'text-danger' },
  capture: { cls: 'fs-cyan', icon: AlertTriangle, accent: 'text-cyan' },
  'eliminated-admin': { cls: 'fs-danger', icon: Skull, accent: 'text-danger' },
  reinstated: { cls: 'fs-cyan', icon: RotateCcw, accent: 'text-cyan' },
  'reinstated-other': { cls: 'fs-violet', icon: RotateCcw, accent: 'text-violet' },
  'zone-shrink': { cls: 'fs-danger', icon: Shrink, accent: 'text-danger' },
  'zone-changed': { cls: 'fs-violet', icon: AlertTriangle, accent: 'text-violet' },
  'gm-announce': { cls: 'fs-cyan', icon: Megaphone, accent: 'text-cyan' },
};

export function useAlerts() {
  return useContext(AlertContext);
}

export function AlertProvider({ children }) {
  const [queue, setQueue] = useState([]);
  const seenIdsRef = useRef(new Set());
  const socketRef = useRef(null);
  const gameIdRef = useRef(null);

  const enqueueAlert = useCallback((alert) => {
    if (!alert) return;
    if (alert.id && seenIdsRef.current.has(alert.id)) return;
    if (alert.id) seenIdsRef.current.add(alert.id);
    setQueue((prev) => [...prev, alert]);
  }, []);

  const bindSocket = useCallback((socket, gameId) => {
    socketRef.current = socket || null;
    gameIdRef.current = gameId || null;
  }, []);

  const current = queue[0] || null;

  useEffect(() => {
    if (!current) return;
    unlockAudio();
    buzz(current.type || 'gm-announce', { critical: true });
  }, [current?.id]);

  function handleAck() {
    if (!current) return;
    const ackTarget = current;
    const s = socketRef.current;
    const gId = gameIdRef.current;
    if (s && gId && ackTarget.id) {
      s.emit('alert:ack', { gameId: gId, alertId: ackTarget.id }, () => {});
    }
    setQueue((prev) => prev.slice(1));
  }

  const style = current ? ALERT_STYLE[current.type] || ALERT_STYLE['gm-announce'] : null;
  const Icon = style?.icon || AlertTriangle;

  return (
    <AlertContext.Provider value={{ enqueueAlert, bindSocket }}>
      {children}

      {current && style && (
        <div
          role="alertdialog"
          aria-modal="true"
          className={`fullscreen-event ${style.cls}`}
          style={{ zIndex: 3000 }}
        >
          <Icon className={`w-20 h-20 ${style.accent} pht-elim-icon`} />
          <p className={`mt-6 text-3xl sm:text-4xl font-display font-black tracking-wider ${style.accent} pht-elim-title text-center`}>
            {current.title}
          </p>
          <p className="mt-4 text-sm sm:text-base text-ink max-w-md text-center leading-relaxed">
            {current.body}
          </p>
          {queue.length > 1 && (
            <p className="mt-3 text-xs text-muted font-tech">
              +{queue.length - 1} autre(s) alerte(s) en attente
            </p>
          )}
          <button
            type="button"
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
