import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneCall, PhoneOff, Radio, Video, Volume2, VolumeX, Maximize2, X } from 'lucide-react';

function MediaStreamPlayer({ stream, muted, videoOnly = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    // Débloque la lecture audio/vidéo WebRTC sur iOS/Android
    el.play?.().catch(() => {});
  }, [stream, muted]);

  if (videoOnly) {
    return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
  }
  return <audio ref={ref} autoPlay playsInline muted={muted} />;
}

export default function GmCommsPanel({ rtc, players = [] }) {
  const [expandedUserId, setExpandedUserId] = useState(null);

  const playerMap = new Map(players.map((p) => [p.userId, p]));
  const peers = rtc.peers || [];
  const peerMap = new Map(peers.map((p) => [p.userId, p]));
  const remoteStreams = rtc.remoteStreams || {};
  const localMuted = rtc.localMuted || {};
  const callActive = Boolean(rtc.joined || peers.length > 0);
  const targetPlayer = rtc.targetUserId ? playerMap.get(rtc.targetUserId) : null;
  const targetName = targetPlayer ? targetPlayer.pseudo || targetPlayer.firstName : null;

  return (
    <div className="card-sub p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-medium text-ink block">Radio GM & assistance (WebRTC)</span>
          <span className="text-[11px] text-muted">
            {rtc.micOpen && targetName
              ? `Appel privé en cours avec ${targetName}`
              : rtc.micOpen
                ? 'Micro ouvert : tous les participants connectés vous entendent'
                : targetName
                  ? `Cible sélectionnée : ${targetName} (appel privé)`
                  : rtc.joined
                    ? 'Canal ouvert — coupe l’appel dès l’échange terminé'
                    : peers.length > 0
                      ? `${peers.length} participant(s) connecté(s) sur le canal`
                      : 'Diffusion globale ou appel privé 1-à-1'}
          </span>
        </div>
        {rtc.micOpen ? (
          <span className="badge badge-danger animate-pulse shrink-0">{targetName ? 'Privé' : 'Radio ouverte'}</span>
        ) : rtc.joined ? (
          <span className="badge badge-cyan shrink-0">En appel</span>
        ) : null}
      </div>

      {rtc.targetUserId && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-violet/40 bg-violet/10 px-2.5 py-2 text-xs">
          <span className="font-semibold text-ink truncate">
            Appel privé : {targetName || 'Joueur'}
          </span>
          <button
            type="button"
            onClick={() => rtc.setAudioTarget?.(null)}
            className="btn-cyber btn-ghost min-h-[36px] px-2.5 text-[11px] shrink-0"
          >
            Revenir à tous
          </button>
        </div>
      )}

      {/* Mise en avant du micro GM (diffusion en direct / décompte ou privé) */}
      <div
        className={`rounded-xl p-2.5 border space-y-2 transition ${
          rtc.micOpen
            ? 'border-danger/70 bg-danger/15 shadow-[0_0_20px_rgba(255,42,95,0.22)]'
            : 'border-cyan/35 bg-cyan/5'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-ink flex items-center gap-1.5">
            <Radio className={`w-4 h-4 shrink-0 ${rtc.micOpen ? 'text-danger animate-pulse' : 'text-cyan'}`} />
            {rtc.micOpen
              ? targetName
                ? `Privé avec ${targetName} — En direct`
                : 'Radio ouverte — En direct'
              : targetName
                ? `Parler à ${targetName} en privé`
                : 'Parler à tous / Décompte en direct'}
          </span>
          {rtc.micOpen && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-danger shrink-0">
              <span className="w-2 h-2 rounded-full bg-danger animate-pulse" />
              Live
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => rtc.toggleMic()}
          aria-pressed={Boolean(rtc.micOpen)}
          className={`btn-cyber w-full min-h-[48px] px-3 text-xs font-bold inline-flex items-center justify-center gap-2 ${
            rtc.micOpen ? 'btn-danger' : 'btn-primary'
          }`}
        >
          {rtc.micOpen ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
          {rtc.micOpen
            ? 'Couper le micro GM'
            : targetName
              ? `Parler en privé à ${targetName}`
              : 'Parler à tous / Décompte en direct'}
        </button>
      </div>

      {!rtc.joined && (
        <button
          type="button"
          onClick={() => rtc.joinRtc()}
          className="btn-cyber btn-ghost w-full min-h-[44px] px-3 text-xs inline-flex items-center justify-center gap-2"
        >
          <PhoneCall className="w-4 h-4 shrink-0" /> Ouvrir l’assistance audio/vidéo (écoute)
        </button>
      )}

      {rtc.rtcError && (
        <p className="text-[11px] text-danger">{rtc.rtcError}</p>
      )}

      {callActive && (
        <button
          type="button"
          onClick={() => rtc.hangup()}
          className="btn-cyber btn-danger w-full min-h-[44px] px-3 text-xs inline-flex items-center justify-center gap-2 font-semibold"
        >
          <PhoneOff className="w-4 h-4 shrink-0" /> Raccrocher / Terminer l’appel
        </button>
      )}

      {players.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] text-muted">
            Appeler un joueur en privé ({peers.length} en ligne)
          </p>
          {players.map((p) => {
            const peer = peerMap.get(p.userId);
            const name = p?.pseudo || p?.firstName || 'Joueur';
            const stream = remoteStreams[p.userId];
            const isMuted = Boolean(localMuted[p.userId]);
            const isTargeted = rtc.targetUserId === p.userId;
            const hasVideo = Boolean(stream && stream.getVideoTracks().length > 0 && peer?.videoOpen);

            return (
              <div
                key={p.userId}
                className={`rounded-lg border p-2 space-y-2 ${
                  isTargeted ? 'bg-violet/15 border-violet/50' : 'bg-deep/60 border-violet/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink truncate">
                    {name} {peer?.micOpen ? '(Micro)' : peer ? '(En ligne)' : ''}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => (isTargeted ? rtc.setAudioTarget?.(null) : rtc.callPlayer?.(p.userId))}
                      className={`btn-cyber min-h-[44px] px-2.5 text-[11px] inline-flex items-center gap-1 ${
                        isTargeted ? 'btn-primary' : 'btn-ghost'
                      }`}
                      title={isTargeted ? 'Revenir à la diffusion globale' : `Appeler ${name} en privé`}
                      aria-label={isTargeted ? `Terminer l’appel privé avec ${name}` : `Appeler ${name} en privé`}
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      {isTargeted ? 'En privé' : 'Appeler'}
                    </button>
                    {peer && (
                      <button
                        type="button"
                        onClick={() => rtc.toggleLocalMute(p.userId)}
                        className="btn-cyber btn-ghost min-h-[44px] min-w-[44px] p-0 flex items-center justify-center"
                        title={isMuted ? 'Rétablir le son' : 'Couper le son localement'}
                        aria-label={isMuted ? `Rétablir le son de ${name}` : `Couper le son de ${name}`}
                      >
                        {isMuted ? <VolumeX className="w-4 h-4 text-danger" /> : <Volume2 className="w-4 h-4 text-cyan" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => rtc.requestVideo(p.userId)}
                      className="btn-cyber btn-ghost min-h-[44px] min-w-[44px] p-0 flex items-center justify-center"
                      title="Demander la vidéo"
                      aria-label={`Demander la vidéo à ${name}`}
                    >
                      <Video className="w-4 h-4 text-cyan" />
                    </button>
                  </div>
                </div>
                {stream && <MediaStreamPlayer stream={stream} muted={isMuted} />}
                {hasVideo && (
                  <div className="relative rounded overflow-hidden border border-cyan/30">
                    <MediaStreamPlayer stream={stream} muted={true} videoOnly className="w-full h-36 object-cover" />
                    <button
                      type="button"
                      onClick={() => setExpandedUserId(peer.userId)}
                      className="absolute top-1.5 right-1.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-deep/80 text-ink cursor-pointer"
                      title="Plein écran"
                      aria-label={`Agrandir la vidéo de ${name}`}
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {expandedUserId && remoteStreams[expandedUserId] && (
        <div className="fixed inset-0 z-[2500] bg-deep/95 flex items-center justify-center p-4" onClick={() => setExpandedUserId(null)}>
          <button
            type="button"
            onClick={() => setExpandedUserId(null)}
            className="btn-cyber btn-ghost absolute top-4 right-4 p-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Fermer la vidéo plein écran"
          >
            <X className="w-5 h-5" />
          </button>
          <MediaStreamPlayer
            stream={remoteStreams[expandedUserId]}
            muted={Boolean(localMuted[expandedUserId])}
            videoOnly
            className="max-w-full max-h-[85vh] rounded-xl border border-cyan/40"
          />
        </div>
      )}
    </div>
  );
}
