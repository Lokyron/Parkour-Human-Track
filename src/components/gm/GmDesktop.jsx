import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  LifeBuoy,
  MapPin,
  Megaphone,
  Monitor,
  Phone,
  Play,
  QrCode,
  Radar,
  RotateCcw,
  Shrink,
  Smartphone,
  Square,
  UserX,
  Eye,
  X,
} from 'lucide-react';
import ConfirmButton from '../ConfirmButton.jsx';
import GameMap from '../GameMap.jsx';
import SettingsPanel from '../SettingsPanel.jsx';

function buildMapPoints(game) {
  const pts = [];
  if (game?.rallyPoint) {
    pts.push({ key: 'rally', ...game.rallyPoint, emoji: '📍', color: '#00e5ff', label: 'Point de ralliement' });
  }
  if (game?.extraction) {
    pts.push({ key: 'extraction', ...game.extraction, emoji: '🚁', color: '#a855f7', label: 'Extraction' });
  }
  if (game?.reunionPoint || game?.manualReunionPoint) {
    const rp = game.reunionPoint || game.manualReunionPoint;
    pts.push({ key: 'reunion', ...rp, emoji: '🤝', color: '#22c55e', label: 'Retrouvailles' });
  }
  return pts;
}

export default function GmDesktop({
  game,
  user,
  error,
  clearError,
  helpAlerts,
  traces,
  now,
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

  useEffect(() => {
    if (game?.zone?.radiusMeters) setZoneRadius(game.zone.radiusMeters);
  }, [game?.zone?.radiusMeters]);

  if (!game) {
    return (
      <div className="min-h-screen flex items-center justify-center font-tech text-sm text-muted">
        {error ? (
          <div className="panel p-5 text-center space-y-3">
            <p className="text-danger">{error}</p>
            <button type="button" onClick={onLeave} className="btn-cyber btn-ghost px-4 min-h-10 text-xs">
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
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (pickMode === 'zone') {
      actions.setZone({ centerLat: lat, centerLng: lng, radiusMeters: Number(zoneRadius) || 350 });
      setPickMode(null);
    } else if (pickMode === 'reunion') {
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

  const players = game.players || [];

  return (
    <div className="min-h-screen flex flex-col px-4 py-3 gap-3 max-w-[1600px] mx-auto">
      <header className="panel px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onLeave} className="btn-cyber btn-ghost px-3 min-h-10 text-xs">
            <ArrowLeft className="w-4 h-4" /> Quitter
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base font-bold text-ink">{game.name}</h1>
              <span className="badge badge-violet">Game Master</span>
              <span className="font-tech text-xs text-cyan">{game.id}</span>
            </div>
            <p className="text-[11px] text-muted">
              Statut{'\u00a0'}: {game.status} • {players.length} joueur(s)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShowInvite(true)} className="btn-cyber btn-primary px-3 min-h-10 text-xs inline-flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5" /> Inviter ({game.id})
          </button>
          <button type="button" onClick={toggleViewport} className="btn-cyber btn-ghost px-3 min-h-10 text-xs inline-flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5" /> Vue mobile
          </button>
        </div>
      </header>

      {error && (
        <div onClick={clearError} className="text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-4 py-2.5 cursor-pointer">
          {error}
        </div>
      )}

      {helpAlerts.length > 0 && (
        <div className="panel border-danger/60 bg-danger/10 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-danger font-medium">
            <LifeBuoy className="w-4 h-4" />
            <span>
              SOS actif{'\u00a0'}: {helpAlerts.map((a) => a.pseudo || a.firstName).join(', ')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {helpAlerts.map((a) => (
              <div key={a.userId} className="flex items-center gap-1.5">
                {a.phone && (
                  <a href={`tel:${a.phone}`} className="btn-cyber btn-danger px-3 min-h-9 text-xs inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" /> Appeler {a.firstName}
                  </a>
                )}
                <button type="button" onClick={() => actions.clearHelp(a.userId)} className="btn-cyber btn-ghost px-3 min-h-9 text-xs">
                  Lever SOS ({a.firstName})
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr_1fr] gap-3 flex-1 min-h-0">
        {/* Panneau 1 : Carte haute visibilité */}
        <section className="panel p-3 flex flex-col gap-2.5 min-h-[460px] min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xs font-semibold tracking-wider text-cyan uppercase flex items-center gap-1.5">
              <MapPin className="w-4 h-4" /> Carte tactique
            </h2>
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
                className={`btn-cyber px-2.5 min-h-9 text-xs ${pickMode === 'zone' ? 'btn-primary' : 'btn-ghost'}`}
              >
                {pickMode === 'zone' ? 'Clique sur la carte...' : 'Redéfinir la zone'}
              </button>
              <button
                type="button"
                onClick={() => setPickMode(pickMode === 'reunion' ? null : 'reunion')}
                className={`btn-cyber px-2.5 min-h-9 text-xs ${pickMode === 'reunion' ? 'btn-primary' : 'btn-ghost'}`}
              >
                {pickMode === 'reunion' ? 'Clique sur la carte...' : 'Point retrouvailles'}
              </button>
            </div>
          </div>

          <div className="h-[460px] lg:h-[580px] rounded-xl overflow-hidden border border-violet/30">
            <GameMap
              players={players}
              currentUserId={user.id}
              zone={game.zone}
              zoneNow={game.zoneNow}
              points={buildMapPoints(game)}
              lastPingAt={game.lastPingAt}
              traces={game.revealed ? traces : null}
              alerts={helpAlerts.map((a) => ({ ...a, kind: 'help' }))}
              onMapClick={handleMapClick}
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
              const silentSec = p.lastSeenAt ? Math.round((now - p.lastSeenAt) / 1000) : null;
              return (
                <div key={p.userId} className="card-sub p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        {p.pseudo || p.firstName}{' '}
                        <span className="text-xs font-normal text-muted">
                          ({p.firstName} {p.lastName})
                        </span>
                      </p>
                      <p className="text-[11px] text-muted font-tech">
                        {p.livePos
                          ? `${p.livePos.lat.toFixed(5)}, ${p.livePos.lng.toFixed(5)}`
                          : 'Position inconnue'}
                        {silentSec !== null ? ` • vu il y a ${silentSec} s` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      {game.status !== 'lobby' && (
                        <span className={`badge ${p.gameRole === 'hunted' ? 'badge-danger' : 'badge-cyan'}`}>
                          {p.gameRole === 'hunted' ? 'Chassé' : 'Chasseur'}
                        </span>
                      )}
                      {p.eliminated && <span className="badge badge-muted">Éliminé</span>}
                      {p.extracted && <span className="badge badge-cyan">Extrait</span>}
                      {p.help && <span className="badge badge-danger">SOS</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.phone && (
                      <a href={`tel:${p.phone}`} className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px] inline-flex items-center gap-1 text-cyan">
                        <Phone className="w-3 h-3" /> {p.phone}
                      </a>
                    )}
                    {game.status === 'running' && p.gameRole === 'hunted' && !p.eliminated && !p.extracted && (
                      <button type="button" onClick={() => actions.forcePing(p.userId)} className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px]">
                        <Radar className="w-3 h-3" /> Ping
                      </button>
                    )}
                    {game.status === 'running' && !p.extracted && (
                      p.eliminated ? (
                        <button type="button" onClick={() => actions.reinstatePlayer(p.userId)} className="btn-cyber btn-primary px-2.5 min-h-8 text-[11px]">
                          <RotateCcw className="w-3 h-3" /> Réintégrer
                        </button>
                      ) : (
                        <ConfirmButton
                          onConfirm={() => actions.eliminatePlayer(p.userId)}
                          confirmLabel="Confirmer ?"
                          className="btn-cyber btn-danger px-2.5 min-h-8 text-[11px]"
                        >
                          <UserX className="w-3 h-3" /> Éliminer
                        </ConfirmButton>
                      )
                    )}
                    {game.status === 'lobby' && (
                      <>
                        {!p.guest && (
                          <button type="button" onClick={() => setDelegateTarget(p)} className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px] text-violet">
                            Déléguer GM
                          </button>
                        )}
                        <button type="button" onClick={() => actions.removePlayer(p.userId)} className="btn-cyber btn-ghost px-2.5 min-h-8 text-[11px] text-danger">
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
              <button type="button" onClick={actions.startGame} className="btn-cyber btn-primary w-full min-h-11">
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
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => actions.forcePing()} className="btn-cyber btn-primary min-h-11 text-xs">
                  <Radar className="w-4 h-4" /> Ping global
                </button>
                <button type="button" onClick={actions.shrinkZone} className="btn-cyber btn-admin min-h-11 text-xs">
                  <Shrink className="w-4 h-4" /> Réduire la zone
                </button>
              </div>
              <div className="pt-2.5 border-t border-danger/25">
                <ConfirmButton
                  onConfirm={actions.finishGame}
                  confirmLabel="Confirmer l’arrêt ?"
                  className="btn-cyber btn-danger w-full min-h-10 text-xs"
                >
                  <Square className="w-4 h-4" /> Arrêter la partie
                </ConfirmButton>
              </div>
            </div>
          )}

          {game.status === 'finished' && !game.revealed && (
            <button type="button" onClick={actions.revealGame} className="btn-cyber btn-primary w-full min-h-11 text-xs">
              <Eye className="w-4 h-4" /> Révéler les tracés
            </button>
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
            <button type="submit" className="btn-cyber btn-ghost w-full min-h-9 text-xs">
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
              <button type="button" onClick={() => setDelegateTarget(null)} className="btn-cyber btn-ghost px-4 min-h-10 text-xs">Annuler</button>
              <button
                type="button"
                onClick={() => {
                  actions.delegateGm(delegateTarget.userId);
                  setDelegateTarget(null);
                }}
                className="btn-cyber btn-danger px-4 min-h-10 text-xs"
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
