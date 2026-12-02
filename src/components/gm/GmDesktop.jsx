import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Eye,
  LifeBuoy,
  LocateFixed,
  MapPin,
  Megaphone,
  Monitor,
  Pause,
  Phone,
  Play,
  QrCode,
  Radar,
  RefreshCw,
  RotateCcw,
  Shrink,
  Smartphone,
  Sparkles,
  Square,
  Timer,
  Trophy,
  UserX,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import ConfirmButton from '../ConfirmButton.jsx';
import EndStats, { traceColor } from '../EndStats.jsx';
import GameMap from '../GameMap.jsx';
import SettingsPanel from '../SettingsPanel.jsx';
import {
  BOOST_GROUPS,
  BOOST_ITEMS,
  buildMapAlerts,
  buildMapPoints,
  formatAgo,
  formatCountdown,
  getActiveUnreachable,
  getBoostItem,
  getGameTimers,
  winnerLabelOf,
} from './useGmGame.js';

const CONSOLE_TAB_ORDER = ['pilot', 'settings', 'comms'];

export default function GmDesktop({
  game,
  user,
  socketReady = true,
  error,
  clearError,
  helpAlerts = [],
  unreachable = {},
  traces = [],
  tracesStatus = 'idle',
  retryTraces,
  now = Date.now(),
  gmPos = null,
  actions,
  onLeave,
  toggleViewport,
  commsSlot,
}) {
  const [pickMode, setPickMode] = useState(null); // 'zone' | 'reunion' | 'boost' | null
  const [selectedBoostKind, setSelectedBoostKind] = useState(BOOST_ITEMS[0].kind);
  const [zoneRadius, setZoneRadius] = useState(game?.zone?.radiusMeters || 350);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [delegateTarget, setDelegateTarget] = useState(null);
  const [showInvite, setShowInvite] = useState(false);
  const [hiddenTraces, setHiddenTraces] = useState(() => new Set());
  const [consoleTab, setConsoleTab] = useState(() => (game?.status === 'lobby' ? 'settings' : 'pilot'));
  const prevStatusRef = useRef(game?.status ?? null);
  const tabIdx = Math.max(0, CONSOLE_TAB_ORDER.indexOf(consoleTab));
  const prevTabIdxRef = useRef(tabIdx);
  const tabSlideClass =
    tabIdx >= prevTabIdxRef.current ? 'animate-tab-slide-right' : 'animate-tab-slide-left';

  useEffect(() => {
    prevTabIdxRef.current = tabIdx;
  }, [tabIdx]);

  useEffect(() => {
    const nextStatus = game?.status ?? null;
    if (!nextStatus || nextStatus === prevStatusRef.current) return;
    prevStatusRef.current = nextStatus;
    setConsoleTab(nextStatus === 'lobby' ? 'settings' : 'pilot');
  }, [game?.status]);

  useEffect(() => {
    if (game?.zone?.radiusMeters) setZoneRadius(game.zone.radiusMeters);
  }, [game?.zone?.radiusMeters]);

  useEffect(() => {
    if (game?.status === 'finished') {
      setPickMode(null);
    } else if (pickMode === 'reunion' && game?.settings?.reunionMode !== 'manual') {
      setPickMode(null);
    } else if (pickMode === 'boost' && game?.status !== 'running') {
      setPickMode(null);
    }
  }, [game?.status, game?.settings?.reunionMode, pickMode]);

  const players = game?.players || [];
  const activeUnreachable = useMemo(
    () => getActiveUnreachable(players, unreachable),
    [players, unreachable]
  );
  const unreachableIds = useMemo(
    () => new Set(activeUnreachable.map((u) => u.userId)),
    [activeUnreachable]
  );
  const techPausePlayers = useMemo(
    () => players.filter((p) => Boolean(p.techPause)),
    [players]
  );
  const mapAlerts = useMemo(
    () => buildMapAlerts(players, helpAlerts, unreachable),
    [players, helpAlerts, unreachable]
  );

  if (!game) {
    return (
      <div className="min-h-screen flex items-center justify-center font-tech text-sm text-muted">
        {error ? (
          <div className="panel p-5 text-center space-y-3">
            <p className="text-danger">{error}</p>
            <button type="button" onClick={onLeave} className="btn-cyber btn-ghost px-4 min-h-[44px] text-xs">
              Retour
            </button>
          </div>
        ) : (
          'Connexion au poste Game Master...'
        )}
      </div>
    );
  }

  function handleMapClick(lat, lng) {
    if (game.status === 'finished' || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (pickMode === 'zone') {
      actions.setZone({ centerLat: lat, centerLng: lng, radiusMeters: Number(zoneRadius) || 350 });
      setPickMode(null);
    } else if (pickMode === 'reunion' && game.settings?.reunionMode === 'manual') {
      actions.setReunionPoint({ lat, lng });
      setPickMode(null);
    }
  }

  function handleAnnounce(e) {
    e.preventDefault();
    if (!announceBody.trim()) return;
    actions.announce(announceTitle || 'Annonce Game Master', announceBody);
    setAnnounceBody('');
  }

  const { remainingGameMs, remainingPingMs, rallyRemainingMs, phaseLabel } = getGameTimers(game, now);
  const resolvedGmPos = gmPos || game.gmPos || null;
  const hasGmPos = Boolean(resolvedGmPos && Number.isFinite(resolvedGmPos.lat) && Number.isFinite(resolvedGmPos.lng));
  const canEditZone = game.status !== 'finished';
  const canPickReunion = canEditZone && game.settings?.reunionMode === 'manual';
  const canSetReunionHere = canEditZone && (hasGmPos || game.settings?.reunionMode === 'gm');
  const activeHunters = players.filter((p) => p.gameRole === 'hunter' && !p.eliminated && !p.extracted);
  const readyHuntersCount = Number.isFinite(game.huntersReady)
    ? game.huntersReady
    : activeHunters.filter((p) => p.atRally).length;
  const totalHuntersCount = Number.isFinite(game.huntersTotal)
    ? game.huntersTotal
    : activeHunters.length;
  const coloredPlayers = players.map((p, i) => ({ ...p, color: traceColor(i) }));
  const visibleTraces = game.revealed ? (traces || []).filter((t) => !hiddenTraces.has(t.userId)) : null;
  const missingAtReunion = game.reunionPoint ? players.filter((p) => p.connected && !p.atReunion) : [];
  const pingSec = game.settings?.pingIntervalSeconds || 180;
  const connectedCount = players.filter((p) => p.connected).length;
  const selectedBoost = getBoostItem(selectedBoostKind);
  const drops = game.drops || [];

  const consoleBadge =
    game.status === 'lobby'
      ? { label: 'LOBBY', className: 'badge badge-violet' }
      : game.status === 'finished'
        ? { label: 'TERMINÉE', className: 'badge badge-muted' }
        : game.phase === 'rally'
          ? { label: 'RALLIEMENT', className: 'badge badge-cyan' }
          : { label: 'EN CHASSE', className: 'badge badge-cyan' };

  const pinnedAction =
    game.status === 'lobby'
      ? { label: 'Lancer la partie', icon: Play, onClick: actions.startGame }
      : game.status === 'running' && game.phase === 'rally'
        ? { label: 'Lancer la chasse maintenant', icon: Play, onClick: actions.startHuntNow }
        : game.status === 'running'
          ? { label: 'Ping global immédiat', icon: Radar, onClick: () => actions.forcePing() }
          : game.status === 'finished' && !game.revealed
            ? { label: 'Révéler les tracés', icon: Eye, onClick: actions.revealGame }
            : null;
  const PinnedIcon = pinnedAction?.icon || null;

  const consoleTabs = [
    { id: 'pilot', label: 'Pilotage' },
    { id: 'settings', label: 'Réglages' },
    { id: 'comms', label: 'Radio & Annonces' },
  ];

  return (
    <div className="min-h-screen flex flex-col px-4 py-3 gap-3 max-w-[1600px] mx-auto animate-screen-in">
      <header className="panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={onLeave} className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs">
            <ArrowLeft className="w-4 h-4" /> Quitter
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-base font-bold text-ink truncate">{game.name}</h1>
              <span className="badge badge-violet">Game Master</span>
              <span className="font-tech text-xs text-cyan">{game.id}</span>
              <span className={`badge ${game.paused ? 'border border-amber-500/50 bg-amber-500/15 text-amber-200' : 'badge-cyan'}`}>
                {phaseLabel}
              </span>
            </div>
            <p className="text-[11px] text-muted font-tech flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
              <span>{players.length} joueur(s)</span>
              {game.status === 'running' && (
                <>
                  <span>•</span>
                  <span className="text-ink inline-flex items-center gap-1">
                    <Timer className="w-3 h-3 text-cyan" />
                    {game.phase === 'rally'
                      ? `Ralliement ${formatCountdown(rallyRemainingMs)} (fin ${formatCountdown(remainingGameMs)})`
                      : `Temps restant ${formatCountdown(remainingGameMs)}`}
                  </span>
                  <span>•</span>
                  <span className="text-cyan inline-flex items-center gap-1">
                    <Radar className="w-3 h-3" />
                    Prochain ping {game.nextPingAt ? formatCountdown(remainingPingMs) : '--:--'}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {game.status === 'running' && (
            <button
              type="button"
              onClick={game.paused ? actions.resumeGame : actions.pauseGame}
              className={`btn-cyber px-3 min-h-[44px] text-xs inline-flex items-center gap-1.5 ${game.paused ? 'btn-primary' : 'btn-admin'}`}
            >
              {game.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {game.paused ? 'Reprendre' : 'Pause'}
            </button>
          )}
          <button type="button" onClick={() => setShowInvite(true)} className="btn-cyber btn-primary px-3 min-h-[44px] text-xs inline-flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5" /> Inviter ({game.id})
          </button>
          <button type="button" onClick={toggleViewport} className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs inline-flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5" /> Vue mobile
          </button>
        </div>
      </header>

      {!socketReady && (
        <div
          role="status"
          className="rounded-xl px-4 py-2 bg-amber-500/15 border border-amber-500/50 text-amber-200 text-xs font-medium flex items-center gap-2"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Connexion perdue — reconnexion en cours…</span>
        </div>
      )}

      {error && (
        <div onClick={clearError} className="text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-4 py-2.5 cursor-pointer">
          {error}
        </div>
      )}

      {(helpAlerts.length > 0 || techPausePlayers.length > 0 || activeUnreachable.length > 0) && (
        <div className="space-y-2">
          {helpAlerts.length > 0 && (
            <div className="panel border-danger/60 bg-danger/10 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-danger font-medium">
                <LifeBuoy className="w-4 h-4 shrink-0" />
                <span>
                  SOS actif{'\u00a0'}: {helpAlerts.map((a) => a.pseudo || a.firstName).join(', ')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {helpAlerts.map((a) => (
                  <div key={a.userId} className="flex items-center gap-1.5">
                    {a.phone && (
                      <a href={`tel:${a.phone}`} className="btn-cyber btn-danger px-3 min-h-[44px] text-xs inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" /> Appeler {a.firstName}
                      </a>
                    )}
                    <button type="button" onClick={() => actions.clearHelp(a.userId)} className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs">
                      Lever SOS ({a.firstName})
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(techPausePlayers.length > 0 || activeUnreachable.length > 0) && (
            <div className="panel border-amber-500/50 bg-amber-500/10 p-3 space-y-2">
              {techPausePlayers.map((p) => (
                <div key={`tech-${p.userId}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-amber-200 font-medium min-w-0">
                    <Wrench className="w-4 h-4 shrink-0 text-amber-300" />
                    <span className="truncate">
                      Pause technique — <strong className="text-ink">{p.pseudo || p.firstName}</strong>
                      {' '}({p.techPause.reason === 'technical' ? 'Problème technique' : p.techPause.reason})
                      {' • '}il y a {formatAgo(now - p.techPause.at)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.phone && (
                      <a href={`tel:${p.phone}`} className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs inline-flex items-center gap-1 text-cyan">
                        <Phone className="w-3.5 h-3.5" /> Appeler
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => actions.clearTechPause(p.userId)}
                      className="btn-cyber btn-primary px-3 min-h-[44px] text-xs"
                    >
                      Lever
                    </button>
                  </div>
                </div>
              ))}

              {activeUnreachable.map((u) => (
                <div key={`unreach-${u.userId}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-amber-200 font-medium min-w-0">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />
                    <span className="truncate">
                      Injoignable — <strong className="text-ink">{u.pseudo || u.firstName}</strong>
                      {' • '}dernier signal il y a {formatAgo(now - u.lastSeenAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {u.phone && (
                      <a href={`tel:${u.phone}`} className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs inline-flex items-center gap-1 text-cyan">
                        <Phone className="w-3.5 h-3.5" /> Appeler
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => actions.dismissUnreachable?.(u.userId)}
                      className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs"
                    >
                      Masquer
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.95fr)_minmax(360px,400px)] gap-3 flex-1 min-h-0 items-stretch">
        {/* Panneau 1 : Carte haute visibilité */}
        <section className="panel p-3 flex flex-col gap-2.5 min-h-[460px] min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xs font-semibold tracking-wider text-cyan uppercase flex items-center gap-1.5">
              <MapPin className="w-4 h-4" /> Carte tactique
            </h2>
            {canEditZone && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-[11px] text-muted flex items-center gap-1">
                  Rayon (m)
                  <input
                    type="number"
                    min={25}
                    max={20000}
                    value={zoneRadius}
                    onChange={(e) => setZoneRadius(Number(e.target.value))}
                    className="neon-input w-20 px-2 py-1 text-xs"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setPickMode(pickMode === 'zone' ? null : 'zone')}
                  className={`btn-cyber px-2.5 min-h-[44px] text-xs ${pickMode === 'zone' ? 'btn-primary' : 'btn-ghost'}`}
                >
                  {pickMode === 'zone' ? 'Clique sur la carte...' : 'Redéfinir le centre'}
                </button>
                {canPickReunion && (
                  <button
                    type="button"
                    onClick={() => setPickMode(pickMode === 'reunion' ? null : 'reunion')}
                    className={`btn-cyber px-2.5 min-h-[44px] text-xs ${pickMode === 'reunion' ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    {pickMode === 'reunion' ? 'Clique sur la carte...' : 'Point retrouvailles'}
                  </button>
                )}
                {canSetReunionHere && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickMode(null);
                      actions.setReunionHere(resolvedGmPos?.lat, resolvedGmPos?.lng);
                    }}
                    className="btn-cyber btn-ghost px-2.5 min-h-[44px] text-xs inline-flex items-center gap-1.5"
                    title="Placer le point de retrouvailles sur votre position GPS"
                  >
                    <LocateFixed className="w-3.5 h-3.5 text-cyan" /> Retrouvailles sur ma position
                  </button>
                )}
              </div>
            )}
          </div>

          {pickMode === 'boost' && selectedBoost && (
            <div
              role="status"
              className="rounded-xl px-3 py-2 bg-cyan/15 border border-cyan/50 text-xs text-ink flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2 min-w-0 font-medium">
                <span aria-hidden="true">{selectedBoost.emoji}</span>
                <span className="truncate">
                  Clique sur la carte pour poser{' '}
                  <strong className={selectedBoost.category === 'malus' ? 'text-danger' : 'text-cyan'}>
                    {selectedBoost.label}
                  </strong>
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPickMode(null)}
                className="btn-cyber btn-ghost px-2.5 min-h-[32px] text-[11px] shrink-0"
              >
                Annuler
              </button>
            </div>
          )}

          <div
            className={`h-[460px] lg:h-[580px] rounded-xl overflow-hidden border transition ${
              pickMode === 'boost' ? 'border-cyan ring-2 ring-cyan/40' : 'border-violet/30'
            }`}
          >
            <GameMap
              players={players}
              currentUserId={user.id}
              viewerPos={gmPos}
              zone={game.zone}
              zoneNow={game.zoneNow}
              points={buildMapPoints(game)}
              drops={drops}
              lastPingAt={game.lastPingAt}
              traces={visibleTraces}
              alerts={mapAlerts}
              onMapClick={canEditZone ? handleMapClick : null}
            />
          </div>
        </section>

        {/* Panneau 2 : Liste détaillée des joueurs */}
        <section className="panel p-3 flex flex-col gap-2.5 overflow-y-auto overflow-x-hidden max-h-[78vh] min-w-0">
          <h2 className="font-display text-xs font-semibold tracking-wider text-ink uppercase">
            Joueurs ({players.length})
          </h2>
          <div className="space-y-2">
            {players.map((p) => {
              const silentSec = game.status !== 'finished' && p.lastSeenAt ? Math.max(0, Math.round((now - p.lastSeenAt) / 1000)) : null;
              const isUnreachable = unreachableIds.has(p.userId);
              return (
                <div key={p.userId} className="card-sub p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">
                        {p.pseudo || p.firstName}{' '}
                        <span className="text-xs font-normal text-muted">
                          ({p.firstName} {p.lastName})
                        </span>
                      </p>
                      <p className="text-[11px] text-muted font-tech">
                        {p.livePos ? 'GPS actif' : 'Position inconnue'}
                        {silentSec !== null ? ` • vu il y a ${silentSec} s` : ''}
                        {p.outOfZone ? ' • Hors zone' : ''}
                        {game.status !== 'lobby' && Number.isFinite(p.lives) ? ` • ${p.lives} vie(s)` : ''}
                      </p>
                      {p.techPause && (
                        <p className="text-[11px] text-amber-200 mt-0.5">
                          Pause technique : {p.techPause.reason === 'technical' ? 'Problème technique' : p.techPause.reason}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      {game.status !== 'lobby' && (
                        <span className={`badge ${p.gameRole === 'hunted' ? 'badge-danger' : 'badge-cyan'}`}>
                          {p.gameRole === 'hunted' ? 'Chassé' : 'Chasseur'}
                        </span>
                      )}
                      {game.status === 'running' && game.phase === 'rally' && p.gameRole === 'hunter' && p.atRally && (
                        <span className="badge badge-cyan">Prêt</span>
                      )}
                      {!p.connected && <span className="badge badge-muted">Hors ligne</span>}
                      {p.eliminated && <span className="badge badge-muted">Éliminé</span>}
                      {p.extracted && <span className="badge badge-cyan">Extrait</span>}
                      {p.help && <span className="badge badge-danger">SOS</span>}
                      {p.techPause && (
                        <span className="badge border border-amber-500/50 bg-amber-500/15 text-amber-200">Pause tech.</span>
                      )}
                      {isUnreachable && (
                        <span className="badge border border-amber-500/50 bg-amber-500/15 text-amber-200">Injoignable</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.phone && (
                      <a href={`tel:${p.phone}`} className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px] inline-flex items-center gap-1 text-cyan">
                        <Phone className="w-3 h-3" /> {p.phone}
                      </a>
                    )}
                    {game.status === 'running' && p.gameRole === 'hunted' && !p.eliminated && !p.extracted && (
                      <button type="button" onClick={() => actions.forcePing(p.userId)} className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px]">
                        <Radar className="w-3 h-3" /> Ping
                      </button>
                    )}
                    {p.techPause && (
                      <button type="button" onClick={() => actions.clearTechPause(p.userId)} className="btn-cyber btn-primary px-2.5 min-h-[36px] text-[11px]">
                        Lever pause
                      </button>
                    )}
                    {p.help && (
                      <button type="button" onClick={() => actions.clearHelp(p.userId)} className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px] text-danger">
                        Lever SOS
                      </button>
                    )}
                    {game.status === 'running' && !p.extracted && (
                      p.eliminated ? (
                        <>
                          <button
                            type="button"
                            onClick={() => actions.reinstatePlayer(p.userId, 'hunter')}
                            className="btn-cyber btn-primary px-2.5 min-h-[36px] text-[11px]"
                          >
                            <RotateCcw className="w-3 h-3" /> Réintégrer Chasseur
                          </button>
                          <button
                            type="button"
                            onClick={() => actions.reinstatePlayer(p.userId, 'hunted')}
                            className="btn-cyber btn-admin px-2.5 min-h-[36px] text-[11px]"
                          >
                            <RotateCcw className="w-3 h-3" /> Réintégrer Chassé
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => actions.setPlayerRole(p.userId, p.gameRole === 'hunted' ? 'hunter' : 'hunted')}
                            className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px]"
                          >
                            <RefreshCw className="w-3 h-3 text-cyan" />
                            {p.gameRole === 'hunted' ? 'Passer Chasseur' : 'Passer Chassé'}
                          </button>
                          <ConfirmButton
                            onConfirm={() => actions.eliminatePlayer(p.userId)}
                            confirmLabel="Confirmer ?"
                            className="btn-cyber btn-danger px-2.5 min-h-[36px] text-[11px]"
                          >
                            <UserX className="w-3 h-3" /> Éliminer
                          </ConfirmButton>
                        </>
                      )
                    )}
                    {game.status === 'lobby' && (
                      <>
                        {!p.guest && (
                          <button type="button" onClick={() => setDelegateTarget(p)} className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px] text-violet">
                            Déléguer GM
                          </button>
                        )}
                        <button type="button" onClick={() => actions.removePlayer(p.userId)} className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px] text-danger">
                          Retirer
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Panneau 3 : Console de commandement (en-tête fixe, action épinglée, 3 onglets) */}
        <aside
          aria-label="Console de commandement"
          className="panel flex flex-col overflow-hidden max-h-[78vh] min-h-0 min-w-0"
        >
          {/* En-tête fixe */}
          <div className="shrink-0 px-3.5 pt-3.5 pb-2.5 border-b border-slate-400/15 bg-card/70 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h2 className="font-display text-xs font-semibold tracking-wider text-violet uppercase flex items-center gap-1.5 min-w-0">
                <Monitor className="w-4 h-4 shrink-0" />
                <span className="truncate">Console de commandement</span>
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {game.status === 'running' && game.paused && (
                  <span className="badge border border-amber-500/50 bg-amber-500/15 text-amber-200">
                    Pause
                  </span>
                )}
                <span className={consoleBadge.className}>{consoleBadge.label}</span>
              </div>
            </div>

            <nav
              role="tablist"
              aria-label="Sections de la console de commandement"
              className="relative grid grid-cols-3 p-1 rounded-xl bg-deep/90 border border-slate-400/20"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-[9px] bg-cyan/20 border border-cyan/40 shadow-[0_0_12px_rgba(0,229,255,0.18)] transition-transform duration-300 ease-[cubic-bezier(0.34,1.42,0.64,1)] motion-reduce:transition-none"
                style={{ transform: `translateX(${tabIdx * 100}%)` }}
              />
              {consoleTabs.map((t) => {
                const active = consoleTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setConsoleTab(t.id)}
                    className={`relative z-10 min-h-[36px] px-1.5 py-1 rounded-lg text-[11px] font-semibold leading-tight text-center min-w-0 bg-transparent transition-colors cursor-pointer ${
                      active ? 'text-cyan' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Action principale épinglée */}
          {pinnedAction && PinnedIcon && (
            <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-400/15 bg-cyan/5">
              <button
                type="button"
                onClick={pinnedAction.onClick}
                className="btn-cyber btn-primary w-full min-h-[44px] text-xs font-bold"
              >
                <PinnedIcon className="w-4 h-4 shrink-0" />
                {pinnedAction.label}
              </button>
            </div>
          )}

          {/* Contenu scrollable de l'onglet actif */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3.5 flex flex-col gap-3 min-w-0">
            {consoleTab === 'pilot' && (
              <div role="tabpanel" className={`flex flex-col gap-3 flex-1 min-w-0 ${tabSlideClass}`}>
                {game.status === 'lobby' && (
                  <>
                    <div className="card-sub p-3 space-y-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-ink">En attente de lancement</span>
                        <span className="font-tech text-cyan font-bold shrink-0">
                          {connectedCount} connecté(s)
                        </span>
                      </div>
                      <p className="text-[11px] text-muted">
                        {game.zone
                          ? `Terrain prêt (rayon ${Math.round(game.zone.radiusMeters)} m).`
                          : 'Place le centre du terrain sur la carte avant de lancer.'}
                      </p>
                      <p className="text-[11px] text-muted">
                        Ajuste les paramètres dans <strong className="text-ink">Réglages</strong> puis appuie sur{' '}
                        <strong className="text-cyan">Lancer la partie</strong> ci-dessus.
                      </p>
                    </div>

                    <div className="card-sub p-3 space-y-2.5 border border-danger/35 mt-auto min-w-0">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                        Zone critique
                      </h3>
                      <ConfirmButton
                        onConfirm={actions.deleteGame}
                        confirmLabel="Confirmer la suppression ?"
                        className="btn-cyber btn-danger w-full text-xs"
                      >
                        Supprimer la partie
                      </ConfirmButton>
                    </div>
                  </>
                )}

                {game.status === 'running' && (
                  <>
                    {game.phase === 'rally' && (
                      <div className="card-sub p-3 space-y-1.5 border border-cyan/45 bg-cyan/10 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink">Ralliement en cours</span>
                          <span className="font-tech text-cyan font-bold shrink-0">
                            {readyHuntersCount} / {totalHuntersCount} prêts
                          </span>
                        </div>
                        <p className="text-[11px] text-muted">
                          Tu peux lancer la chasse dès que tout le monde est en place.
                        </p>
                      </div>
                    )}

                    <div className="card-sub p-3 space-y-2.5 min-w-0">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                        Actions rapides
                      </h3>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => actions.forcePing()}
                          className="btn-cyber btn-ghost min-h-[44px] px-2.5 text-xs"
                        >
                          <Radar className="w-4 h-4 text-cyan shrink-0" /> Ping global
                        </button>
                        <button
                          type="button"
                          onClick={actions.shrinkZone}
                          className="btn-cyber btn-ghost min-h-[44px] px-2.5 text-xs"
                        >
                          <Shrink className="w-4 h-4 text-violet shrink-0" /> Réduire la zone
                        </button>
                        <button
                          type="button"
                          onClick={game.paused ? actions.resumeGame : actions.pauseGame}
                          className={`btn-cyber min-h-[44px] px-2.5 text-xs ${game.paused ? 'btn-primary' : 'btn-ghost'}`}
                        >
                          {game.paused ? (
                            <Play className="w-4 h-4 shrink-0" />
                          ) : (
                            <Pause className="w-4 h-4 text-amber-300 shrink-0" />
                          )}
                          {game.paused ? 'Reprendre' : 'Pause globale'}
                        </button>
                        <button
                          type="button"
                          onClick={() => actions.liveTune({ deltaMinutes: 5 })}
                          className="btn-cyber btn-ghost min-h-[44px] px-2.5 text-xs"
                        >
                          <Clock className="w-4 h-4 text-cyan shrink-0" /> +5 min
                        </button>
                      </div>
                    </div>

                    <div className="card-sub p-3 space-y-2.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          Ajustement en direct
                        </h3>
                        <span className="font-tech text-xs text-cyan shrink-0">Ping : {pingSec} s</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => actions.liveTune({ deltaMinutes: -5 })}
                          className="btn-cyber btn-ghost min-h-[40px] px-2 text-xs"
                        >
                          -5 min
                        </button>
                        <button
                          type="button"
                          onClick={() => actions.liveTune({ pingIntervalSeconds: Math.max(15, pingSec - 30) })}
                          className="btn-cyber btn-ghost min-h-[40px] px-2 text-xs"
                        >
                          Ping -30 s
                        </button>
                        <button
                          type="button"
                          onClick={() => actions.liveTune({ pingIntervalSeconds: Math.min(3600, pingSec + 30) })}
                          className="btn-cyber btn-ghost min-h-[40px] px-2 text-xs"
                        >
                          Ping +30 s
                        </button>
                      </div>
                    </div>

                    <div className="card-sub p-3 space-y-2.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5 min-w-0">
                          <Sparkles className="w-3.5 h-3.5 text-cyan shrink-0" />
                          <span className="truncate">Poser un Boost / Malus (GPS)</span>
                        </h3>
                        <span className="font-tech text-[11px] text-cyan shrink-0">
                          {drops.length} actif(s)
                        </span>
                      </div>

                      {BOOST_GROUPS.map((group) => (
                        <div key={group.category} className="space-y-1.5">
                          <p className={`text-[10px] font-semibold uppercase tracking-wider ${group.headingClass}`}>
                            {group.label}
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            {BOOST_ITEMS.filter((item) => item.category === group.category).map((item) => {
                              const active = pickMode === 'boost' && selectedBoostKind === item.kind;
                              return (
                                <button
                                  key={item.kind}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => handleSelectBoost(item.kind)}
                                  title={item.hint}
                                  className={`btn-cyber min-h-[40px] px-2 py-1.5 text-[11px] justify-start min-w-0 ${
                                    active ? group.activeClass : group.idleClass
                                  }`}
                                >
                                  <span aria-hidden="true" className="shrink-0">{item.emoji}</span>
                                  <span className="truncate">{item.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}

                      {pickMode === 'boost' && selectedBoost ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-cyan/10 border border-cyan/40 px-2.5 py-2 text-[11px] text-ink">
                          <span className="truncate">
                            Clique sur la carte pour poser <strong>{selectedBoost.label}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => setPickMode(null)}
                            className="text-cyan font-semibold shrink-0 cursor-pointer hover:underline"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <p className="text-[10px] text-muted">
                          Choisis un item puis clique sur la carte pour le déposer.
                        </p>
                      )}
                    </div>

                    <div className="card-sub p-3 space-y-2.5 border border-danger/35 mt-auto min-w-0">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                        Zone critique
                      </h3>
                      <ConfirmButton
                        onConfirm={actions.finishGame}
                        confirmLabel="Confirmer l’arrêt ?"
                        className="btn-cyber btn-danger w-full min-h-[44px] text-xs"
                      >
                        <Square className="w-4 h-4 shrink-0" /> Arrêter la partie
                      </ConfirmButton>
                    </div>
                  </>
                )}

                {game.status === 'finished' && (
                  <div className="card-sub p-3 space-y-2.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-cyan shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink">{winnerLabelOf(game)}</p>
                        {game.winReason && <p className="text-[11px] text-muted">{game.winReason}</p>}
                      </div>
                    </div>
                    {!game.revealed && game.reunionPoint && (
                      <p className="text-[11px] text-muted">
                        {missingAtReunion.length > 0
                          ? `Retrouvailles : ${missingAtReunion.length} joueur(s) encore en route.`
                          : 'Tout le monde est arrivé au point de retrouvailles.'}
                      </p>
                    )}
                    {game.revealed && (
                      <p className="text-[11px] text-cyan">
                        Les tracés et le classement détaillé sont affichés ci-dessous.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {consoleTab === 'settings' && (
              <div role="tabpanel" className={`space-y-3 min-w-0 ${tabSlideClass}`}>
                {game.status !== 'lobby' && (
                  <div className="card-sub p-2.5 text-[11px] text-muted border border-violet/25">
                    {game.status === 'running'
                      ? 'Partie en cours — les réglages généraux sont en lecture seule. Utilise Pilotage pour le réglage en direct.'
                      : 'Partie terminée — réglages en lecture seule.'}
                  </div>
                )}
                <SettingsPanel
                  game={game}
                  editable={game.status === 'lobby'}
                  compact={true}
                  onUpdate={(patch) => actions.updateSettings(patch)}
                  onSetZone={(zone, pendingRadius) => {
                    if (pendingRadius) setZoneRadius(pendingRadius);
                    if (zone) actions.setZone(zone);
                  }}
                  pickMode={pickMode}
                  setPickMode={setPickMode}
                />
                {game.status !== 'running' && (
                  <div className="card-sub p-3 space-y-2.5 border border-danger/35 min-w-0">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                      Zone critique
                    </h3>
                    <ConfirmButton
                      onConfirm={actions.deleteGame}
                      confirmLabel="Confirmer la suppression ?"
                      className="btn-cyber btn-danger w-full text-xs"
                    >
                      Supprimer la partie
                    </ConfirmButton>
                  </div>
                )}
              </div>
            )}

            {consoleTab === 'comms' && (
              <div role="tabpanel" className={`space-y-3 min-w-0 ${tabSlideClass}`}>
                {commsSlot && <div className="min-w-0">{commsSlot}</div>}

                <form onSubmit={handleAnnounce} className="card-sub p-3 space-y-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Megaphone className="w-3.5 h-3.5 text-cyan shrink-0" /> Annonce aux joueurs
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label htmlFor="gm-announce-title" className="block text-[11px] font-medium text-muted">
                      Titre (optionnel)
                    </label>
                    <input
                      id="gm-announce-title"
                      type="text"
                      value={announceTitle}
                      onChange={(e) => setAnnounceTitle(e.target.value)}
                      placeholder="Ex : Traversée de route"
                      maxLength={80}
                      className="neon-input w-full min-w-0 box-border text-xs"
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label htmlFor="gm-announce-body" className="block text-[11px] font-medium text-muted">
                      Message
                    </label>
                    <textarea
                      id="gm-announce-body"
                      value={announceBody}
                      onChange={(e) => setAnnounceBody(e.target.value)}
                      placeholder="Message à diffuser à tous les participants..."
                      rows={2}
                      maxLength={400}
                      className="neon-input w-full min-w-0 box-border text-xs"
                    />
                  </div>
                  <button type="submit" className="btn-cyber btn-ghost w-full min-h-[44px] text-xs">
                    <Megaphone className="w-3.5 h-3.5 text-cyan shrink-0" /> Diffuser l’annonce
                  </button>
                </form>

                <div className="card-sub p-3 space-y-2 min-w-0">
                  <p className="text-xs font-semibold text-ink">Accusés de réception</p>
                  {Array.isArray(game.alertsSummary) && game.alertsSummary.length > 0 ? (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {game.alertsSummary.slice(-5).reverse().map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-muted px-2 py-1.5 rounded-lg bg-white/[0.03] min-w-0"
                        >
                          <span className="truncate min-w-0">{a.title}</span>
                          <span className="font-tech text-cyan font-bold shrink-0">
                            {a.ackedUserIds.length}/{a.targetsCount}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted">Aucune annonce diffusée pour le moment.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {game.status === 'finished' && game.revealed && (
        <section className="panel p-4">
          <EndStats
            players={coloredPlayers}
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
            onSolo={(id) => setHiddenTraces(new Set(players.filter((p) => p.userId !== id).map((p) => p.userId)))}
            onShowAll={() => setHiddenTraces(new Set())}
            onRetry={retryTraces}
          />
        </section>
      )}

      {showInvite && (
        <div
          className="fixed inset-0 z-[2100] bg-deep/95 backdrop-blur-md flex flex-col items-center justify-center px-4 py-8 text-center animate-backdrop-in"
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
          <div className="bg-white p-4 rounded-2xl animate-modal-in" onClick={(e) => e.stopPropagation()}>
            <QRCodeSVG
              value={`${typeof window !== 'undefined' ? window.location.origin : ''}/?join=${game.id}`}
              size={280}
            />
          </div>
          <p className="font-tech text-4xl font-bold tracking-[0.3em] text-cyan mt-5">{game.id}</p>
        </div>
      )}

      {delegateTarget && (
        <div className="fixed inset-0 z-[2100] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4 animate-backdrop-in" onClick={() => setDelegateTarget(null)}>
          <div className="panel max-w-sm w-full p-5 space-y-4 animate-modal-in" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-base font-bold text-ink">Déléguer le rôle de Game Master</h3>
            <p className="text-xs text-muted leading-relaxed">
              Transférer la gestion à <strong className="text-ink">{delegateTarget.pseudo || delegateTarget.firstName}</strong> est <strong className="text-danger">définitif et irréversible</strong>.
            </p>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setDelegateTarget(null)} className="btn-cyber btn-ghost px-4 min-h-[44px] text-xs">Annuler</button>
              <button
                type="button"
                onClick={() => {
                  actions.delegateGm(delegateTarget.userId);
                  setDelegateTarget(null);
                }}
                className="btn-cyber btn-danger px-4 min-h-[44px] text-xs"
              >
                Confirmer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
