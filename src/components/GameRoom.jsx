import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  LogOut,
  Play,
  Flag,
  Radio,
  Crosshair,
  Footprints,
  MapPin,
  Copy,
  Check,
  Users,
  Timer,
  Navigation,
  CircleDot,
  AlertTriangle,
  Trophy,
  Activity,
  Maximize2,
  X,
  Heart,
  Skull,
  ScanLine,
  LifeBuoy,
  BatteryLow,
  Radar,
  Mic,
  MicOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { useRtcStar } from '../hooks/useRtcStar.js';
import ConfirmButton from './ConfirmButton.jsx';
import GameMap from './GameMap.jsx';
import SettingsPanel, { FeedbackToggle } from './SettingsPanel.jsx';
import EndStats, { normalizeTraces, traceColor } from './EndStats.jsx';
import { ScanButton } from './QrScanner.jsx';
import { buzz, unlockAudio } from '../feedback.js';
import { useAlerts } from './AlertProvider.jsx';

// Doit rester aligné sur MIN_PLAYERS de server/rules.js : le serveur refuse de toute façon,
// le bouton est grisé avant pour que l'organisateur comprenne pourquoi.
const MIN_PLAYERS = 3;

const ELIMINATION_TEXT = {
  capture: 'Tu as été attrapé',
  zone: 'Tu es sorti de la zone trop de fois',
  organizer: 'L’organisateur t’a éliminé',
};

// Durées des paliers de sortie de zone, en secondes (repli si le serveur n'envoie pas durationMs)
const ZONE_TIER_SECONDS = { 1: 45, 2: 30, 3: 20 };

const ZONE_TIER_STYLE = {
  1: { box: 'bg-amber-500/20 border-amber-500 text-amber-100', chrono: 'text-amber-300', bar: 'bg-amber-400' },
  2: { box: 'bg-orange-500/25 border-orange-500 text-orange-100', chrono: 'text-orange-300', bar: 'bg-orange-400' },
  3: { box: 'bg-danger/30 border-danger text-ink animate-pulse', chrono: 'text-danger', bar: 'bg-danger' },
};

// Alerte de proximité du chassé : le serveur ne donne qu'un palier (m), jamais la distance ni la direction
const PROXIMITY_RANK = { 25: 1, 10: 2, 5: 3, 2: 4 };
const PROXIMITY_HYSTERESIS_MS = 2000;
const PROXIMITY_BUZZ = { 10: 'zone-1', 5: 'zone-2', 2: 'zone-3' };
const PROXIMITY_STYLE = {
  25: { box: 'bg-violet/10 border-violet/50 text-ink', icon: 'text-violet', text: 'Quelqu’un rôde dans le secteur' },
  10: { box: 'bg-orange-500/20 border-orange-500 text-orange-100', icon: 'text-orange-300', text: 'Un chasseur à moins de 10 m' },
  5: { box: 'bg-danger/25 border-danger text-ink', icon: 'text-danger', text: 'Il est à moins de 5 m' },
  2: { box: 'bg-danger/40 border-danger text-ink animate-pulse', icon: 'text-danger', text: 'IL EST SUR TOI' },
};

const ZONE_TIER_COPY = {
  1: { title: 'HORS ZONE', text: 'Reviens dans le cercle avant la fin du décompte, sinon tu perds une vie.' },
  2: { title: 'VIE PERDUE', text: 'Un joker est brûlé. Reviens vite dans la zone.' },
  3: { title: 'DERNIER SURSIS', text: 'Tu n’es pas éliminé : rentre dans la zone avant la fin du décompte, sinon c’est fini.' },
};

const HELP_REASON_LABEL = { battery: 'batterie faible', other: 'besoin d’aide' };

