import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { buzz } from '../../feedback.js';

const TRACE_COLORS = ['#00e5ff', '#ff2a5f', '#a855f7', '#22c55e', '#f59e0b', '#ec4899'];

export function useGmGame({ gameId, user, onLeave }) {
  const [game, setGame] = useState(null);
  const [socket, setSocket] = useState(null);
  const [socketReady, setSocketReady] = useState(false);
  const [error, setError] = useState('');
  const [helpAlerts, setHelpAlerts] = useState([]);
  const [unreachable, setUnreachable] = useState({});
  const [traces, setTraces] = useState([]);
  const [now, setNow] = useState(() => Date.now());
  const socketRef = useRef(null);
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const s = io({ withCredentials: true });
    socketRef.current = s;
    setSocket(s);

    s.on('connect', () => {
      setSocketReady(true);
      s.emit('game:join', { gameId });
    });
    s.on('disconnect', () => setSocketReady(false));
    s.on('game:state', (state) => {
      if (state?.gmUserId && state.gmUserId !== user.id) {
        onLeaveRef.current?.();
        return;
      }
      setGame(state);
      const activeHelps = (state.players || [])
        .filter((p) => p.help)
        .map((p) => ({
          userId: p.userId,
          firstName: p.firstName,
          pseudo: p.pseudo,
          phone: p.phone,
          ...p.help,
        }));
      setHelpAlerts(activeHelps);
    });
    s.on('game:error', ({ message }) => setError(message || 'Erreur serveur.'));
    s.on('connect_error', () => setError('Session expirée ou connexion impossible. Recharge la page.'));
    s.on('game:deleted', () => onLeaveRef.current?.());
    s.on('help:raised', (payload) => {
      buzz('help');
      setHelpAlerts((prev) => [payload, ...prev.filter((a) => a.userId !== payload.userId)]);
    });
    s.on('player:unreachable', (payload) => {
      setUnreachable((prev) => ({ ...prev, [payload.userId]: payload }));
    });

    return () => {
      s.disconnect();
      socketRef.current = null;
    };
  }, [gameId, user.id]);

  useEffect(() => {
    if (!game?.revealed) return;
    let cancelled = false;
    fetch(`/api/games/${encodeURIComponent(gameId)}/traces`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.traces) {
          const playerMap = new Map((game?.players || []).map((p) => [p.userId, p]));
          const list = Array.isArray(d.traces)
            ? d.traces
            : Object.entries(d.traces).map(([uid, pts], idx) => {
                const p = playerMap.get(uid);
                return {
                  userId: uid,
                  name: p?.pseudo || p?.firstName || uid,
                  color: TRACE_COLORS[idx % TRACE_COLORS.length],
                  points: (pts || []).map((pt) => [pt.lat, pt.lng]),
                };
              });
          setTraces(list);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameId, game?.revealed]);

  function emit(event, payload = {}) {
    socketRef.current?.emit(event, { gameId, ...payload });
  }

  return {
    game,
    socket,
    socketReady,
    error,
    clearError: () => setError(''),
    helpAlerts,
    unreachable,
    traces,
    now,
    actions: {
      forcePing: (userId) => emit('gm:forcePing', userId ? { userId } : {}),
      shrinkZone: () => emit('gm:shrinkZone'),
      setZone: (zone) => emit('gm:setZone', { zone }),
      setReunionPoint: (point) => emit('game:setReunionPoint', { point }),
      updateSettings: (settings, name) => emit('gm:updateSettings', { settings, name }),
      eliminatePlayer: (targetUserId) => emit('player:setEliminated', { targetUserId, eliminated: true }),
      reinstatePlayer: (targetUserId) => emit('gm:reinstatePlayer', { targetUserId }),
      clearHelp: (targetUserId) => emit('player:help:clear', { targetUserId }),
      announce: (title, body) => emit('gm:announce', { title, body }),
      startGame: () => emit('game:start'),
      finishGame: () => emit('game:finish'),
      revealGame: () => emit('game:reveal'),
      delegateGm: (targetUserId) => emit('game:delegateGm', { targetUserId }),
      removePlayer: (targetUserId) => emit('game:removePlayer', { targetUserId }),
    },
  };
}
