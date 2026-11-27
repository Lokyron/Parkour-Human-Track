import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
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
} from 'lucide-react';
import GameMap from './GameMap.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import { ScanButton } from './QrScanner.jsx';

const ELIMINATION_TEXT = {
  capture: 'Tu as été attrapé',
  zone: 'Tu es sorti de la zone trop de fois',
  organizer: 'L’organisateur t’a éliminé',
};

function formatCountdown(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function GameRoom({ gameId, user, onLeave }) {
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
  const [lifeHitAt, setLifeHitAt] = useState(0);
  const [damageFlash, setDamageFlash] = useState(false);
  const [hudShake, setHudShake] = useState(false);

  const isOrganizer = game?.organizerId === user.id;
  const meInGame = game?.players?.find((p) => p.userId === user.id);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const s = io({ transports: ['websocket', 'polling'] });
    setSocket(s);

    s.on('connect', () => {
      s.emit('game:join', { gameId });
    });

    s.on('game:state', (state) => {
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

    s.on('game:error', (payload) => {
      const text = payload.message || 'Erreur de connexion à la partie.';
      if (gameLoadedRef.current) setNotice({ tone: 'error', text });
      else setError(text);
    });

    s.on('player:eliminated', (payload) => setOverlay({ type: 'eliminated', ...payload }));
    s.on('player:extracted', () => setOverlay({ type: 'extracted' }));
    s.on('player:zone', ({ event, lives }) => {
      if (event === 'warning') {
        setNotice({ tone: 'warn', text: 'Alerte : tu es sorti de la zone ! Prochaine sortie = une vie en moins.' });
      } else if (event === 'life') {
        setLifeHitAt(Date.now());
        setNotice({ tone: 'error', text: `Vie perdue ! Il te reste ${lives} vie. Prochaine sortie = élimination.` });
      }
    });
    s.on('game:phase', ({ phase }) => {
      if (phase === 'hunt') setNotice({ tone: 'info', text: 'La chasse commence !' });
      if (phase === 'extraction') setNotice({ tone: 'info', text: 'Le point d’extraction est apparu !' });
    });

    return () => {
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
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('active');
        socket.emit('player:position', {
          gameId,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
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

    return () => navigator.geolocation.clearWatch(watchId);
  }, [socket, gameId, Boolean(meInGame), simMode]);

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

  return (
    <div className="min-h-screen max-w-4xl mx-auto px-3 py-4 flex flex-col gap-4">
      <header className="panel flex items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            onClick={onLeave}
            className="btn-cyber btn-ghost shrink-0 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
            title="Quitter"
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

      {meInGame?.outOfZone && game.status === 'running' && iAmIn && (
        <div className="bg-danger/20 border border-danger rounded-2xl px-4 py-3 flex items-center gap-3 text-ink">
          <AlertTriangle className="w-5 h-5 text-danger shrink-0" />
          <p className="text-xs font-medium">
            Hors zone ! Reviens dans le cercle vert. Sorties : {meInGame.outOfZoneCount} • Vies : {meInGame.lives}
          </p>
        </div>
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
          <button
            onClick={() => socket?.emit('game:finish', { gameId })}
            className="btn-cyber btn-ghost inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs"
          >
            <Flag className="w-3.5 h-3.5" />
            Terminer la partie
          </button>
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
              {game.reunionPoint && (
                <p className="text-xs text-violet mt-1">🤝 Tout le monde au point de retrouvailles{game.reunionPoint.distanceMeters != null ? ` (à ${game.reunionPoint.distanceMeters} m)` : ''}.</p>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-muted border-b border-violet/25">
                  <th className="py-2 pr-3">Joueur</th>
                  <th className="py-2 px-2">Rôle</th>
                  <th className="py-2 px-2">Distance</th>
                  <th className="py-2 px-2">Frôlements (&lt;{game.nearMissRadiusMeters}m)</th>
                  <th className="py-2 pl-2">Hors zone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet/15">
                {game.players.map((p) => (
                  <tr key={p.userId} className="text-ink">
                    <td className="py-2 pr-3 font-medium">
                      {p.firstName} {p.lastName}
                    </td>
                    <td className="py-2 px-2">
                      {p.gameRole === 'hunter' ? 'Chasseur' : 'Chassé'} • {outcomeOf(p)}
                    </td>
                    <td className="py-2 px-2 font-tech">{p.distanceMeters} m</td>
                    <td className="py-2 px-2 font-tech">{p.nearMissCount ?? 0}</td>
                    <td className="py-2 pl-2 font-tech">{p.outOfZoneCount ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
                disabled={connectedCount <= (game.huntedCount || 1)}
                title={`Il faut au moins ${(game.huntedCount || 1) + 1} joueurs connectés`}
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

                    {game.status === 'running' && (p.eliminated || p.extracted) && (
                      <span className="badge badge-muted">{outcomeOf(p)}</span>
                    )}
                    {game.status === 'running' && isOrganizer && !p.extracted && (
                      <button
                        type="button"
                        onClick={() =>
                          socket?.emit('player:setEliminated', {
                            gameId,
                            targetUserId: p.userId,
                            eliminated: !p.eliminated,
                          })
                        }
                        className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px]"
                      >
                        {p.eliminated ? 'Remettre en jeu' : 'Éliminer'}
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
    </div>
  );
}
