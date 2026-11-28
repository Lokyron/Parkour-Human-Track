import { useState } from 'react';
import {
  ArrowLeft,
  LifeBuoy,
  MapPin,
  Megaphone,
  Monitor,
  Phone,
  Play,
  Radar,
  RotateCcw,
  Search,
  Shrink,
  Square,
  Users,
  UserX,
  Eye,
} from 'lucide-react';
import ConfirmButton from '../ConfirmButton.jsx';
import GameMap from '../GameMap.jsx';

export default function GmMobile({
  game,
  user,
  error,
  clearError,
  helpAlerts,
  traces,
  actions,
  onLeave,
  toggleViewport,
  commsSlot,
}) {
  const [tab, setTab] = useState('map'); // 'map' | 'players' | 'comms'
  const [search, setSearch] = useState('');
  const [pickZone, setPickZone] = useState(false);
  const [announceBody, setAnnounceBody] = useState('');

  if (!game) {
    return (
      <div className="min-h-screen flex items-center justify-center font-tech text-sm text-muted">
        Connexion au mode Game Master...
      </div>
    );
  }

  const players = (game.players || []).filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${p.pseudo || ''} ${p.firstName} ${p.lastName || ''}`.toLowerCase().includes(q);
  });

  function handleMapClick(lat, lng) {
    if (!pickZone || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    actions.setZone({
      centerLat: lat,
      centerLng: lng,
      radiusMeters: game.zone?.radiusMeters || 350,
    });
    setPickZone(false);
  }

  function handleAnnounce(e) {
    e.preventDefault();
    if (!announceBody.trim()) return;
    actions.announce('Annonce Game Master', announceBody);
    setAnnounceBody('');
  }

  return (
    <div className="min-h-screen flex flex-col max-w-md mx-auto">
      <header className="px-3 py-2.5 flex items-center justify-between gap-2 border-b border-violet/30 bg-panel/90">
        <button type="button" onClick={onLeave} className="btn-cyber btn-ghost px-2.5 min-h-10 text-xs">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="text-center min-w-0">
          <p className="font-display text-sm font-bold text-ink truncate">{game.name}</p>
          <p className="font-tech text-[11px] text-cyan">{game.id} • GM</p>
        </div>
        <button type="button" onClick={toggleViewport} className="btn-cyber btn-ghost px-2.5 min-h-10 text-xs" title="Vue bureau">
          <Monitor className="w-4 h-4" />
        </button>
      </header>

      {error && (
        <div onClick={clearError} className="mx-3 mt-2 text-xs text-danger bg-danger/10 border border-danger/40 rounded-xl px-3 py-2">
          {error}
        </div>
      )}

      {helpAlerts.length > 0 && (
        <div
          role="alert"
          className="mx-3 mt-2 px-3 py-2 rounded-xl bg-danger/20 border border-danger/60 flex items-center justify-between gap-2"
        >
          <span className="text-xs font-semibold text-ink flex items-center gap-1.5 min-w-0 truncate">
            <LifeBuoy className="w-4 h-4 text-danger shrink-0" />
            SOS ({helpAlerts.length}) : {helpAlerts.map((a) => a.pseudo || a.firstName).join(', ')}
          </span>
          <button
            type="button"
            onClick={() => setTab('comms')}
            className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-xs shrink-0"
          >
            Voir
          </button>
        </div>
      )}

      <main className="flex-1 p-3 pb-24 space-y-3">
        {tab === 'map' && (
          <div className="space-y-3">
            <div className="h-[52vh] rounded-xl overflow-hidden border border-violet/30">
              <GameMap
                players={game.players || []}
                currentUserId={user.id}
                zone={game.zone}
                zoneNow={game.zoneNow}
                points={[
                  ...(game.rallyPoint ? [{ key: 'rally', ...game.rallyPoint, emoji: '📍', color: '#00e5ff', label: 'Ralliement' }] : []),
                  ...(game.extraction ? [{ key: 'extraction', ...game.extraction, emoji: '🚁', color: '#a855f7', label: 'Extraction' }] : []),
                  ...(game.reunionPoint || game.manualReunionPoint ? [{ key: 'reunion', ...(game.reunionPoint || game.manualReunionPoint), emoji: '🤝', color: '#22c55e', label: 'Retrouvailles' }] : []),
                ]}
                lastPingAt={game.lastPingAt}
                traces={game.revealed ? traces : null}
                alerts={helpAlerts.map((a) => ({ ...a, kind: 'help' }))}
                onMapClick={handleMapClick}
              />
            </div>

            {game.status === 'lobby' && (
              <button type="button" onClick={actions.startGame} className="btn-cyber btn-primary w-full min-h-12">
                <Play className="w-4 h-4" /> Lancer la partie
              </button>
            )}

            {game.status === 'running' && (
              <div className="space-y-2">
                <button type="button" onClick={() => actions.forcePing()} className="btn-cyber btn-primary w-full min-h-12">
                  <Radar className="w-4 h-4" /> Ping global immédiat
                </button>
                <button type="button" onClick={actions.shrinkZone} className="btn-cyber btn-admin w-full min-h-12">
                  <Shrink className="w-4 h-4" /> Réduire la zone
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setPickZone(!pickZone)}
              className={`btn-cyber w-full min-h-11 text-xs ${pickZone ? 'btn-primary' : 'btn-ghost'}`}
            >
              {pickZone ? 'Touche la carte pour placer la zone...' : 'Redéfinir le centre de zone'}
            </button>
          </div>
        )}

        {tab === 'players' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un joueur..."
                className="neon-input w-full pl-9 text-sm"
              />
            </div>

            <div className="space-y-2">
              {players.map((p) => (
                <div key={p.userId} className="panel p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{p.pseudo || p.firstName}</p>
                      <p className="text-[11px] text-muted">{p.firstName} {p.lastName}</p>
                    </div>
                    {game.status !== 'lobby' && (
                      <span className={`badge ${p.gameRole === 'hunted' ? 'badge-danger' : 'badge-cyan'}`}>
                        {p.gameRole === 'hunted' ? 'Chassé' : 'Chasseur'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {p.phone && (
                      <a href={`tel:${p.phone}`} className="btn-cyber btn-ghost min-h-11 text-xs text-cyan">
                        <Phone className="w-4 h-4" /> Appeler
                      </a>
                    )}
                    {game.status === 'running' && p.gameRole === 'hunted' && !p.eliminated && !p.extracted && (
                      <button type="button" onClick={() => actions.forcePing(p.userId)} className="btn-cyber btn-ghost min-h-11 text-xs">
                        <Radar className="w-4 h-4" /> Ping ciblé
                      </button>
                    )}
                    {game.status === 'running' && !p.extracted && (
                      p.eliminated ? (
                        <button type="button" onClick={() => actions.reinstatePlayer(p.userId)} className="btn-cyber btn-primary min-h-11 text-xs col-span-2">
                          <RotateCcw className="w-4 h-4" /> Réintégrer
                        </button>
                      ) : (
                        <ConfirmButton
                          onConfirm={() => actions.eliminatePlayer(p.userId)}
                          confirmLabel="Confirmer l’élimination ?"
                          className="btn-cyber btn-danger min-h-11 text-xs col-span-2"
                        >
                          <UserX className="w-4 h-4" /> Éliminer
                        </ConfirmButton>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'comms' && (
          <div className="space-y-3">
            {helpAlerts.map((a) => (
              <div key={a.userId} className="panel border-danger/60 bg-danger/10 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-danger">
                  <LifeBuoy className="w-4 h-4" /> SOS de {a.pseudo || a.firstName}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {a.phone && (
                    <a href={`tel:${a.phone}`} className="btn-cyber btn-danger min-h-11 text-xs">
                      <Phone className="w-4 h-4" /> Appeler
                    </a>
                  )}
                  <button type="button" onClick={() => actions.clearHelp(a.userId)} className="btn-cyber btn-ghost min-h-11 text-xs">
                    Lever SOS
                  </button>
                </div>
              </div>
            ))}

            <form onSubmit={handleAnnounce} className="panel p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Megaphone className="w-4 h-4 text-cyan" /> Annonce rapide
              </div>
              <textarea
                value={announceBody}
                onChange={(e) => setAnnounceBody(e.target.value)}
                placeholder="Message à tous les joueurs..."
                rows={2}
                maxLength={400}
                className="neon-input w-full text-sm"
              />
              <button type="submit" className="btn-cyber btn-primary w-full min-h-11 text-xs">
                Envoyer l’annonce
              </button>
            </form>

            {commsSlot}

            {game.status === 'running' && (
              <div className="mt-6 pt-4 border-t border-danger/30 space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-muted font-semibold">Zone critique</p>
                <ConfirmButton
                  onConfirm={actions.finishGame}
                  confirmLabel="Confirmer l’arrêt ?"
                  className="btn-cyber btn-danger w-full min-h-11 text-xs"
                >
                  <Square className="w-4 h-4" /> Arrêter la partie
                </ConfirmButton>
              </div>
            )}
            {game.status === 'finished' && !game.revealed && (
              <button type="button" onClick={actions.revealGame} className="btn-cyber btn-primary w-full min-h-11 text-xs">
                <Eye className="w-4 h-4" /> Révéler les tracés
              </button>
            )}
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-[1500] bg-panel/95 backdrop-blur-md border-t border-violet/30 max-w-md mx-auto grid grid-cols-3">
        <button
          type="button"
          onClick={() => setTab('map')}
          className={`py-3 flex flex-col items-center gap-1 text-[11px] cursor-pointer ${tab === 'map' ? 'text-cyan' : 'text-muted'}`}
        >
          <MapPin className="w-4 h-4" /> Carte et zone
        </button>
        <button
          type="button"
          onClick={() => setTab('players')}
          className={`py-3 flex flex-col items-center gap-1 text-[11px] cursor-pointer ${tab === 'players' ? 'text-cyan' : 'text-muted'}`}
        >
          <Users className="w-4 h-4" /> Joueurs
        </button>
        <button
          type="button"
          onClick={() => setTab('comms')}
          className={`relative py-3 flex flex-col items-center gap-1 text-[11px] cursor-pointer ${tab === 'comms' ? 'text-cyan' : 'text-muted'}`}
        >
          <Megaphone className="w-4 h-4" /> Comms
          {helpAlerts.length > 0 && (
            <span className="absolute top-1.5 right-6 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center">
              {helpAlerts.length}
            </span>
          )}
        </button>
      </nav>
    </div>
  );
}
