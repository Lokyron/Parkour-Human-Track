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
  Search,
  Shrink,
  SlidersHorizontal,
  Sparkles,
  Square,
  Timer,
  Trophy,
  Users,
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

export default function GmMobile({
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
  const [tab, setTab] = useState('map'); // 'map' | 'players' | 'comms' | 'settings'
  const [search, setSearch] = useState('');
  const [pickMode, setPickMode] = useState(null); // 'zone' | 'reunion' | 'boost' | null
  const [selectedBoostKind, setSelectedBoostKind] = useState(BOOST_ITEMS[0].kind);
  const [pendingZoneRadius, setPendingZoneRadius] = useState(game?.zone?.radiusMeters || 350);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [delegateTarget, setDelegateTarget] = useState(null);
  const [hiddenTraces, setHiddenTraces] = useState(() => new Set());
  const mapSectionRef = useRef(null);

  useEffect(() => {
    if (game?.zone?.radiusMeters) setPendingZoneRadius(game.zone.radiusMeters);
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

  const allPlayers = game?.players || [];
  const activeUnreachable = useMemo(
    () => getActiveUnreachable(allPlayers, unreachable),
    [allPlayers, unreachable]
  );
  const unreachableIds = useMemo(
    () => new Set(activeUnreachable.map((u) => u.userId)),
    [activeUnreachable]
  );
  const techPausePlayers = useMemo(
    () => allPlayers.filter((p) => Boolean(p.techPause)),
    [allPlayers]
  );
  const mapAlerts = useMemo(
    () => buildMapAlerts(allPlayers, helpAlerts, unreachable),
    [allPlayers, helpAlerts, unreachable]
  );

  if (!game) {
    return (
      <div className="min-h-screen flex items-center justify-center font-tech text-sm text-muted px-4">
        {error ? (
          <div className="panel p-5 text-center space-y-3 max-w-sm w-full">
            <p className="text-danger">{error}</p>
            <button type="button" onClick={onLeave} className="btn-cyber btn-ghost px-4 min-h-[44px] text-xs">
              Retour
            </button>
          </div>
        ) : (
          'Connexion au mode Game Master...'
        )}
      </div>
    );
  }

  const players = allPlayers.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${p.pseudo || ''} ${p.firstName} ${p.lastName || ''}`.toLowerCase().includes(q);
  });

  function handleMapClick(lat, lng) {
    if (game.status === 'finished' || !pickMode || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (pickMode === 'zone') {
      actions.setZone({
        centerLat: lat,
        centerLng: lng,
        radiusMeters: Number(game.zone?.radiusMeters || pendingZoneRadius) || 350,
      });
      setPickMode(null);
    } else if (pickMode === 'reunion' && game.settings?.reunionMode === 'manual') {
      actions.setReunionPoint({ lat, lng });
      setPickMode(null);
    } else if (pickMode === 'boost' && game.status === 'running' && selectedBoostKind) {
      actions.spawnBoost(selectedBoostKind, lat, lng);
      setPickMode(null);
    }
  }

  function handleSelectBoost(kind) {
    if (pickMode === 'boost' && selectedBoostKind === kind) {
      setPickMode(null);
      return;
    }
    setSelectedBoostKind(kind);
    setPickMode('boost');
    mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleAnnounce(e) {
    e.preventDefault();
    if (!announceBody.trim()) return;
    actions.announce(announceTitle || 'Annonce Game Master', announceBody);
    setAnnounceTitle('');
    setAnnounceBody('');
  }

  const { remainingGameMs, remainingPingMs, rallyRemainingMs, phaseLabel } = getGameTimers(game, now);
  const resolvedGmPos = gmPos || game.gmPos || null;
  const hasGmPos = Boolean(resolvedGmPos && Number.isFinite(resolvedGmPos.lat) && Number.isFinite(resolvedGmPos.lng));
  const canEditZone = game.status !== 'finished';
  const canPickReunion = canEditZone && game.settings?.reunionMode === 'manual';
  const canSetReunionHere = canEditZone && (hasGmPos || game.settings?.reunionMode === 'gm');
  const activeHunters = allPlayers.filter((p) => p.gameRole === 'hunter' && !p.eliminated && !p.extracted);
  const readyHuntersCount = Number.isFinite(game.huntersReady)
    ? game.huntersReady
    : activeHunters.filter((p) => p.atRally).length;
  const totalHuntersCount = Number.isFinite(game.huntersTotal)
    ? game.huntersTotal
    : activeHunters.length;
  const totalAlertCount = helpAlerts.length + techPausePlayers.length + activeUnreachable.length;
  const coloredPlayers = allPlayers.map((p, i) => ({ ...p, color: traceColor(i) }));
  const visibleTraces = game.revealed ? (traces || []).filter((t) => !hiddenTraces.has(t.userId)) : null;
  const missingAtReunion = game.reunionPoint ? allPlayers.filter((p) => p.connected && !p.atReunion) : [];
  const pingSec = game.settings?.pingIntervalSeconds || 180;
  const selectedBoost = getBoostItem(selectedBoostKind);
  const drops = game.drops || [];

  const rallyCard = game.status === 'running' && game.phase === 'rally' && (
    <div className="panel border-cyan/50 bg-cyan/10 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-ink">Ralliement en cours</span>
        <span className="font-tech text-cyan font-bold">
          Chasseurs prêts : {readyHuntersCount} / {totalHuntersCount}
        </span>
      </div>
      <button
        type="button"
        onClick={actions.startHuntNow}
        className="btn-cyber btn-primary w-full min-h-[48px] text-xs font-bold"
      >
        <Play className="w-4 h-4" /> Lancer la chasse maintenant
      </button>
    </div>
  );

  const endGameSection = game.status === 'finished' && (
    <section className="panel p-3 space-y-3">
      <div className="flex items-center gap-2">
        <Trophy className="w-5 h-5 text-cyan shrink-0" />
        <div className="min-w-0">
          <p className="font-display text-sm font-bold text-ink">{winnerLabelOf(game)}</p>
          {game.winReason && <p className="text-[11px] text-muted">{game.winReason}</p>}
        </div>
      </div>

      {!game.revealed ? (
        <div className="space-y-2.5">
          {game.reunionPoint && (
            <p className="text-[11px] text-muted">
              {missingAtReunion.length > 0
                ? `Retrouvailles : ${missingAtReunion.length} joueur(s) encore en route.`
                : 'Tout le monde est arrivé au point de retrouvailles.'}
            </p>
          )}
          <button type="button" onClick={actions.revealGame} className="btn-cyber btn-primary w-full min-h-[44px] text-xs">
            <Eye className="w-4 h-4" /> Révéler les tracés
          </button>
        </div>
      ) : (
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
          onSolo={(id) => setHiddenTraces(new Set(allPlayers.filter((p) => p.userId !== id).map((p) => p.userId)))}
          onShowAll={() => setHiddenTraces(new Set())}
          onRetry={retryTraces}
        />
      )}
    </section>
  );

  return (
    <div className="min-h-screen flex flex-col max-w-md mx-auto animate-screen-in">
      <header className="px-3 py-2.5 border-b border-violet/30 bg-panel/90 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={onLeave}
            className="btn-cyber btn-ghost px-2.5 min-h-[44px] min-w-[44px] text-xs flex items-center justify-center shrink-0"
            aria-label="Quitter"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="text-center min-w-0 flex-1">
            <p className="font-display text-sm font-bold text-ink truncate">{game.name}</p>
            <p className="font-tech text-[11px] text-cyan truncate">{game.id} • GM</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {game.status === 'running' && (
              <button
                type="button"
                onClick={game.paused ? actions.resumeGame : actions.pauseGame}
                className={`btn-cyber px-2.5 min-h-[44px] text-xs inline-flex items-center gap-1 ${game.paused ? 'btn-primary' : 'btn-admin'}`}
                title={game.paused ? 'Reprendre la partie' : 'Mettre en pause'}
              >
                {game.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{game.paused ? 'Reprendre' : 'Pause'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowInvite(true)}
              className="btn-cyber btn-primary px-2.5 min-h-[44px] text-xs inline-flex items-center gap-1"
              title="Inviter des joueurs"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Inviter</span>
            </button>
            <button
              type="button"
              onClick={toggleViewport}
              className="btn-cyber btn-ghost px-2.5 min-h-[44px] min-w-[44px] text-xs flex items-center justify-center"
              title="Vue bureau"
              aria-label="Vue bureau"
            >
              <Monitor className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-tech bg-deep/50 rounded-lg px-2.5 py-1.5 border border-violet/20">
          <span className={`badge !py-0.5 ${game.paused ? 'border border-amber-500/50 bg-amber-500/15 text-amber-200' : 'badge-violet'}`}>
            {phaseLabel}
          </span>
          {game.status === 'running' ? (
            <>
              <span className="text-ink inline-flex items-center gap-1">
                <Timer className="w-3 h-3 text-cyan" />
                {game.phase === 'rally'
                  ? `Rall. ${formatCountdown(rallyRemainingMs)}`
                  : formatCountdown(remainingGameMs)}
              </span>
              <span className="text-cyan inline-flex items-center gap-1">
                <Radar className="w-3 h-3" />
                Ping {game.nextPingAt ? formatCountdown(remainingPingMs) : '--:--'}
              </span>
            </>
          ) : (
            <span className="text-muted">{allPlayers.length} joueur(s)</span>
          )}
        </div>
      </header>

      {!socketReady && (
        <div
          role="status"
          className="mx-3 mt-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/50 text-amber-200 text-xs font-medium flex items-center gap-2"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Connexion perdue — reconnexion en cours…</span>
        </div>
      )}

      {error && (
        <div onClick={clearError} className="mx-3 mt-2 text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-3 py-2 cursor-pointer">
          {error}
        </div>
      )}

      {totalAlertCount > 0 && (
        <div role="alert" className="mx-3 mt-2 space-y-1.5">
          {helpAlerts.length > 0 && (
            <div className="px-3 py-2 rounded-xl bg-danger/20 border border-danger/60 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink flex items-center gap-1.5 min-w-0 truncate">
                <LifeBuoy className="w-4 h-4 text-danger shrink-0" />
                SOS ({helpAlerts.length}) : {helpAlerts.map((a) => a.pseudo || a.firstName).join(', ')}
              </span>
              <button
                type="button"
                onClick={() => setTab('comms')}
                className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs shrink-0"
              >
                Voir
              </button>
            </div>
          )}

          {techPausePlayers.map((p) => (
            <div key={`tech-${p.userId}`} className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/50 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-200 flex items-center gap-1.5 truncate">
                  <Wrench className="w-3.5 h-3.5 shrink-0" />
                  Pause tech. — {p.pseudo || p.firstName}
                </p>
                <p className="text-[11px] text-muted truncate">
                  {p.techPause.reason === 'technical' ? 'Problème technique' : p.techPause.reason} • il y a {formatAgo(now - p.techPause.at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => actions.clearTechPause(p.userId)}
                className="btn-cyber btn-primary min-h-[44px] px-3 text-xs shrink-0"
              >
                Lever pause
              </button>
            </div>
          ))}

          {activeUnreachable.map((u) => (
            <div key={`unreach-${u.userId}`} className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/50 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-200 flex items-center gap-1.5 truncate">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Injoignable — {u.pseudo || u.firstName}
                </p>
                <p className="text-[11px] text-muted truncate">
                  Dernier signal il y a {formatAgo(now - u.lastSeenAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => actions.dismissUnreachable?.(u.userId)}
                className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs shrink-0"
              >
                Masquer
              </button>
            </div>
          ))}
        </div>
      )}

      <main className="flex-1 p-3 pb-24 space-y-3">
        {tab === 'map' && (
          <div ref={mapSectionRef} className="space-y-3">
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
                  className="btn-cyber btn-ghost px-2.5 min-h-[36px] text-[11px] shrink-0"
                >
                  Annuler
                </button>
              </div>
            )}

            <div
              className={`h-[50vh] rounded-xl overflow-hidden border transition ${
                pickMode === 'boost' ? 'border-cyan ring-2 ring-cyan/40' : 'border-violet/30'
              }`}
            >
              <GameMap
                players={allPlayers}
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

            {game.status === 'lobby' && (
              <button type="button" onClick={actions.startGame} className="btn-cyber btn-primary w-full min-h-[48px]">
                <Play className="w-4 h-4" /> Lancer la partie
              </button>
            )}

            {game.status === 'running' && (
              <div className="space-y-2">
                {rallyCard}
                <button type="button" onClick={() => actions.forcePing()} className="btn-cyber btn-primary w-full min-h-[48px]">
                  <Radar className="w-4 h-4" /> Ping global immédiat
                </button>
                <button type="button" onClick={actions.shrinkZone} className="btn-cyber btn-admin w-full min-h-[48px]">
                  <Shrink className="w-4 h-4" /> Réduire la zone
                </button>

                <section className="panel p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink flex items-center gap-1.5 min-w-0">
                      <Sparkles className="w-4 h-4 text-cyan shrink-0" />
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
                              className={`btn-cyber min-h-[44px] px-2.5 py-1.5 text-xs justify-start min-w-0 ${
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
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-cyan/10 border border-cyan/40 px-2.5 py-2 text-xs text-ink">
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
                    <p className="text-[11px] text-muted">
                      Choisis un item puis touche la carte pour le déposer.
                    </p>
                  )}
                </section>
              </div>
            )}

            {canEditZone && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setPickMode(pickMode === 'zone' ? null : 'zone')}
                  className={`btn-cyber w-full min-h-[44px] text-xs ${pickMode === 'zone' ? 'btn-primary' : 'btn-ghost'}`}
                >
                  {pickMode === 'zone' ? 'Touche la carte pour placer la zone...' : 'Redéfinir le centre de zone'}
                </button>
                {canPickReunion && (
                  <button
                    type="button"
                    onClick={() => setPickMode(pickMode === 'reunion' ? null : 'reunion')}
                    className={`btn-cyber w-full min-h-[44px] text-xs ${pickMode === 'reunion' ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    {pickMode === 'reunion' ? 'Touche la carte pour placer les retrouvailles...' : 'Point retrouvailles'}
                  </button>
                )}
                {canSetReunionHere && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickMode(null);
                      actions.setReunionHere(resolvedGmPos?.lat, resolvedGmPos?.lng);
                    }}
                    className="btn-cyber btn-ghost w-full min-h-[44px] text-xs"
                  >
                    <LocateFixed className="w-4 h-4 text-cyan" /> Retrouvailles sur ma position
                  </button>
                )}
              </div>
            )}

            {endGameSection}
          </div>
        )}

        {tab === 'players' && (
          <div className="space-y-3 animate-panel-in">
            {rallyCard}
            <div className="relative">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un joueur..."
                className="neon-input w-full pl-9 text-sm min-h-[44px]"
              />
            </div>

            <div className="space-y-2">
              {players.map((p) => {
                const silentSec = game.status !== 'finished' && p.lastSeenAt ? Math.max(0, Math.round((now - p.lastSeenAt) / 1000)) : null;
                const isUnreachable = unreachableIds.has(p.userId);
                return (
                  <div key={p.userId} className="panel p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">{p.pseudo || p.firstName}</p>
                        <p className="text-[11px] text-muted truncate">{p.firstName} {p.lastName}</p>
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
                      <div className="flex flex-wrap items-center gap-1 justify-end shrink-0">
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

                    <div className="grid grid-cols-2 gap-2">
                      {p.phone && (
                        <a href={`tel:${p.phone}`} className="btn-cyber btn-ghost min-h-[44px] text-xs text-cyan">
                          <Phone className="w-4 h-4" /> Appeler
                        </a>
                      )}
                      {game.status === 'running' && p.gameRole === 'hunted' && !p.eliminated && !p.extracted && (
                        <button type="button" onClick={() => actions.forcePing(p.userId)} className="btn-cyber btn-ghost min-h-[44px] text-xs">
                          <Radar className="w-4 h-4" /> Ping ciblé
                        </button>
                      )}
                      {p.techPause && (
                        <button type="button" onClick={() => actions.clearTechPause(p.userId)} className="btn-cyber btn-primary min-h-[44px] text-xs col-span-2">
                          Lever pause
                        </button>
                      )}
                      {p.help && (
                        <button type="button" onClick={() => actions.clearHelp(p.userId)} className="btn-cyber btn-ghost min-h-[44px] text-xs text-danger col-span-2">
                          Lever SOS
                        </button>
                      )}
                      {game.status === 'running' && !p.extracted && (
                        p.eliminated ? (
                          <>
                            <button
                              type="button"
                              onClick={() => actions.reinstatePlayer(p.userId, 'hunter')}
                              className="btn-cyber btn-primary min-h-[44px] text-xs"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Réintégrer Chasseur
                            </button>
                            <button
                              type="button"
                              onClick={() => actions.reinstatePlayer(p.userId, 'hunted')}
                              className="btn-cyber btn-admin min-h-[44px] text-xs"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Réintégrer Chassé
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => actions.setPlayerRole(p.userId, p.gameRole === 'hunted' ? 'hunter' : 'hunted')}
                              className="btn-cyber btn-ghost min-h-[44px] text-xs col-span-2"
                            >
                              <RefreshCw className="w-4 h-4 text-cyan" />
                              {p.gameRole === 'hunted' ? 'Passer Chasseur' : 'Passer Chassé'}
                            </button>
                            <ConfirmButton
                              onConfirm={() => actions.eliminatePlayer(p.userId)}
                              confirmLabel="Confirmer l’élimination ?"
                              className="btn-cyber btn-danger min-h-[44px] text-xs col-span-2"
                            >
                              <UserX className="w-4 h-4" /> Éliminer
                            </ConfirmButton>
                          </>
                        )
                      )}
                      {game.status === 'lobby' && (
                        <>
                          {!p.guest && (
                            <button type="button" onClick={() => setDelegateTarget(p)} className="btn-cyber btn-ghost min-h-[44px] text-xs text-violet">
                              Déléguer GM
                            </button>
                          )}
                          <button type="button" onClick={() => actions.removePlayer(p.userId)} className="btn-cyber btn-ghost min-h-[44px] text-xs text-danger">
                            Retirer
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'comms' && (
          <div className="space-y-3 animate-panel-in">
            {helpAlerts.map((a) => (
              <div key={a.userId} className="panel border-danger/60 bg-danger/10 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-danger">
                  <LifeBuoy className="w-4 h-4 shrink-0" /> SOS de {a.pseudo || a.firstName}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {a.phone && (
                    <a href={`tel:${a.phone}`} className="btn-cyber btn-danger min-h-[44px] text-xs">
                      <Phone className="w-4 h-4" /> Appeler
                    </a>
                  )}
                  <button type="button" onClick={() => actions.clearHelp(a.userId)} className="btn-cyber btn-ghost min-h-[44px] text-xs">
                    Lever SOS
                  </button>
                </div>
              </div>
            ))}

            {techPausePlayers.map((p) => (
              <div key={`comms-tech-${p.userId}`} className="panel border-amber-500/50 bg-amber-500/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-200">
                  <span className="flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 shrink-0" /> Pause technique : {p.pseudo || p.firstName}
                  </span>
                  <span className="text-[11px] font-normal text-muted">il y a {formatAgo(now - p.techPause.at)}</span>
                </div>
                <p className="text-[11px] text-muted">
                  Raison : {p.techPause.reason === 'technical' ? 'Problème technique' : p.techPause.reason}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {p.phone && (
                    <a href={`tel:${p.phone}`} className="btn-cyber btn-ghost min-h-[44px] text-xs text-cyan">
                      <Phone className="w-4 h-4" /> Appeler
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => actions.clearTechPause(p.userId)}
                    className={`btn-cyber btn-primary min-h-[44px] text-xs ${p.phone ? '' : 'col-span-2'}`}
                  >
                    Lever pause
                  </button>
                </div>
              </div>
            ))}

            {activeUnreachable.map((u) => (
              <div key={`comms-unreach-${u.userId}`} className="panel border-amber-500/50 bg-amber-500/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-200">
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> Injoignable : {u.pseudo || u.firstName}
                  </span>
                  <span className="text-[11px] font-normal text-muted">il y a {formatAgo(now - u.lastSeenAt)}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {u.phone && (
                    <a href={`tel:${u.phone}`} className="btn-cyber btn-ghost min-h-[44px] text-xs text-cyan">
                      <Phone className="w-4 h-4" /> Appeler
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => actions.dismissUnreachable?.(u.userId)}
                    className={`btn-cyber btn-ghost min-h-[44px] text-xs ${u.phone ? '' : 'col-span-2'}`}
                  >
                    Masquer
                  </button>
                </div>
              </div>
            ))}

            <form onSubmit={handleAnnounce} className="panel p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Megaphone className="w-4 h-4 text-cyan" /> Annonce rapide
              </div>
              <input
                type="text"
                value={announceTitle}
                onChange={(e) => setAnnounceTitle(e.target.value)}
                placeholder="Titre (optionnel)"
                maxLength={80}
                className="neon-input w-full text-sm min-h-[44px]"
              />
              <textarea
                value={announceBody}
                onChange={(e) => setAnnounceBody(e.target.value)}
                placeholder="Message à tous les joueurs..."
                rows={2}
                maxLength={400}
                className="neon-input w-full text-sm"
              />
              <button type="submit" className="btn-cyber btn-primary w-full min-h-[44px] text-xs">
                Envoyer l’annonce
              </button>
            </form>

            {Array.isArray(game.alertsSummary) && game.alertsSummary.length > 0 && (
              <div className="panel p-3 space-y-2">
                <p className="text-xs font-semibold text-ink">Accusés de réception</p>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {game.alertsSummary.slice(-5).reverse().map((a) => (
                    <div key={a.id} className="flex items-center justify-between text-[11px] text-muted">
                      <span className="truncate pr-2">{a.title}</span>
                      <span className="font-tech text-cyan shrink-0">
                        {a.ackedUserIds.length}/{a.targetsCount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {commsSlot}

            {game.status === 'running' && (
              <div className="mt-6 pt-4 border-t border-danger/30 space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-muted font-semibold">Zone critique</p>
                <ConfirmButton
                  onConfirm={actions.finishGame}
                  confirmLabel="Confirmer l’arrêt ?"
                  className="btn-cyber btn-danger w-full min-h-[44px] text-xs"
                >
                  <Square className="w-4 h-4" /> Arrêter la partie
                </ConfirmButton>
              </div>
            )}

            {endGameSection}
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-3 animate-panel-in">
            {game.status === 'running' && (
              <section className="panel p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-cyan" /> Ajustement en direct (Live Tuning)
                  </p>
                  <span className="font-tech text-[11px] text-cyan">Ping : {pingSec} s</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={game.paused ? actions.resumeGame : actions.pauseGame}
                    className={`btn-cyber min-h-[44px] text-xs col-span-2 ${game.paused ? 'btn-primary' : 'btn-admin'}`}
                  >
                    {game.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    {game.paused ? 'Reprendre la partie' : 'Pause globale'}
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ deltaMinutes: 5 })}
                    className="btn-cyber btn-primary min-h-[44px] text-xs"
                  >
                    +5 min
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ deltaMinutes: -5 })}
                    className="btn-cyber btn-ghost min-h-[44px] text-xs"
                  >
                    -5 min
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ pingIntervalSeconds: Math.max(15, pingSec - 30) })}
                    className="btn-cyber btn-ghost min-h-[44px] text-xs"
                  >
                    Ping -30 s
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ pingIntervalSeconds: Math.min(3600, pingSec + 30) })}
                    className="btn-cyber btn-ghost min-h-[44px] text-xs"
                  >
                    Ping +30 s
                  </button>
                </div>
              </section>
            )}

            <SettingsPanel
              game={game}
              editable={game.status === 'lobby'}
              compact={true}
              onUpdate={(patch) => actions.updateSettings(patch)}
              onSetZone={(zone, pendingRadius) => {
                if (pendingRadius) setPendingZoneRadius(pendingRadius);
                if (zone) actions.setZone(zone);
              }}
              pickMode={pickMode}
              setPickMode={(mode) => {
                setPickMode(mode);
                if (mode) setTab('map');
              }}
            />

            {game.status !== 'running' && (
              <div className="card-sub p-3 space-y-2.5 border border-danger/35">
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
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-[1500] bg-panel/95 backdrop-blur-md border-t border-violet/30 max-w-md mx-auto grid grid-cols-4">
        <button
          type="button"
          onClick={() => setTab('map')}
          className={`min-h-[56px] py-2 flex flex-col items-center justify-center gap-1 text-[11px] cursor-pointer ${tab === 'map' ? 'text-cyan' : 'text-muted'}`}
        >
          <MapPin className="w-4 h-4" /> Carte
        </button>
        <button
          type="button"
          onClick={() => setTab('players')}
          className={`min-h-[56px] py-2 flex flex-col items-center justify-center gap-1 text-[11px] cursor-pointer ${tab === 'players' ? 'text-cyan' : 'text-muted'}`}
        >
          <Users className="w-4 h-4" /> Joueurs
        </button>
        <button
          type="button"
          onClick={() => setTab('comms')}
          className={`relative min-h-[56px] py-2 flex flex-col items-center justify-center gap-1 text-[11px] cursor-pointer ${tab === 'comms' ? 'text-cyan' : 'text-muted'}`}
        >
          <Megaphone className="w-4 h-4" /> Comms
          {totalAlertCount > 0 && (
            <span className="absolute top-1.5 right-4 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center">
              {totalAlertCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`min-h-[56px] py-2 flex flex-col items-center justify-center gap-1 text-[11px] cursor-pointer ${tab === 'settings' ? 'text-cyan' : 'text-muted'}`}
        >
          <SlidersHorizontal className="w-4 h-4" /> Réglages
        </button>
      </nav>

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
              size={240}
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