// Durée écoulée lisible : « 12 s », « 3 min », « 1 h 05 »
function formatAgo(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

function formatClock(ts) {
  return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function formatDistance(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
}

// Distance en mètres entre deux positions { lat, lng }
function distanceBetween(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

// Au-delà de ce silence, la liste des joueurs affiche « dernier signal il y a X »
const SILENT_AFTER_MS = 15_000;

function formatCountdown(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function GameRoom({ gameId, user, onLeave, onBecomeGm }) {
  const [socket, setSocket] = useState(null);
  const [game, setGame] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [gpsStatus, setGpsStatus] = useState('idle');
  const [simMode, setSimMode] = useState(false);
  const [pickMode, setPickMode] = useState(null); // 'zone' | 'reunion' | null
  const [zoneRadius, setZoneRadius] = useState(300);
  const [overlay, setOverlay] = useState(null); // { type: 'eliminated' | 'extracted', reason, by }
  const [notice, setNotice] = useState(null); // { tone, text }
  const [captureInput, setCaptureInput] = useState('');
  const gameLoadedRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [lifeHitAt, setLifeHitAt] = useState(0);
  const [damageFlash, setDamageFlash] = useState(false);
  const [hudShake, setHudShake] = useState(false);
  const [zoneEvt, setZoneEvt] = useState(null); // { tier, deadlineAt, durationMs, frozen, active }
  const [tierFlash, setTierFlash] = useState(null); // { tier, lives }
  const [selfTrace, setSelfTrace] = useState([]); // [[lat, lng], ...]
  const [helpLocal, setHelpLocal] = useState(null); // null = on suit le serveur
  const [helpDialog, setHelpDialog] = useState(false);
  const [unreachable, setUnreachable] = useState({}); // userId -> { firstName, lat, lng, lastSeenAt } (organisateur)
  const [orgPos, setOrgPos] = useState(null); // position locale de l'organisateur qui ne joue pas
  const [batteryAlert, setBatteryAlert] = useState(null); // pourcentage, ou null
  const [tracesStatus, setTracesStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'
  const [traces, setTraces] = useState([]); // [{ userId, points }]
  const [tracesRetry, setTracesRetry] = useState(0);
  const [hiddenTraces, setHiddenTraces] = useState(() => new Set());
  const [shownBand, setShownBand] = useState(null); // palier de proximité affiché (avec hystérésis)
  const shownBandRef = useRef(null);
  const bandTimerRef = useRef(null);
  const lastZoneTierRef = useRef(0);
  const zoneActiveRef = useRef(false);
  const tracesRequestedRef = useRef(-1);

  const [delegateTarget, setDelegateTarget] = useState(null);
  const { enqueueAlert, bindSocket } = useAlerts();
  const rtc = useRtcStar({
    socket,
    gameId,
    userId: user.id,
    gmUserId: game?.gmUserId || null,
    isGm: false,
  });
  const isOrganizer = Boolean(game?.canManage);
  const meInGame = game?.players?.find((p) => p.userId === user.id);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Le navigateur n'autorise le son qu'après un geste : on débloque au premier contact.
  useEffect(() => {
    const events = ['pointerdown', 'touchstart', 'keydown'];
    const unlock = () => {
      unlockAudio();
      events.forEach((e) => window.removeEventListener(e, unlock));
    };
    events.forEach((e) => window.addEventListener(e, unlock));
    return () => events.forEach((e) => window.removeEventListener(e, unlock));
  }, []);

  useEffect(() => {
    const s = io({ transports: ['websocket', 'polling'] });
    let deletedTimer = null;
    setSocket(s);
    bindSocket(s, gameId);
    s.on('alert:push', (alert) => enqueueAlert(alert));

    s.on('connect', () => {
      // Un événement de zone reçu avant la coupure est périmé : à la reconnexion, l'état de partie fait foi
      setZoneEvt(null);
      s.emit('game:join', { gameId });
    });

    s.on('game:state', (state) => {
      if (state.gmUserId && state.gmUserId === user.id) {
        onBecomeGm?.();
        return;
      }
      if (!gameLoadedRef.current) {
        // Premier état (ou reconnexion) : on part du palier déjà atteint, sans rejouer l'animation
        const me = state.players?.find((p) => p.userId === user.id);
        lastZoneTierRef.current = Math.max(lastZoneTierRef.current, me?.zoneTier || 0);
      }
      gameLoadedRef.current = true;
      setGame(state);
      if (state.zone?.radiusMeters) {
        setZoneRadius(state.zone.radiusMeters);
      }
      setError('');
    });

    s.on('connect_error', () => {
      setError('Session expirée ou connexion impossible. Rechargez la page.');
    });

    // Le serveur a bien retiré le joueur : on referme la vue, sans réémettre game:join.
    s.on('game:left', () => {
      onLeave();
    });

    s.on('game:error', (payload) => {
      const text = payload.message || 'Erreur de connexion à la partie.';
      if (gameLoadedRef.current) setNotice({ tone: 'error', text });
      else setError(text);
    });

    s.on('player:eliminated', (payload) => setOverlay({ type: 'eliminated', ...payload }));
    s.on('player:extracted', () => setOverlay({ type: 'extracted' }));
    s.on('zone:tier', ({ tier, deadlineAt, lives, durationMs, frozen }) => {
      const prevTier = lastZoneTierRef.current;
      const wasActive = zoneActiveRef.current;
      lastZoneTierRef.current = Math.max(prevTier, tier);
      zoneActiveRef.current = true;
      setZoneEvt({ tier, deadlineAt, durationMs, frozen: Boolean(frozen), active: true });
      // Un renvoi du même palier (position gelée, reprise) ne doit pas faire vibrer à nouveau
      if (tier > prevTier || !wasActive) buzz(`zone-${tier}`);
      if (tier > prevTier && prevTier > 0) {
        setTierFlash({ tier, lives });
        if (tier === 2) setLifeHitAt(Date.now());
      }
    });
    s.on('zone:safe', ({ tier }) => {
      zoneActiveRef.current = false;
      setZoneEvt((prev) => ({
        tier: Math.max(prev?.tier || 0, tier || 0),
        deadlineAt: null,
        durationMs: prev?.durationMs,
        frozen: false,
        active: false,
      }));
      setNotice({ tone: 'info', text: 'Tu es de retour dans la zone. Le palier atteint reste acquis.' });
    });
    s.on('trace:self', ({ points }) => {
      setSelfTrace(
        Array.isArray(points)
          ? points.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng)).map((p) => [p.lat, p.lng])
          : []
      );
    });
    s.on('trace:point', ({ lat, lng }) => {
      if (Number.isFinite(lat) && Number.isFinite(lng)) setSelfTrace((prev) => [...prev, [lat, lng]]);
    });
    s.on('help:raised', ({ firstName, reason }) => {
      buzz('help');
      setNotice({ tone: 'error', text: `${firstName} demande de l’aide (${HELP_REASON_LABEL[reason] || HELP_REASON_LABEL.other}).` });
    });
    s.on('help:notice', ({ firstName }) => {
      setNotice({ tone: 'warn', text: `${firstName} a demandé de l’aide.` });
    });
    s.on('player:unreachable', ({ userId, firstName, lastSeenAt, lat, lng }) => {
      if (userId) setUnreachable((prev) => ({ ...prev, [userId]: { firstName, lat, lng, lastSeenAt } }));
      setNotice({ tone: 'warn', text: `${firstName} est injoignable : plus de position depuis un moment.` });
    });
    s.on('game:revealed', () => {
      setNotice({ tone: 'info', text: 'Les statistiques et les parcours sont révélés !' });
    });
    s.on('game:deleted', (payload) => {
      if (payload?.gameId && payload.gameId !== gameId) return;
      setNotice({ tone: 'warn', text: 'L’organisateur a supprimé cette partie' });
      deletedTimer = setTimeout(() => onLeave(), 2500);
    });
    s.on('game:phase', ({ phase }) => {
      if (phase === 'hunt') setNotice({ tone: 'info', text: 'La chasse commence !' });
      if (phase === 'extraction') setNotice({ tone: 'info', text: 'Le point d’extraction est apparu !' });
    });

    return () => {
      clearTimeout(deletedTimer);
      s.disconnect();
    };
  }, [gameId, user.id]);

  useEffect(() => {
    if (!socket || !meInGame || simMode) return;
    if (!('geolocation' in navigator)) {
      setGpsStatus('denied');
      return;
    }

    setGpsStatus('active');
    let lastEmitAt = 0;
    const emitFix = (pos) => {
      lastEmitAt = Date.now();
      socket.emit('player:position', {
        gameId,
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      });
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('active');
        emitFix(pos);
      },
      () => {
        setGpsStatus('denied');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    // watchPosition se tait quand on ne bouge pas : sans émission régulière, le serveur
    // ne peut pas mesurer le temps d'immobilité. On redemande une position fraîche toutes les 5 s.
    const tickId = setInterval(() => {
      if (Date.now() - lastEmitAt < 2500) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsStatus('active');
          emitFix(pos);
        },
        (err) => {
          // Un délai dépassé ponctuel n'est pas un refus : on ne signale que la permission retirée
          if (err.code === err.PERMISSION_DENIED) setGpsStatus('denied');
        },
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 10000 }
      );
    }, 5000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(tickId);
    };
  }, [socket, gameId, Boolean(meInGame), simMode]);

  // Organisateur qui ne joue pas : sa position reste locale (elle ne sert qu'à mesurer la distance aux alertes)
  const watchOrgPos = isOrganizer && !meInGame && game?.status === 'running';
  useEffect(() => {
    if (!watchOrgPos || !('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => setOrgPos({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => setOrgPos(null),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [watchOrgPos]);

  // Alertes en cours : détresses (position de l'appel) et joueurs injoignables (dernière position connue)
  const viewerPos = meInGame?.livePos || orgPos;
  const helpAlerts = useMemo(() => {
    if (!isOrganizer || !game?.players) return [];
    const list = [];
    for (const p of game.players) {
      let alert = null;
      if (p.help) {
        const lat = p.help.lat ?? p.livePos?.lat ?? null;
        const lng = p.help.lng ?? p.livePos?.lng ?? null;
        alert = { kind: 'help', reason: p.help.reason, at: p.help.at, lat, lng };
      } else {
        const u = unreachable[p.userId];
        const stillSilent = u && p.lastSeenAt != null && p.lastSeenAt <= u.lastSeenAt;
        if (stillSilent && !p.paused && !p.eliminated && !p.extracted && !p.captured) {
          alert = {
            kind: 'unreachable',
            reason: null,
            at: u.lastSeenAt,
            lat: u.lat ?? p.livePos?.lat ?? null,
            lng: u.lng ?? p.livePos?.lng ?? null,
          };
        }
      }
      if (!alert) continue;
      const hasPos = Number.isFinite(alert.lat) && Number.isFinite(alert.lng);
      list.push({
        ...alert,
        userId: p.userId,
        firstName: p.firstName,
        lat: hasPos ? alert.lat : null,
        lng: hasPos ? alert.lng : null,
        distanceMeters: hasPos && viewerPos ? distanceBetween(viewerPos, alert) : null,
      });
    }
    return list.sort((a, b) => a.at - b.at);
  }, [game?.players, isOrganizer, unreachable, viewerPos?.lat, viewerPos?.lng]);

  const joinUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?join=${gameId}`;
  }, [gameId]);

  function handleCopyLink() {
    navigator.clipboard?.writeText(joinUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(id);
  }, [notice]);

  // Proximité : uniquement pour un chassé encore en jeu ; absent ou invalide = silence
  const rawBand =
    game?.status === 'running' &&
    meInGame &&
    meInGame.gameRole === 'hunted' &&
    !meInGame.eliminated &&
    !meInGame.extracted &&
    !meInGame.captured &&
    PROXIMITY_RANK[game.proximityBand]
      ? game.proximityBand
      : null;
  useEffect(() => {
    clearTimeout(bandTimerRef.current);
    const shownRank = PROXIMITY_RANK[shownBandRef.current] || 0;
    const rank = PROXIMITY_RANK[rawBand] || 0;
    if (rank >= shownRank) {
      // Palier identique ou resserré : on affiche tout de suite, et on ne vibre que si ça se resserre
      if (rank > shownRank) {
        const type = PROXIMITY_BUZZ[rawBand];
        if (type) buzz(type);
      }
      shownBandRef.current = rawBand;
      setShownBand(rawBand);
    } else if (rawBand === null && !(game?.status === 'running' && meInGame)) {
      // Plus en jeu : pas de rémanence
      shownBandRef.current = null;
      setShownBand(null);
    } else {
      // Palier élargi : on garde le bandeau un instant pour éviter le clignotement autour d'un seuil
      bandTimerRef.current = setTimeout(() => {
        shownBandRef.current = rawBand;
        setShownBand(rawBand);
      }, PROXIMITY_HYSTERESIS_MS);
    }
    return () => clearTimeout(bandTimerRef.current);
  }, [rawBand]);

  // Effets visuels de perte de vie (flash rouge + tremblement du HUD)
  useEffect(() => {
    if (!lifeHitAt) return;
    setDamageFlash(true);
    setHudShake(true);
    const flashId = setTimeout(() => setDamageFlash(false), 750);
    const shakeId = setTimeout(() => setHudShake(false), 450);
    return () => {
      clearTimeout(flashId);
      clearTimeout(shakeId);
    };
  }, [lifeHitAt]);

  // Animation plein écran d'un changement de palier : se ferme seule
  useEffect(() => {
    if (!tierFlash) return;
    const id = setTimeout(() => setTierFlash(null), 4500);
    return () => clearTimeout(id);
  }, [tierFlash]);

  // Détresse : on repasse sur l'état serveur dès qu'il a rattrapé l'action locale
  const serverHelp = Boolean(meInGame?.help);
  useEffect(() => {
    setHelpLocal(null);
  }, [serverHelp]);
  const helpSent = helpLocal ?? serverHelp;

  // Batterie faible : l'API n'existe que sur Chrome/Android. Ailleurs on se tait.
  const batteryWatch = Boolean(meInGame) && game?.status === 'running';
  useEffect(() => {
    if (!batteryWatch || typeof navigator.getBattery !== 'function') return;
    let battery = null;
    let cancelled = false;
    const asked = new Set();
    const check = () => {
      if (!battery || battery.charging) return;
      const pct = Math.round(battery.level * 100);
      const threshold = pct <= 10 ? 10 : pct <= 20 ? 20 : null;
      if (!threshold || asked.has(threshold)) return;
      asked.add(threshold);
      if (threshold === 10) asked.add(20);
      setBatteryAlert(pct);
    };
    navigator
      .getBattery()
      .then((b) => {
        if (cancelled) return;
        battery = b;
        b.addEventListener('levelchange', check);
        b.addEventListener('chargingchange', check);
        check();
      })
      .catch(() => {
        // API refusée par le navigateur : pas d'alerte batterie, rien d'autre à faire
      });
    return () => {
      cancelled = true;
      if (battery) {
        battery.removeEventListener('levelchange', check);
        battery.removeEventListener('chargingchange', check);
      }
    };
  }, [batteryWatch]);

  // Tracés de tous les joueurs : un seul GET, une fois la partie révélée
  const isRevealed = Boolean(game?.revealed);
  useEffect(() => {
    if (!isRevealed || tracesRequestedRef.current === tracesRetry) return;
    tracesRequestedRef.current = tracesRetry;
    setTracesStatus('loading');
    fetch(`/api/games/${gameId}/traces`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Tracés indisponibles');
        setTraces(normalizeTraces(data));
        setTracesStatus('ready');
      })
      .catch(() => setTracesStatus('error'));
  }, [isRevealed, gameId, tracesRetry]);

  const playersSig = game?.players?.map((p) => `${p.userId}${p.firstName}${p.lastName}`).join('|');
  const mapTraces = useMemo(() => {
    if (!isRevealed || tracesStatus !== 'ready' || !game) return null;
    return traces
      .filter((t) => !hiddenTraces.has(t.userId))
      .map((t) => {
        const idx = game.players.findIndex((p) => p.userId === t.userId);
        const p = game.players[idx];
        return { ...t, color: traceColor(Math.max(idx, 0)), name: p ? `${p.firstName} ${p.lastName}` : '?' };
      });
  }, [isRevealed, tracesStatus, traces, hiddenTraces, playersSig]);

  const mapPoints = useMemo(() => {
    if (!game) return [];
    const tol = game.settings?.pointToleranceMeters;
    const pts = [];
    if (game.rallyPoint) pts.push({ ...game.rallyPoint, emoji: '🚩', color: '#00e5ff', label: 'Point de ralliement des chasseurs', toleranceMeters: tol });
    if (game.extraction) pts.push({ ...game.extraction, emoji: '🚁', color: '#f59e0b', label: 'Point d’extraction', toleranceMeters: tol });
    const reunion = game.reunionPoint || game.manualReunionPoint;
    if (reunion) pts.push({ ...reunion, emoji: '🤝', color: '#a855f7', label: 'Point de retrouvailles', toleranceMeters: game.reunionPoint ? tol : 0 });
    return pts;
  }, [game]);

  function sendHelp(reason) {
    socket?.emit('player:help', { gameId, reason });
    setHelpLocal(true);
    setHelpDialog(false);
    setBatteryAlert(null);
    buzz('help');
  }

  // Seul l'organisateur lève une alerte : le serveur ignore targetUserId venant d'un autre
  function clearHelp(targetUserId) {
    socket?.emit('player:help:clear', { gameId, targetUserId });
  }

  function dismissUnreachable(userId) {
    setUnreachable((prev) => {
      const { [userId]: _removed, ...rest } = prev;
      return rest;
    });
  }

  function updateSettings(patch) {
    socket?.emit('game:updateSettings', { gameId, settings: patch });
  }

  function handleSetZone(zone, pendingRadius) {
    if (zone) socket?.emit('game:setZone', { gameId, zone });
    else if (pendingRadius) setZoneRadius(pendingRadius);
  }

  async function submitCapture(e, scanned) {
    e?.preventDefault();
    const code = (scanned || captureInput).trim().toUpperCase();
    if (!code) return;
    try {
      const res = await fetch('/api/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, gameId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Code refusé');
      setNotice({ tone: 'info', text: `Capture validée : ${data.capturedName} est éliminé !` });
      setCaptureInput('');
    } catch (err) {
      setNotice({ tone: 'error', text: err.message });
    }
  }

  function handleMapClick(lat, lng) {
    if (pickMode === 'zone' && isOrganizer && socket) {
      socket.emit('game:setZone', {
        gameId,
        zone: { centerLat: lat, centerLng: lng, radiusMeters: Number(game?.zone?.radiusMeters || zoneRadius) },
      });
      setPickMode(null);
      return;
    }
    if (pickMode === 'reunion' && isOrganizer && socket) {
      socket.emit('game:setReunionPoint', { gameId, point: { lat, lng } });
      setPickMode(null);
      return;
    }
    if (simMode && socket && meInGame) {
      socket.emit('player:position', {
        gameId,
        lat,
        lng,
        accuracy: 5,
      });
    }
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-danger text-sm">{error}</p>
        <button
          onClick={onLeave}
          className="btn-cyber btn-ghost min-h-[44px] px-4 text-sm"
        >
          Retour
        </button>
      </div>
    );
  }

  if (!game) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted font-tech text-sm">
        Connexion à la partie {gameId}...
      </div>
    );
  }

  const hunters = game.players.filter((p) => p.gameRole === 'hunter');
  const hunted = game.players.filter((p) => p.gameRole === 'hunted');
  const connectedCount = game.players.filter((p) => p.connected).length;
  const remainingPingMs = game.nextPingAt ? Math.max(0, game.nextPingAt - now) : 0;
  const remainingGameMs = game.endsAt ? Math.max(0, game.endsAt - now) : 0;

  const nearestHunted = hunted
    .filter((p) => !p.captured && p.distanceFromViewerMeters != null)
    .sort((a, b) => a.distanceFromViewerMeters - b.distanceFromViewerMeters)[0];

  const myRole = meInGame?.gameRole || null;
  const iAmIn = meInGame && !meInGame.eliminated && !meInGame.extracted;
  const isRally = game.phase === 'rally';
  const rallyRemainingMs = game.huntStartsAt ? Math.max(0, game.huntStartsAt - now) : 0;
  const zoneNow = game.zoneNow;
  const zoneChangeMs = zoneNow?.nextChangeAt ? Math.max(0, zoneNow.nextChangeAt - now) : 0;
  const extractionInMs = game.extractionAppearsAt ? Math.max(0, game.extractionAppearsAt - now) : 0;
  const winnerLabel =
    game.winner === 'hunters' ? 'Victoire des chasseurs !' : game.winner === 'hunted' ? 'Victoire des chassés !' : 'Aucun gagnant';

  // Palier de sortie de zone : l'événement serveur prime, l'état de partie sert à la reconnexion
  const myTier = Math.max(zoneEvt?.tier || 0, meInGame?.zoneTier || 0);
  const zoneActive = zoneEvt ? zoneEvt.active : Boolean(meInGame?.zoneDeadlineAt);
  const zoneDeadlineAt = zoneEvt ? zoneEvt.deadlineAt : meInGame?.zoneDeadlineAt;
  const zoneFrozen = Boolean(zoneEvt?.frozen) && zoneActive;
  const zoneRemainingMs = zoneDeadlineAt ? Math.max(0, zoneDeadlineAt - now) : 0;
  const zoneDurationMs = zoneEvt?.durationMs || (ZONE_TIER_SECONDS[myTier] || 45) * 1000;
  const showZoneBanner = game.status === 'running' && iAmIn && myTier > 0;
  const tierStyle = ZONE_TIER_STYLE[myTier] || ZONE_TIER_STYLE[1];
  const tierCopy = ZONE_TIER_COPY[myTier] || ZONE_TIER_COPY[1];

  // Regroupement et révélation (§7 du contrat)
  const inReunion = game.status === 'finished' && !game.revealed;
  const missingAtReunion = game.reunionPoint ? game.players.filter((p) => p.connected && !p.atReunion) : [];
  const canReveal =
    isOrganizer && inReunion && (!meInGame || !game.reunionPoint || Boolean(meInGame.atReunion));
  const coloredPlayers = game.players.map((p, i) => ({ ...p, color: traceColor(i) }));
  const canAskHelp = Boolean(meInGame) && (game.status === 'running' || inReunion);
  const selfColor = myRole === 'hunted' ? '#ff2a5f' : '#00e5ff';

  const outcomeOf = (p) => {
    if (p.gameRole === 'hunted') {
      if (p.extracted) return 'Extrait (gagnant)';
      if (p.captured) return `Attrapé${p.capturedByName ? ` par ${p.capturedByName}` : ''}`;
      if (p.eliminated) return p.eliminationReason === 'zone' ? 'Éliminé (zone)' : 'Éliminé';
      return 'Non extrait';
    }
    if (p.eliminated) return p.eliminationReason === 'zone' ? 'Éliminé (zone)' : 'Éliminé';
    return 'En jeu';
  };

  const roleThemeClass =
    game.status === 'running' && myRole === 'hunter'
      ? 'theme-hunter'
      : game.status === 'running' && myRole === 'hunted'
        ? 'theme-hunted'
        : '';

  return (
    <div className={`min-h-screen max-w-4xl mx-auto px-3 py-4 flex flex-col gap-4 ${roleThemeClass}`}>
      <header className="panel flex items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            onClick={onLeave}
            className="btn-cyber btn-ghost shrink-0 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
            title="Retour au tableau de bord"
            aria-label="Retour au tableau de bord"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-sm font-semibold text-ink">
                {game.name}
              </h1>
              <span className="badge badge-cyan font-tech shrink-0">
                {game.id}
              </span>
            </div>
            <p className="text-[11px] text-muted">
              {hunters.length} chasseur(s) • {hunted.length} chassé(s)
              {game.zone ? ` • Zone ${game.zone.radiusMeters} m` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {meInGame && (
            <button
              type="button"
              disabled={!isOrganizer}
              onClick={() => {
                if (!isOrganizer) return;
                setPickMode(null);
                setSimMode((v) => !v);
              }}
              className={`badge min-h-[32px] cursor-pointer ${
                simMode
                  ? 'badge-violet'
                  : gpsStatus === 'active'
                    ? 'badge-cyan'
                    : 'badge-danger'
              }`}
              title={isOrganizer ? 'Activer le mode simulation GPS' : 'État du GPS'}
            >
              <Navigation className="w-3 h-3" />
              {simMode
                ? 'Simu GPS'
                : gpsStatus === 'active'
                  ? 'GPS OK'
                  : 'GPS inactif'}
            </button>
          )}
        </div>
      </header>

      {game.status === 'running' && myRole && (
        <div
          className={`rounded-2xl px-4 py-3 flex items-center justify-between gap-3 ${
            myRole === 'hunted' ? 'role-banner-hunted' : 'role-banner-hunter'
          }`}
        >
          <div>
            <p className="font-display text-sm font-extrabold tracking-wider text-ink">
              {myRole === 'hunted' ? 'VOUS ÊTES CHASSÉ' : 'VOUS ÊTES CHASSEUR'}
            </p>
            <p className="text-xs text-ink/80">
              {myRole === 'hunted'
                ? 'Esquivez les chasseurs et rejoignez le point d’extraction.'
                : 'Traquez les cibles et scannez leur QR code.'}
            </p>
          </div>
          <span className={`badge ${myRole === 'hunted' ? 'badge-danger' : 'badge-cyan'}`}>
            {myRole === 'hunted' ? 'CHASSÉ' : 'CHASSEUR'}
          </span>
        </div>
      )}

      {/* Alerte de proximité (chassé) : intensité seule, aucune direction ni distance précise */}
      {shownBand && PROXIMITY_STYLE[shownBand] && (
        <>
          {shownBand === 2 && (
            <div className="pointer-events-none fixed inset-0 z-40 border-8 border-danger/70 animate-pulse" aria-hidden="true" />
          )}
          <div
            className={`sticky top-2 z-30 panel border px-4 py-3 flex items-center gap-3 animate-fade-in ${PROXIMITY_STYLE[shownBand].box}`}
            role="alert"
          >
            <Radar className={`w-5 h-5 shrink-0 ${PROXIMITY_STYLE[shownBand].icon}`} />
            <p className={`font-display font-bold ${shownBand === 2 ? 'text-lg' : 'text-sm'}`}>
              {PROXIMITY_STYLE[shownBand].text}
            </p>
          </div>
        </>
      )}

      {/* Alertes en cours : en tête pour l'organisateur */}
      {isOrganizer && helpAlerts.length > 0 && (
        <section className="panel border-danger p-3 space-y-2" role="alert" aria-label="Alertes en cours">
          <h2 className="font-display text-sm font-bold text-danger flex items-center gap-2">
            <LifeBuoy className="w-4 h-4" />
            {helpAlerts.length} alerte{helpAlerts.length > 1 ? 's' : ''} en cours
          </h2>
          {helpAlerts.map((a) => (
            <div
              key={a.userId}
              className="card-sub border border-danger/60 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  {a.firstName}
                  <span className="text-muted">
                    {' '}
                    •{' '}
                    {a.kind === 'help'
                      ? `demande de l’aide (${HELP_REASON_LABEL[a.reason] || HELP_REASON_LABEL.other})`
                      : 'injoignable'}
                  </span>
                </p>
                <p className="text-[11px] text-muted font-tech">
                  {a.kind === 'help' ? 'Depuis' : 'Dernier signal il y a'} {formatAgo(now - a.at)} ({formatClock(a.at)}) •{' '}
                  {a.lat == null
                    ? 'position inconnue'
                    : a.distanceMeters != null
                      ? `à ${formatDistance(a.distanceMeters)} de vous`
                      : 'distance inconnue (votre position n’est pas disponible)'}
                </p>
              </div>
              {a.kind === 'help' ? (
                <button
                  type="button"
                  onClick={() => clearHelp(a.userId)}
                  className="btn-cyber btn-danger shrink-0 min-h-[44px] px-3 text-xs"
                >
                  Lever l’alerte
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => dismissUnreachable(a.userId)}
                  className="btn-cyber btn-ghost shrink-0 min-h-[44px] px-3 text-xs"
                >
                  Masquer
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Alerte hors zone */}
      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm font-medium border animate-fade-in ${
            notice.tone === 'error'
              ? 'bg-danger/20 border-danger text-ink'
              : notice.tone === 'warn'
                ? 'bg-amber-500/20 border-amber-500 text-amber-100'
                : 'bg-cyan/10 border-cyan/50 text-ink'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Détresse envoyée : seul l'organisateur peut la lever */}
      {helpSent && canAskHelp && (
        <div className="bg-danger/20 border border-danger rounded-2xl px-4 py-3 space-y-1 text-ink">
          <p className="text-sm font-display font-bold flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-danger shrink-0" />
            L’organisateur est prévenu
          </p>
          <p className="text-xs">
            Il connaît ta position et va venir te chercher : reste où tu es. Tu es retiré du jeu le temps de
            l’intervention (plus de ping, plus de capture). Lui seul peut lever l’alerte.
          </p>
        </div>
      )}

      {/* Batterie faible (Chrome/Android uniquement) */}
      {batteryAlert != null && !helpSent && canAskHelp && (
        <div className="bg-amber-500/20 border border-amber-500 rounded-2xl px-4 py-3 text-amber-100 space-y-2">
          <p className="text-xs font-medium flex items-center gap-2">
            <BatteryLow className="w-5 h-5 shrink-0" />
            Batterie à {batteryAlert} %. Prévenir l’organisateur avant que le téléphone s’éteigne ?
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => sendHelp('battery')} className="btn-cyber btn-danger min-h-[44px] px-3 text-xs">
              Signaler ma batterie
            </button>
            <button type="button" onClick={() => setBatteryAlert(null)} className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs">
              Ignorer
            </button>
          </div>
        </div>
      )}

      {/* Palier de sortie de zone */}
      {showZoneBanner && (
        <div className={`rounded-2xl border-2 px-4 py-3.5 space-y-2 ${zoneActive ? tierStyle.box : 'bg-cyan/10 border-cyan/40 text-ink'}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display text-sm font-bold tracking-widest flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                {zoneActive ? tierCopy.title : 'DE RETOUR DANS LA ZONE'}
                <span className="badge badge-muted font-tech">Palier {myTier}/3</span>
              </p>
              <p className="text-xs mt-1">
                {zoneActive
                  ? zoneFrozen
                    ? 'Position perdue, décompte suspendu. Remets ton GPS en route et reviens dans la zone.'
                    : tierCopy.text
                  : `Le palier ${myTier} reste acquis. Une nouvelle sortie relance un décompte de ${Math.round(
                      (ZONE_TIER_SECONDS[myTier] || 45)
                    )} s.`}
              </p>
            </div>
            {zoneActive && !zoneFrozen && (
              <span className={`font-tech text-4xl font-black shrink-0 ${tierStyle.chrono}`}>
                {formatCountdown(zoneRemainingMs)}
              </span>
            )}
          </div>
          {zoneActive && !zoneFrozen && (
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full ${tierStyle.bar} transition-[width] duration-1000 ease-linear`}
                style={{ width: `${Math.min(100, (zoneRemainingMs / zoneDurationMs) * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Bandeau de phase */}
      {game.status === 'running' && isRally && (
        <div className="panel-cyan px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-sm text-ink">
            {myRole === 'hunter'
              ? `Ralliement : rejoins le point 🚩 avant le départ${meInGame?.atRally ? ' (tu y es ✓)' : ''}${game.rallyPoint?.distanceMeters != null ? ` • à ${game.rallyPoint.distanceMeters} m` : ''}.`
              : myRole === 'hunted'
                ? 'Les chasseurs se rassemblent : profites-en pour t’éloigner !'
                : 'Ralliement des chasseurs en cours.'}
          </p>
          <span className="font-tech text-xl font-bold text-cyan">{formatCountdown(rallyRemainingMs)}</span>
        </div>
      )}

      {game.status === 'running' && meInGame && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`badge ${myRole === 'hunter' ? 'badge-cyan' : 'badge-danger'}`}>
            {myRole === 'hunter' ? 'Tu es chasseur' : 'Tu es chassé'}
          </span>
          <span className="badge badge-muted inline-flex items-center gap-1">
            {[0, 1].map((i) => (
              <Heart key={i} className={`w-4 h-4 ${i < meInGame.lives ? 'heart text-danger fill-danger' : 'heart-lost text-muted'}`} />
            ))}
            <span className="ml-1 text-ink/80">Sorties de zone : {meInGame.outOfZoneCount}</span>
          </span>
          {zoneNow && (
            <span className="badge badge-violet font-tech">
              Zone Ø {Math.round(zoneNow.radiusMeters * 2)} m
              {zoneNow.nextChangeAt
                ? zoneNow.phase === 'shrink'
                  ? ` • rétrécit encore ${formatCountdown(zoneChangeMs)}`
                  : ` • rétrécit dans ${formatCountdown(zoneChangeMs)}`
                : ''}
            </span>
          )}
          {myRole === 'hunted' && iAmIn && game.extractionAppearsAt && (
            <span className="badge border border-amber-500/40 bg-amber-500/15 text-amber-200">
              {game.extraction
                ? `🚁 Extraction à ${game.extraction.distanceMeters ?? '?'} m`
                : `🚁 Extraction dans ${formatCountdown(extractionInMs)}`}
            </span>
          )}
        </div>
      )}

      {/* Capture : QR du chassé / validation par le chasseur */}
      {game.status === 'running' && myRole === 'hunted' && iAmIn && game.myCaptureCode && (
        <details className="panel p-4 group border-danger/40">
          <summary className="text-sm font-semibold text-danger cursor-pointer list-none flex items-center justify-between min-h-[44px]">
            <span>Mon QR de capture</span>
            <span className="text-[11px] text-muted font-normal">à montrer si un chasseur t’attrape</span>
          </summary>
          <div className="flex flex-col items-center gap-2 pt-4">
            <div className="panel-cyan p-3">
              <div className="bg-white p-3 rounded-xl">
                <QRCodeSVG value={`${window.location.origin}/?capture=${game.myCaptureCode}&game=${game.id}`} size={220} />
              </div>
              <p className="font-tech text-3xl font-bold tracking-[0.3em] text-cyan mt-3">{game.myCaptureCode}</p>
            </div>
          </div>
        </details>
      )}

      {game.status === 'running' && myRole === 'hunter' && iAmIn && !isRally && (
        <form onSubmit={submitCapture} className="panel-cyan p-3.5 space-y-2">
          <p className="text-xs text-ink flex items-center gap-1.5">
            <ScanLine className="w-4 h-4 text-cyan" />
            Capture : scanne le QR du chassé, ou tape son code.
          </p>
          <div className="flex gap-2">
            <input
              value={captureInput}
              onChange={(e) => setCaptureInput(e.target.value.toUpperCase())}
              placeholder="CODE"
              maxLength={6}
              className="neon-input flex-1 min-h-[44px] text-sm font-tech uppercase tracking-widest"
            />
            <button type="submit" className="btn-cyber btn-primary min-h-[44px] px-4 text-sm">
              Valider
            </button>
          </div>
          <ScanButton
            className="w-full"
            label="Scanner le QR du chassé"
            onResult={(r) => {
              if (r.type === 'join') setNotice({ tone: 'error', text: 'Ce QR est une invitation, pas le QR de capture d’un chassé.' });
              else submitCapture(null, r.code);
            }}
          />
        </form>
      )}

      {/* HUD Chrono + Prochain Ping + Distance cible */}
      {game.status === 'running' && (
        <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2.5 ${hudShake ? 'shake' : ''}`}>
          <div className={`hud-box ${game.isFinalSprint ? 'border-danger/60' : ''}`}>
            <p className="hud-label flex items-center gap-1.5">
              <Timer className="w-3 h-3" />
              Temps restant
            </p>
            <p className={`hud-val text-xl font-tech ${game.isFinalSprint ? 'text-danger glitch-text' : 'text-ink'}`}>
              {formatCountdown(remainingGameMs)}
            </p>
          </div>

          <div className={`hud-box ${game.isFinalSprint ? 'border-danger/60' : ''}`}>
            <p className="hud-label flex items-center gap-1.5">
              <Radio className="w-3 h-3" />
              Prochain ping
              {game.isFinalSprint && (
                <span className="badge badge-danger !py-0 !text-[9px]">1 min</span>
              )}
            </p>
            <p className={`hud-val text-xl font-tech ${game.isFinalSprint ? 'text-danger' : 'text-cyan'}`}>
              {formatCountdown(remainingPingMs)}
            </p>
          </div>

          <div className={`hud-box ${game.isFinalSprint ? 'border-danger/60' : ''}`}>
            <p className="hud-label">
              {meInGame?.gameRole === 'hunted'
                ? 'Distance parcourue'
                : 'Chassé le + proche'}
            </p>
            <p className="hud-val text-xl font-tech text-cyan">
              {meInGame?.gameRole === 'hunted'
                ? `${meInGame.distanceMeters || 0} m`
                : nearestHunted
                  ? `${nearestHunted.distanceFromViewerMeters} m`
                  : '--'}
            </p>
          </div>

          <div className={`hud-box ${game.isFinalSprint ? 'border-danger/60' : ''}`}>
            <p className="hud-label flex items-center gap-1.5">
              <Crosshair className="w-3 h-3" />
              Phase • chassés restants
            </p>
            <p className="hud-val text-xl font-tech text-ink">
              {isRally ? 'Ralliement' : 'Chasse'} • {hunted.filter((p) => !p.captured && !p.eliminated && !p.extracted).length}
            </p>
          </div>
        </div>
      )}

      {/* Contrôles Organisateur en cours de partie */}
      {isOrganizer && game.status === 'running' && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={() => socket?.emit('game:manualPing', { gameId })}
            className="btn-cyber btn-admin inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs"
          >
            <Radio className="w-3.5 h-3.5" />
            Ping maintenant
          </button>
          <ConfirmButton
            onConfirm={() => socket?.emit('game:finish', { gameId })}
            confirmLabel="Confirmer la fin ?"
            className="btn-cyber btn-ghost inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs border-danger/40 text-danger"
          >
            <Flag className="w-3.5 h-3.5" />
            Terminer la partie
          </ConfirmButton>
        </div>
      )}

      {/* Bilan de fin de partie */}
      {game.status === 'finished' && (
        <div className="panel-cyan p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-cyan/10 border border-cyan/30 text-cyan flex items-center justify-center">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                {winnerLabel}
              </h2>
              <p className="text-xs text-muted">{game.winReason}</p>
            </div>
          </div>

          {inReunion ? (
            <div className="space-y-3">
              {game.reunionPoint ? (
                <div className="card-sub px-3.5 py-3 space-y-2">
                  <p className="text-sm text-violet font-medium">
                    🤝 Rendez-vous au point de retrouvailles{game.reunionPoint.distanceMeters != null ? ` : à ${game.reunionPoint.distanceMeters} m` : ''}.
                  </p>
                  {missingAtReunion.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="hud-label">Pas encore arrivés ({missingAtReunion.length})</p>
                      <div className="flex flex-wrap gap-1.5">
                        {missingAtReunion.map((p) => (
                          <span key={p.userId} className="badge badge-muted">
                            {p.firstName} {p.lastName}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-cyan">Tout le monde est arrivé.</p>
                  )}
                  <p className="text-[11px] text-muted">
                    Les parcours et les statistiques seront dévoilés quand tout le monde sera là.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted">
                  Retrouvez-vous, puis l’organisateur dévoilera les parcours et les statistiques.
                </p>
              )}

              <div className="space-y-1.5">
                {game.players.map((p) => (
                  <div key={p.userId} className="flex items-center justify-between gap-2 text-xs text-ink">
                    <span className="font-medium">{p.firstName} {p.lastName}</span>
                    <span className="text-muted">{p.gameRole === 'hunter' ? 'Chasseur' : 'Chassé'} • {outcomeOf(p)}</span>
                  </div>
                ))}
              </div>

              {canReveal && (
                <button
                  type="button"
                  onClick={() => socket?.emit('game:reveal', { gameId })}
                  className="btn-cyber btn-admin w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 text-xs"
                >
                  <Activity className="w-3.5 h-3.5" />
                  Révéler les statistiques
                </button>
              )}
              {isOrganizer && meInGame && game.reunionPoint && !meInGame.atReunion && (
                <p className="text-[11px] text-muted">Rejoins toi aussi le point de retrouvailles pour pouvoir révéler.</p>
              )}
            </div>
          ) : (
            <EndStats
              players={coloredPlayers}
              outcomeOf={outcomeOf}
              tracesStatus={tracesStatus}
              hidden={hiddenTraces}
              onToggle={(id) =>
                setHiddenTraces((prev) => {
                  const next = new Set(prev);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onSolo={(id) => setHiddenTraces(new Set(game.players.filter((p) => p.userId !== id).map((p) => p.userId)))}
              onShowAll={() => setHiddenTraces(new Set())}
              onRetry={() => setTracesRetry((n) => n + 1)}
            />
          )}
        </div>
      )}

      {game.gmUserId && (
        <div className="panel p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-cyan" /> Radio Game Master
            </span>
            <div className="flex items-center gap-2">
              {!rtc.joined ? (
                <button type="button" onClick={rtc.joinRtc} className="btn-cyber btn-ghost px-3 min-h-9 text-xs">
                  Rejoindre audio
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onPointerDown={() => rtc.toggleMic(true)}
                    onPointerUp={() => rtc.toggleMic(false)}
                    onPointerCancel={() => rtc.toggleMic(false)}
                    className={`btn-cyber px-3 min-h-9 text-xs ${rtc.micOpen ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    {rtc.micOpen ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    Maintenir pour parler
                  </button>
                  <button
                    type="button"
                    onClick={() => rtc.toggleMic()}
                    className="btn-cyber btn-ghost px-2.5 min-h-9 text-xs"
                    title="Basculer mains libres"
                  >
                    {rtc.micOpen ? 'Couper' : 'Mains libres'}
                  </button>
                  <button
                    type="button"
                    onClick={() => rtc.toggleVideo()}
                    className={`btn-cyber px-2.5 min-h-9 text-xs ${rtc.videoOpen ? 'btn-danger' : 'btn-ghost'}`}
                  >
                    {rtc.videoOpen ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
            </div>
          </div>
          {rtc.rtcError && <p className="text-[11px] text-danger">{rtc.rtcError}</p>}
          {rtc.videoRequestPending && (
            <div className="flex items-center justify-between gap-2 text-xs bg-violet/15 border border-violet/40 rounded-xl px-3 py-2">
              <span>Le Game Master demande à voir ta caméra.</span>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => rtc.toggleVideo(true)} className="btn-cyber btn-primary px-2.5 min-h-8 text-[11px]">
                  Accepter
                </button>
                <button type="button" onClick={rtc.dismissVideoRequest} className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px]">
                  Refuser
                </button>
              </div>
            </div>
          )}
          {game.gmUserId && rtc.remoteStreams[game.gmUserId] && (
            <audio
              autoPlay
              ref={(el) => {
                if (el && rtc.remoteStreams[game.gmUserId] && el.srcObject !== rtc.remoteStreams[game.gmUserId]) {
                  el.srcObject = rtc.remoteStreams[game.gmUserId];
                }
              }}
            />
          )}
        </div>
      )}

      {/* Carte interactive */}
      <div className="space-y-2">

        <div className="h-[360px] sm:h-[420px]">
          <GameMap
            players={game.players}
            currentUserId={user.id}
            zone={game.zone}
            zoneNow={game.status === 'running' ? game.zoneNow : null}
            points={mapPoints}
            lastPingAt={game.lastPingAt}
            selfTrace={meInGame && !game.revealed ? selfTrace : null}
            selfColor={selfColor}
            traces={mapTraces}
            alerts={isOrganizer ? helpAlerts : null}
            onMapClick={pickMode || simMode ? handleMapClick : null}
          />
        </div>
        {simMode && (
          <p className="text-[11px] text-violet text-center">
            Mode simulation actif : cliquez sur la carte pour déplacer votre position GPS.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-muted pt-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan ring-2 ring-white/70 inline-block" />
            Votre position
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan inline-block" />
            Chasseurs (direct)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-danger inline-block" />
            Chassés (ping {Math.round(game.currentPingIntervalSeconds / 60)} min)
          </span>
        </div>
      </div>

      {game.status !== 'lobby' && meInGame && (
        <div className="max-w-sm">
          <FeedbackToggle />
        </div>
      )}

      {game.status === 'lobby' && (
          <SettingsPanel
            game={game}
            editable={isOrganizer}
            onUpdate={updateSettings}
            onSetZone={handleSetZone}
            pickMode={pickMode}
            setPickMode={(m) => {
              setSimMode(false);
              setPickMode(m);
            }}
          />
      )}

      {/* Stats en direct */}
      {game.status === 'running' && (
        <section className="panel p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan" />
            Statistiques en direct
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {hunted.map((p) => (
              <div
                key={p.userId}
                className="card-sub px-3 py-2.5 flex items-center justify-between"
              >
                <div>
                  <p className="text-xs font-medium text-ink">
                    {p.firstName} {p.lastName}
                  </p>
                  <p className="text-[11px] text-muted font-tech">
                    {p.captured
                      ? 'Capturé'
                      : p.distanceFromViewerMeters != null
                        ? `À ${p.distanceFromViewerMeters} m (dernier ping)`
                        : 'En attente de ping'}
                  </p>
                </div>
                {isOrganizer && (
                  <span className="text-[11px] font-tech badge badge-muted text-amber-300">
                    {p.nearMissCount ?? 0} frôlement(s)
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Lobby / Gestion des joueurs & QR Code */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className="md:col-span-2 panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan" />
              Joueurs ({game.players.length})
            </h2>
            {isOrganizer && game.status === 'lobby' && (
              <button
                onClick={() => socket?.emit('game:start', { gameId })}
                disabled={connectedCount < MIN_PLAYERS || connectedCount <= (game.huntedCount || 1)}
                title={
                  connectedCount < MIN_PLAYERS
                    ? `Il faut au moins ${MIN_PLAYERS} joueurs connectés (actuellement ${connectedCount})`
                    : `${game.huntedCount || 1} chassé(s) réglé(s) pour ${connectedCount} joueur(s) : réduis le nombre de chassés à ${Math.max(1, connectedCount - 1)} au plus`
                }
                className="btn-cyber btn-primary inline-flex items-center gap-1.5 min-h-[44px] px-3.5 text-xs disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5" />
                Lancer la chasse
              </button>
            )}
          </div>

          {game.status === 'lobby' && (
            <p className="text-[11px] text-muted card-sub px-3 py-2">
              {game.huntedCount || 1} chassé(s) tiré(s) au sort au lancement parmi les {connectedCount} joueur(s) connecté(s) ; tous les autres seront chasseurs.
            </p>
          )}

          {/* Quitter pour de bon, tant que la partie n'a pas démarré. Après le lancement,
              les rôles sont tirés : le serveur refuse, et le bouton disparaît. */}
          {meInGame && game.status === 'lobby' && (
            <div className="card-sub p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted">
                Tu ne pourras plus quitter une fois la partie lancée.
              </span>
              {confirmLeave ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setConfirmLeave(false)}
                    className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={() => {
                      setConfirmLeave(false);
                      socket?.emit('game:leave', { gameId });
                    }}
                    className="btn-cyber btn-danger min-h-[44px] px-3 text-xs"
                  >
                    Confirmer
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmLeave(true)}
                  className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Quitter la partie
                </button>
              )}
            </div>
          )}

          {!meInGame && isOrganizer && game.status === 'lobby' && (
            <div className="card-sub p-3 flex items-center justify-between gap-2">
              <span className="text-xs text-ink">
                Vous supervisez en tant qu’organisateur. Voulez-vous aussi jouer ?
              </span>
              <button
                onClick={() => updateSettings({ organizerPlays: true })}
                className="btn-cyber btn-primary min-h-[44px] px-3 text-xs"
              >
                Je joue
              </button>
            </div>
          )}

          <div className="space-y-2">
            {game.players.map((p) => {
              const isHunter = p.gameRole === 'hunter';
              // lastSeenAt n'existe que pour l'organisateur (absent s'il joue) : on se tait sinon
              const silentMs =
                game.status === 'running' && isOrganizer && p.lastSeenAt > 0 && !p.eliminated && !p.extracted && !p.captured && now - p.lastSeenAt >= SILENT_AFTER_MS
                  ? now - p.lastSeenAt
                  : null;
              return (
                <div
                  key={p.userId}
                  className="card-sub flex items-center justify-between px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        p.connected ? 'bg-cyan' : 'bg-muted/50'
                      }`}
                    />
                    <div>
                      <p className="text-xs font-medium text-ink">
                        {p.firstName} {p.lastName}
                        {p.userId === user.id && (
                          <span className="text-muted"> (Vous)</span>
                        )}
                      </p>
                      <p className="text-[11px] text-muted font-tech flex items-center gap-1">
                        {p.captured ? (
                          <span className="text-danger font-medium">
                            Capturé
                          </span>
                        ) : p.pingPos ? (
                          <>
                            <MapPin className="w-3 h-3" />
                            Ping{' '}
                            {new Date(p.pingPos.pingedAt).toLocaleTimeString(
                              'fr-FR',
                              { hour: '2-digit', minute: '2-digit' }
                            )}
                          </>
                        ) : p.livePos ? (
                          `GPS actif • ${p.distanceMeters || 0} m`
                        ) : (
                          'En attente GPS'
                        )}
                      </p>
                      {silentMs != null && (
                        <p className="text-[11px] text-amber-300 font-tech">
                          Dernier signal il y a {formatAgo(silentMs)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {game.status === 'lobby' ? (
                      <span className="inline-flex items-center gap-1 badge badge-muted">
                        Tirage au lancement
                      </span>
                    ) : (
                      <span
                        className={`badge ${isHunter ? 'badge-cyan' : 'badge-danger'}`}
                      >
                        {isHunter ? 'Chasseur' : 'Chassé'}
                      </span>
                    )}

                    {game.status === 'running' && p.zoneFrozen && (
                      <span className="badge badge-muted" title="Le décompte de sortie de zone est suspendu">
                        Décompte gelé
                      </span>
                    )}
                    {p.help && (
                      <span className="badge badge-danger inline-flex items-center gap-1">
                        <LifeBuoy className="w-3 h-3" />
                        Détresse
                      </span>
                    )}
                    {game.status === 'running' && (p.eliminated || p.extracted) && (
                      <span className="badge badge-muted">{outcomeOf(p)}</span>
                    )}
                    {game.status === 'running' && isOrganizer && !p.extracted && (
                      p.eliminated ? (
                        <button
                          type="button"
                          onClick={() =>
                            socket?.emit('player:setEliminated', {
                              gameId,
                              targetUserId: p.userId,
                              eliminated: false,
                            })
                          }
                          className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px]"
                        >
                          Remettre en jeu
                        </button>
                      ) : (
                        <ConfirmButton
                          onConfirm={() =>
                            socket?.emit('player:setEliminated', {
                              gameId,
                              targetUserId: p.userId,
                              eliminated: true,
                            })
                          }
                          confirmLabel="Confirmer ?"
                          className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px] text-danger border-danger/40"
                        >
                          Éliminer
                        </ConfirmButton>
                      )
                    )}
                    {isOrganizer && game.status === 'lobby' && p.userId !== user.id && !p.guest && (
                      <button
                        type="button"
                        onClick={() => setDelegateTarget(p)}
                        className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px] text-violet"
                        title="Transférer définitivement les droits de Game Master"
                      >
                        Déléguer GM
                      </button>
                    )}
                    {isOrganizer && game.status === 'lobby' && p.userId !== user.id && (
                      <button
                        type="button"
                        onClick={() => socket?.emit('game:removePlayer', { gameId, targetUserId: p.userId })}
                        className="p-2 rounded-lg text-muted hover:text-danger cursor-pointer"
                        title="Retirer de la partie"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel p-4 flex flex-col items-center justify-center text-center space-y-3">
          <p className="text-xs font-medium text-ink">
            Inviter des participants
          </p>
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            className="bg-white p-3 rounded-xl cursor-pointer"
            title="Afficher en grand"
          >
            <QRCodeSVG value={joinUrl} size={136} />
          </button>
          <p className="font-tech text-lg font-bold tracking-widest text-cyan">
            {game.id}
          </p>
          <button
            type="button"
            onClick={handleCopyLink}
            className="btn-cyber btn-ghost w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] text-xs px-3"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-cyan" />
                Lien copié !
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copier le lien d’invitation
              </>
            )}
          </button>
          {isOrganizer && (
            <button
              type="button"
              onClick={() => setShowInvite(true)}
              className="btn-cyber btn-admin w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] text-xs px-3"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Afficher le QR code en grand
            </button>
          )}
        </section>
      </div>

      {damageFlash && <div className="damage-flash" />}

      {canAskHelp && !helpSent && (
        <button
          type="button"
          onClick={() => setHelpDialog(true)}
          className="btn-cyber btn-danger fixed bottom-4 right-4 z-[1500] inline-flex items-center gap-2 min-h-[48px] px-4 text-xs shadow-lg"
          aria-label="Demander de l’aide"
        >
          <LifeBuoy className="w-4 h-4" />
          SOS
        </button>
      )}

      {helpDialog && (
        <div
          className="fixed inset-0 z-[2500] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4"
          onClick={() => setHelpDialog(false)}
        >
          <div className="panel p-5 space-y-3 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
              <LifeBuoy className="w-5 h-5 text-danger" />
              Demander de l’aide
            </h2>
            <p className="text-xs text-muted">
              L’organisateur recevra ta position exacte et viendra te chercher. Tu seras retiré du jeu le temps de
              l’intervention : plus de ping, plus de capture, plus de sortie de zone. Seul l’organisateur pourra lever l’alerte.
            </p>
            <button type="button" onClick={() => sendHelp('battery')} className="btn-cyber btn-danger w-full min-h-[48px] text-sm">
              Ma batterie lâche
            </button>
            <button type="button" onClick={() => sendHelp('other')} className="btn-cyber btn-danger w-full min-h-[48px] text-sm">
              Venez me chercher
            </button>
            <button type="button" onClick={() => setHelpDialog(false)} className="btn-cyber btn-ghost w-full min-h-[44px] text-xs">
              Annuler
            </button>
          </div>
        </div>
      )}

      {tierFlash && (
        <div className="fullscreen-event fs-danger" onClick={() => setTierFlash(null)}>
          <AlertTriangle className="w-24 h-24 text-danger pht-elim-icon" />
          <p className="mt-6 text-4xl font-display font-black tracking-widest text-danger pht-elim-title">
            <span className="glitch-text inline-block">
              {tierFlash.tier === 2 ? 'JOKER BRÛLÉ' : 'DERNIER SURSIS'}
            </span>
          </p>
          <p className="mt-3 text-ink max-w-xs">
            {tierFlash.tier === 2
              ? `Tu as perdu une vie${Number.isFinite(tierFlash.lives) ? ` : il t’en reste ${tierFlash.lives}` : ''}. Reviens dans la zone.`
              : 'Encore un joker de brûlé. Tu n’es pas éliminé : tu as un dernier sursis pour rentrer dans la zone.'}
          </p>
          <button
            type="button"
            onClick={() => setTierFlash(null)}
            className="btn-cyber btn-ghost mt-8 min-h-[44px] px-5 text-sm"
          >
            Compris
          </button>
        </div>
      )}

      {overlay && (
        <div className={`fullscreen-event ${overlay.type === 'eliminated' ? 'fs-danger' : 'fs-cyan'}`}>
          {overlay.type === 'eliminated' ? (
            <>
              <Skull className="w-24 h-24 text-danger pht-elim-icon" />
              <p className="mt-6 text-5xl font-display font-black tracking-widest text-danger pht-elim-title"><span className="glitch-text inline-block">ÉLIMINÉ</span></p>
              <p className="mt-3 text-ink">
                {ELIMINATION_TEXT[overlay.reason] || 'Tu es éliminé'}
                {overlay.by ? ` par ${overlay.by}` : ''}.
              </p>
              <p className="mt-6 text-sm text-violet max-w-xs">
                🤝 Rejoins le point de retrouvailles affiché sur la carte
                {game.reunionPoint?.distanceMeters != null ? ` (à ${game.reunionPoint.distanceMeters} m)` : ''}.
              </p>
            </>
          ) : (
            <>
              <Trophy className="w-24 h-24 text-cyan pht-elim-icon" />
              <p className="mt-6 text-5xl font-display font-black tracking-widest text-cyan pht-elim-title"><span className="glitch-text inline-block">EXTRAIT !</span></p>
              <p className="mt-3 text-ink">Tu as rejoint le point d’extraction : tu as gagné !</p>
            </>
          )}
          <button
            type="button"
            onClick={() => setOverlay(null)}
            className="btn-cyber btn-ghost mt-8 min-h-[44px] px-5 text-sm"
          >
            Voir la carte
          </button>
        </div>
      )}

      {showInvite && (
        <div
          className="fixed inset-0 z-[2000] bg-deep/95 backdrop-blur-md flex flex-col items-center justify-center px-4 py-8 text-center"
          onClick={() => setShowInvite(false)}
        >
          <button
            type="button"
            onClick={() => setShowInvite(false)}
            className="btn-cyber btn-ghost absolute top-4 right-4 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
          <p className="font-display text-lg font-semibold text-ink mb-1">{game.name}</p>
          <p className="text-sm text-muted mb-5">Scanne le QR code pour rejoindre la partie</p>
          <div className="bg-white p-4 rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <QRCodeSVG value={joinUrl} size={Math.min(360, typeof window !== 'undefined' ? window.innerWidth - 80 : 360)} />
          </div>
          <p className="text-sm text-muted mt-6">ou entre le code sur {typeof window !== 'undefined' ? window.location.host : ''}</p>
          <p className="font-tech text-5xl font-bold tracking-[0.3em] text-cyan mt-2">{game.id}</p>
        </div>
      )}

      {delegateTarget && (
        <div
          className="fixed inset-0 z-[2100] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4"
          onClick={() => setDelegateTarget(null)}
        >
          <div
            className="panel max-w-sm w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-bold text-ink">
              Déléguer le rôle de Game Master
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              Tu es sur le point de transférer la gestion complète de cette partie à{' '}
              <strong className="text-ink">
                {delegateTarget.pseudo || `${delegateTarget.firstName} ${delegateTarget.lastName}`.trim()}
              </strong>
              . Ce transfert est <strong className="text-danger">définitif et irréversible</strong>{'\u00a0'}: tu perdras immédiatement tes droits de gestion sans retour possible, et cette personne quittera la liste des joueurs pour piloter la partie.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setDelegateTarget(null)}
                className="btn-cyber btn-ghost px-4 min-h-10 text-xs"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  socket?.emit('game:delegateGm', { gameId, targetUserId: delegateTarget.userId });
                  setDelegateTarget(null);
                }}
                className="btn-cyber btn-danger px-4 min-h-10 text-xs"
              >
                Confirmer le transfert
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
