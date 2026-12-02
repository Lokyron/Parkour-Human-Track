import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { buzz, unlockAudio } from '../../feedback.js';
import { normalizeTraces, traceColor } from '../EndStats.jsx';

export function formatCountdown(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatAgo(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

export function getGameTimers(game, now) {
  if (!game) {
    return {
      effectiveNow: now,
      remainingGameMs: 0,
      remainingPingMs: 0,
      rallyRemainingMs: 0,
      phaseLabel: '--',
    };
  }
  const effectiveNow = game.paused && Number.isFinite(game.pausedAt) ? Math.min(now, game.pausedAt) : now;
  const remainingGameMs = game.endsAt ? Math.max(0, game.endsAt - effectiveNow) : 0;
  const remainingPingMs = game.nextPingAt ? Math.max(0, game.nextPingAt - effectiveNow) : 0;
  const rallyRemainingMs = game.huntStartsAt ? Math.max(0, game.huntStartsAt - effectiveNow) : 0;
  let phaseLabel = 'Salon';
  if (game.status === 'finished') phaseLabel = 'Terminée';
  else if (game.paused) phaseLabel = 'En pause';
  else if (game.phase === 'rally') phaseLabel = 'Ralliement';
  else if (game.status === 'running') phaseLabel = 'Chasse';

  return {
    effectiveNow,
    remainingGameMs,
    remainingPingMs,
    rallyRemainingMs,
    phaseLabel,
  };
}

export function getActiveUnreachable(players = [], unreachable = {}) {
  const playerMap = new Map(players.map((p) => [p.userId, p]));
  const list = [];
  for (const u of Object.values(unreachable || {})) {
    if (!u?.userId) continue;
    const p = playerMap.get(u.userId);
    const stillSilent =
      p &&
      !p.paused &&
      !p.eliminated &&
      !p.extracted &&
      !p.captured &&
      p.lastSeenAt != null &&
      p.lastSeenAt <= u.lastSeenAt;
    if (!stillSilent) continue;
    list.push({
      ...u,
      firstName: p.firstName || u.firstName,
      pseudo: p.pseudo || u.pseudo || p.firstName || u.firstName,
      phone: p.phone || '',
      lat: u.lat ?? p.livePos?.lat ?? p.pingPos?.lat ?? null,
      lng: u.lng ?? p.livePos?.lng ?? p.pingPos?.lng ?? null,
    });
  }
  return list;
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function buildMapPoints(game) {
  const pts = [];
  const tol = game?.settings?.pointToleranceMeters;

  // Point(s) de ralliement : visibles uniquement pendant la phase ralliement
  if (game?.status === 'running' && game?.phase === 'rally') {
    const playerMap = new Map((game.players || []).map((p) => [p.userId, p]));
    const entries = Array.isArray(game.rallyPoints)
      ? game.rallyPoints.map((pt, i) => [pt?.userId || String(i), pt])
      : game.rallyPoints && typeof game.rallyPoints === 'object'
        ? Object.entries(game.rallyPoints)
        : [];
    let hasIndividual = false;
    for (const [uid, pt] of entries) {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      hasIndividual = true;
      const p = playerMap.get(pt.userId || uid);
      const who = p ? (p.pseudo || p.firstName) : pt.label || pt.firstName || null;
      pts.push({
        key: `rally-${uid}`,
        ...pt,
        emoji: '📍',
        color: '#00e5ff',
        label: who ? `Ralliement — ${escapeHtml(who)}` : 'Point de ralliement',
        toleranceMeters: pt.toleranceMeters ?? tol,
      });
    }
    if (!hasIndividual && game.rallyPoint && Number.isFinite(game.rallyPoint.lat) && Number.isFinite(game.rallyPoint.lng)) {
      pts.push({
        key: 'rally',
        ...game.rallyPoint,
        emoji: '📍',
        color: '#00e5ff',
        label: 'Point de ralliement',
        toleranceMeters: tol,
      });
    }
  }

  if (game?.extraction && Number.isFinite(game.extraction.lat) && Number.isFinite(game.extraction.lng)) {
    pts.push({
      key: 'extraction',
      ...game.extraction,
      emoji: '🚁',
      color: '#a855f7',
      label: 'Extraction',
      toleranceMeters: tol,
    });
  }

  // Point de retrouvailles : affiché en fin de partie, ou en lobby si placement manuel
  if (game?.status === 'finished' && game.reunionPoint && Number.isFinite(game.reunionPoint.lat) && Number.isFinite(game.reunionPoint.lng)) {
    pts.push({
      key: 'reunion',
      ...game.reunionPoint,
      emoji: '🤝',
      color: '#22c55e',
      label: 'Retrouvailles',
      toleranceMeters: tol,
    });
  } else if (
    game?.status === 'lobby' &&
    game?.settings?.reunionMode === 'manual' &&
    game.manualReunionPoint &&
    Number.isFinite(game.manualReunionPoint.lat) &&
    Number.isFinite(game.manualReunionPoint.lng)
  ) {
    pts.push({
      key: 'reunion',
      ...game.manualReunionPoint,
      emoji: '🤝',
      color: '#22c55e',
      label: 'Retrouvailles',
    });
  }

  return pts;
}

export function buildMapAlerts(players = [], helpAlerts = [], unreachable = {}) {
  const playerMap = new Map(players.map((p) => [p.userId, p]));
  const list = [];

  for (const a of helpAlerts || []) {
    const p = playerMap.get(a.userId);
    list.push({
      ...a,
      kind: 'help',
      firstName: p?.pseudo || p?.firstName || a.firstName || 'Joueur',
      lat: a.lat ?? p?.livePos?.lat ?? p?.pingPos?.lat ?? null,
      lng: a.lng ?? p?.livePos?.lng ?? p?.pingPos?.lng ?? null,
    });
  }

  for (const p of players) {
    if (!p.techPause) continue;
    list.push({
      userId: p.userId,
      firstName: p.pseudo || p.firstName || 'Joueur',
      kind: 'techPause',
      reason: p.techPause.reason,
      at: p.techPause.at,
      lat: p.livePos?.lat ?? p.pingPos?.lat ?? null,
      lng: p.livePos?.lng ?? p.pingPos?.lng ?? null,
    });
  }

  for (const u of getActiveUnreachable(players, unreachable)) {
    list.push({
      userId: u.userId,
      firstName: u.pseudo || u.firstName || 'Joueur',
      kind: 'unreachable',
      at: u.lastSeenAt,
      lat: u.lat,
      lng: u.lng,
    });
  }

  return list;
}

export function winnerLabelOf(game) {
  if (game?.winner === 'hunters') return 'Victoire des chasseurs !';
  if (game?.winner === 'hunted') return 'Victoire des chassés !';
  return 'Partie terminée';
}

// Catalogue des boosts & malus posables manuellement par le Game Master en cours de partie.
export const BOOST_ITEMS = [
  { kind: 'ghost', label: 'Fantôme', emoji: '👻', category: 'bonus', hint: 'Invisible aux prochains pings' },
  { kind: 'decoy', label: 'Leurre', emoji: '🎭', category: 'bonus', hint: 'Pose une fausse position' },
  { kind: 'radar_reverse', label: 'Radar inversé', emoji: '📡', category: 'bonus', hint: 'Révèle les adversaires' },
  { kind: 'zone_shield', label: 'Bouclier zone', emoji: '🛡️', category: 'bonus', hint: 'Protège hors zone' },
  { kind: 'quick_scan', label: 'Scan rapide', emoji: '🔍', category: 'bonus', hint: 'Scan immédiat' },
  { kind: 'compass', label: 'Boussole', emoji: '🧭', category: 'bonus', hint: 'Indique la direction cible' },
  { kind: 'spotlight', label: 'Projecteur', emoji: '🔦', category: 'malus', hint: 'Expose la position en direct' },
  { kind: 'blackout', label: 'Blackout', emoji: '🌑', category: 'malus', hint: 'Brouille la carte' },
  { kind: 'siren', label: 'Sirène', emoji: '🚨', category: 'malus', hint: 'Déclenche une alerte sonore' },
];

export const BOOST_GROUPS = [
  {
    category: 'bonus',
    label: 'Bonus',
    headingClass: 'text-emerald-300',
    activeClass: 'btn-primary',
    idleClass: 'btn-ghost',
  },
  {
    category: 'malus',
    label: 'Malus',
    headingClass: 'text-rose-300',
    activeClass: 'btn-danger',
    idleClass: 'btn-ghost border-danger/30 hover:border-danger/60',
  },
];

export function getBoostItem(kind) {
  return BOOST_ITEMS.find((b) => b.kind === kind) || null;
}

export function useGmGame({ gameId, user, onLeave }) {
  const [game, setGame] = useState(null);
  const [socket, setSocket] = useState(null);
  const [socketReady, setSocketReady] = useState(false);
  const [error, setError] = useState('');
  const [helpAlerts, setHelpAlerts] = useState([]);
  const [unreachable, setUnreachable] = useState({});
  const [rawTraces, setRawTraces] = useState([]);
  const [tracesStatus, setTracesStatus] = useState('idle');
  const [tracesRetry, setTracesRetry] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [gmPos, setGmPos] = useState(null);
  const socketRef = useRef(null);
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;

  useEffect(() => {
    if (game?.status === 'finished') return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [game?.status]);

  // Débloque l'audio au premier geste sur iOS/Android pour les alertes sonores du GM
  useEffect(() => {
    const events = ['pointerdown', 'touchstart', 'keydown'];
    const unlock = () => {
      unlockAudio();
      events.forEach((e) => window.removeEventListener(e, unlock));
    };
    events.forEach((e) => window.addEventListener(e, unlock));
    return () => events.forEach((e) => window.removeEventListener(e, unlock));
  }, []);

  // Suit la position GPS locale du GM (pour « Retrouvailles sur ma position »)
  useEffect(() => {
    if (!game || game.status === 'finished' || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return undefined;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGmPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        if (err?.code === 1) setGmPos(null);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [game?.status]);

  useEffect(() => {
    const s = io({ withCredentials: true });
    socketRef.current = s;
    setSocket(s);

    s.on('connect', () => {
      setSocketReady(true);
      setError('');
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

      setUnreachable((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        if (state.status !== 'running') return {};
        const playerMap = new Map((state.players || []).map((p) => [p.userId, p]));
        let changed = false;
        const next = {};
        for (const [uid, u] of Object.entries(prev)) {
          const p = playerMap.get(uid);
          const stillSilent =
            p &&
            !p.paused &&
            !p.eliminated &&
            !p.extracted &&
            !p.captured &&
            p.lastSeenAt != null &&
            p.lastSeenAt <= u.lastSeenAt;
          if (stillSilent) {
            next[uid] = u;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
    s.on('game:error', ({ message }) => setError(message || 'Erreur serveur.'));
    s.on('connect_error', () => {
      setSocketReady(false);
      setError('Session expirée ou connexion impossible. Recharge la page.');
    });
    s.on('game:deleted', () => onLeaveRef.current?.());
    s.on('help:raised', (payload) => {
      buzz('help');
      setHelpAlerts((prev) => [payload, ...prev.filter((a) => a.userId !== payload.userId)]);
    });
    s.on('player:techPause', () => {
      buzz('help');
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
    if (!game?.revealed) {
      setRawTraces([]);
      setTracesStatus('idle');
      return;
    }
    let cancelled = false;
    setTracesStatus('loading');
    fetch(`/api/games/${encodeURIComponent(gameId)}/traces`)
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d?.traces) throw new Error(d?.error || 'Tracés indisponibles');
        if (!cancelled) {
          setRawTraces(normalizeTraces(d));
          setTracesStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) setTracesStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, game?.revealed, tracesRetry]);

  const traces = useMemo(() => {
    const players = game?.players || [];
    return rawTraces.map((t) => {
      const idx = players.findIndex((p) => p.userId === t.userId);
      const p = idx >= 0 ? players[idx] : null;
      return {
        ...t,
        name: p ? (p.pseudo || `${p.firstName} ${p.lastName || ''}`.trim()) : t.userId,
        color: traceColor(Math.max(idx, 0)),
      };
    });
  }, [rawTraces, game?.players]);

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
    tracesStatus,
    retryTraces: () => setTracesRetry((n) => n + 1),
    now,
    gmPos,
    actions: {
      forcePing: (userId) => emit('gm:forcePing', userId ? { userId } : {}),
      shrinkZone: () => emit('gm:shrinkZone'),
      setZone: (zone) => emit('gm:setZone', { zone }),
      setReunionPoint: (point) => emit('game:setReunionPoint', { point }),
      setReunionHere: (lat, lng) => {
        const hasExplicit = lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
        const point = hasExplicit
          ? { lat: Number(lat), lng: Number(lng) }
          : gmPos && Number.isFinite(gmPos.lat) && Number.isFinite(gmPos.lng)
            ? gmPos
            : null;
        if (point) {
          emit('game:setReunionPoint', { point });
          return;
        }
        if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const nextPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              setGmPos(nextPos);
              emit('game:setReunionPoint', { point: nextPos });
            },
            () => setError('Position GPS du Game Master indisponible.'),
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
          );
        } else {
          setError('Position GPS du Game Master indisponible.');
        }
      },
      updateSettings: (settings, name) => emit('gm:updateSettings', { settings, name }),
      eliminatePlayer: (targetUserId) => emit('player:setEliminated', { targetUserId, eliminated: true }),
      reinstatePlayer: (targetUserId, gameRole) =>
        emit('gm:reinstatePlayer', gameRole ? { targetUserId, gameRole } : { targetUserId }),
      setPlayerRole: (targetUserId, gameRole) => emit('gm:setPlayerRole', { targetUserId, gameRole }),
      clearHelp: (targetUserId) => emit('player:help:clear', { targetUserId }),
      clearTechPause: (targetUserId) => emit('gm:clearTechPause', { targetUserId }),
      dismissUnreachable: (userId) =>
        setUnreachable((prev) => {
          const { [userId]: _removed, ...rest } = prev;
          return rest;
        }),
      announce: (title, body) => emit('gm:announce', { title, body }),
      startGame: () => emit('game:start'),
      startHuntNow: () => emit('gm:startHuntNow'),
      finishGame: () => emit('game:finish'),
      revealGame: () => emit('game:reveal'),
      pauseGame: () => emit('gm:pauseGame'),
      resumeGame: () => emit('gm:resumeGame'),
      liveTune: (patch = {}) => emit('gm:liveTune', patch),
      spawnBoost: (kind, lat, lng) => {
        if (!kind || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
        emit('gm:spawnBoost', { kind, lat: Number(lat), lng: Number(lng) });
      },
      delegateGm: (targetUserId) => emit('game:delegateGm', { targetUserId }),
      removePlayer: (targetUserId) => emit('game:removePlayer', { targetUserId }),
      deleteGame: async () => {
        try {
          const res = await fetch(`/api/games/${encodeURIComponent(gameId)}`, { method: 'DELETE' });
          if (!res.ok) {
            const d = await res.json().catch(() => null);
            setError(d?.error || 'Impossible de supprimer la partie.');
            return;
          }
          onLeaveRef.current?.();
        } catch {
          setError('Erreur réseau lors de la suppression.');
        }
      },
    },
  };
}
