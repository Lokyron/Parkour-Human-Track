import { useEffect, useMemo, useState } from 'react';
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
  buildMapAlerts,
  buildMapPoints,
  formatAgo,
  formatCountdown,
  getActiveUnreachable,
  getGameTimers,
  winnerLabelOf,
} from './useGmGame.js';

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
  const [pickMode, setPickMode] = useState(null); // 'zone' | 'reunion' | null
  const [zoneRadius, setZoneRadius] = useState(game?.zone?.radiusMeters || 350);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [delegateTarget, setDelegateTarget] = useState(null);
  const [showInvite, setShowInvite] = useState(false);
  const [hiddenTraces, setHiddenTraces] = useState(() => new Set());

  useEffect(() => {
    if (game?.zone?.radiusMeters) setZoneRadius(game.zone.radiusMeters);
  }, [game?.zone?.radiusMeters]);

  useEffect(() => {
    if (game?.status === 'finished') {
      setPickMode(null);
    } else if (pickMode === 'reunion' && game?.settings?.reunionMode !== 'manual') {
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

  return (
    <div className="min-h-screen flex flex-col px-4 py-3 gap-3 max-w-[1600px] mx-auto">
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

      <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr_1fr] gap-3 flex-1 min-h-0">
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

          <div className="h-[460px] lg:h-[580px] rounded-xl overflow-hidden border border-violet/30">
            <GameMap
              players={players}
              currentUserId={user.id}
              zone={game.zone}
              zoneNow={game.zoneNow}
              points={buildMapPoints(game)}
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
              const silentSec = p.lastSeenAt ? Math.max(0, Math.round((now - p.lastSeenAt) / 1000)) : null;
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

        {/* Panneau 3 : Console de pilotage et communications */}
        <section className="panel p-3 flex flex-col gap-3 overflow-y-auto overflow-x-hidden max-h-[78vh] min-w-0">
          <h2 className="font-display text-xs font-semibold tracking-wider text-violet uppercase flex items-center gap-1.5">
            <Monitor className="w-4 h-4 shrink-0" /> Console de commandement
          </h2>

          {game.status === 'lobby' && (
            <div className="space-y-3 min-w-0">
              <button type="button" onClick={actions.startGame} className="btn-cyber btn-primary w-full min-h-[44px]">
                <Play className="w-4 h-4" /> Lancer la partie
              </button>
              <SettingsPanel
                game={game}
                editable={true}
                compact={true}
                onUpdate={(patch) => actions.updateSettings(patch)}
                onSetZone={(zone, pendingRadius) => {
                  if (pendingRadius) setZoneRadius(pendingRadius);
                  if (zone) actions.setZone(zone);
                }}
                pickMode={pickMode}
                setPickMode={setPickMode}
              />
            </div>
          )}

          {game.status === 'running' && (
            <div className="space-y-2.5">
              {game.phase === 'rally' && (
                <div className="card-sub border border-cyan/50 bg-cyan/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink">Ralliement en cours</span>
                    <span className="font-tech text-cyan font-bold">
                      Chasseurs prêts : {readyHuntersCount} / {totalHuntersCount}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={actions.startHuntNow}
                    className="btn-cyber btn-primary w-full min-h-[44px] text-xs font-bold"
                  >
                    <Play className="w-4 h-4" /> Lancer la chasse maintenant
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => actions.forcePing()} className="btn-cyber btn-primary min-h-[44px] text-xs">
                  <Radar className="w-4 h-4" /> Ping global
                </button>
                <button type="button" onClick={actions.shrinkZone} className="btn-cyber btn-admin min-h-[44px] text-xs">
                  <Shrink className="w-4 h-4" /> Réduire la zone
                </button>
                <button
                  type="button"
                  onClick={game.paused ? actions.resumeGame : actions.pauseGame}
                  className={`btn-cyber min-h-[44px] text-xs ${game.paused ? 'btn-primary' : 'btn-ghost'}`}
                >
                  {game.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  {game.paused ? 'Reprendre la partie' : 'Pause globale'}
                </button>
                <button
                  type="button"
                  onClick={() => actions.liveTune({ deltaMinutes: 5 })}
                  className="btn-cyber btn-ghost min-h-[44px] text-xs"
                >
                  <Clock className="w-4 h-4 text-cyan" /> +5 min
                </button>
              </div>

              <div className="card-sub p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span className="font-medium text-ink">Ajustement en direct (Live Tuning)</span>
                  <span className="font-tech text-cyan">Ping : {pingSec} s</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ deltaMinutes: -5 })}
                    className="btn-cyber btn-ghost min-h-[36px] text-[11px]"
                  >
                    -5 min
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ pingIntervalSeconds: Math.max(15, pingSec - 30) })}
                    className="btn-cyber btn-ghost min-h-[36px] text-[11px]"
                  >
                    Ping -30 s
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.liveTune({ pingIntervalSeconds: Math.min(3600, pingSec + 30) })}
                    className="btn-cyber btn-ghost min-h-[36px] text-[11px]"
                  >
                    Ping +30 s
                  </button>
                </div>
              </div>

              <div className="pt-2.5 border-t border-danger/25">
                <ConfirmButton
                  onConfirm={actions.finishGame}
                  confirmLabel="Confirmer l’arrêt ?"
                  className="btn-cyber btn-danger w-full min-h-[44px] text-xs"
                >
                  <Square className="w-4 h-4" /> Arrêter la partie
                </ConfirmButton>
              </div>
            </div>
          )}

          {game.status === 'finished' && (
            <div className="card-sub p-3 space-y-2.5">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-cyan shrink-0" />
                <div>
                  <p className="text-xs font-bold text-ink">{winnerLabelOf(game)}</p>
                  {game.winReason && <p className="text-[11px] text-muted">{game.winReason}</p>}
                </div>
              </div>
              {!game.revealed && (
                <>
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
                </>
              )}
            </div>
          )}

          <form onSubmit={handleAnnounce} className="card-sub p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <Megaphone className="w-3.5 h-3.5 text-cyan" /> Annonce aux joueurs
            </div>
            <input
              type="text"
              value={announceTitle}
              onChange={(e) => setAnnounceTitle(e.target.value)}
              placeholder="Titre (optionnel)"
              maxLength={80}
              className="neon-input w-full text-xs"
            />
            <textarea
              value={announceBody}
              onChange={(e) => setAnnounceBody(e.target.value)}
              placeholder="Message à diffuser à tous les participants..."
              rows={2}
              maxLength={400}
              className="neon-input w-full text-xs"
            />
            <button type="submit" className="btn-cyber btn-ghost w-full min-h-[44px] text-xs">
              Diffuser l’annonce
            </button>
          </form>

          {Array.isArray(game.alertsSummary) && game.alertsSummary.length > 0 && (
            <div className="card-sub p-3 space-y-2">
              <p className="text-xs font-medium text-ink">Accusés de réception</p>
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
        </section>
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
          className="fixed inset-0 z-[2100] bg-deep/95 backdrop-blur-md flex flex-col items-center justify-center px-4 py-8 text-center"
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
            <QRCodeSVG
              value={`${typeof window !== 'undefined' ? window.location.origin : ''}/?join=${game.id}`}
              size={280}
            />
          </div>
          <p className="font-tech text-4xl font-bold tracking-[0.3em] text-cyan mt-5">{game.id}</p>
        </div>
      )}

      {delegateTarget && (
        <div className="fixed inset-0 z-[2100] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4" onClick={() => setDelegateTarget(null)}>
          <div className="panel max-w-sm w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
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
