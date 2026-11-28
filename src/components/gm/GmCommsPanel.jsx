import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneCall, PhoneOff, Video, Volume2, VolumeX, Maximize2, X } from 'lucide-react';

function MediaStreamPlayer({ stream, muted, videoOnly = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream;
    }
  }, [stream]);

  if (videoOnly) {
    return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
  }
  return <audio ref={ref} autoPlay muted={muted} />;
}

export default function GmCommsPanel({ rtc, players = [] }) {
  const [expandedUserId, setExpandedUserId] = useState(null);

  const playerMap = new Map(players.map((p) => [p.userId, p]));
  const peers = rtc.peers || [];
  const remoteStreams = rtc.remoteStreams || {};
  const localMuted = rtc.localMuted || {};
  const callActive = Boolean(rtc.joined || peers.length > 0);

  return (
    <div className="card-sub p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-medium text-ink block">Assistance audio / vidéo (WebRTC)</span>
          <span className="text-[11px] text-muted">
            {rtc.joined
              ? 'Canal ouvert — coupe l’appel dès l’échange terminé'
              : peers.length > 0
                ? `${peers.length} participant(s) connecté(s) sur le canal`
                : 'Appel ponctuel à la demande'}
          </span>
        </div>
        {rtc.joined && <span className="badge badge-cyan shrink-0">En appel</span>}
      </div>

      {!rtc.joined && (
        <button
          type="button"
          onClick={() => rtc.joinRtc()}
          className="btn-cyber btn-primary w-full min-h-[44px] px-3 text-xs inline-flex items-center justify-center gap-2"
        >
          <PhoneCall className="w-4 h-4 shrink-0" /> Ouvrir l’assistance audio/vidéo
        </button>
      )}

      {rtc.rtcError && (
        <p className="text-[11px] text-danger">{rtc.rtcError}</p>
      )}

      {rtc.joined && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => rtc.toggleMic()}
            className={`btn-cyber flex-1 min-h-[44px] px-3 text-xs inline-flex items-center justify-center gap-2 ${rtc.micOpen ? 'btn-primary' : 'btn-ghost'}`}
          >
            {rtc.micOpen ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
            {rtc.micOpen ? 'Micro GM ouvert' : 'Micro GM coupé'}
          </button>
        </div>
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

      {peers.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] text-muted">En ligne ({peers.length})</p>
          {peers.map((peer) => {
            const p = playerMap.get(peer.userId);
            const name = p?.pseudo || p?.firstName || 'Joueur';
            const stream = remoteStreams[peer.userId];
            const isMuted = Boolean(localMuted[peer.userId]);
            const hasVideo = Boolean(stream && stream.getVideoTracks().length > 0 && peer.videoOpen);

            return (
              <div key={peer.userId} className="rounded-lg bg-deep/60 border border-violet/20 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink truncate">
                    {name} {peer.micOpen ? '🎙️' : ''}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => rtc.toggleLocalMute(peer.userId)}
                      className="btn-cyber btn-ghost min-h-[44px] min-w-[44px] p-0 flex items-center justify-center"
                      title={isMuted ? 'Rétablir le son' : 'Couper le son localement'}
                      aria-label={isMuted ? `Rétablir le son de ${name}` : `Couper le son de ${name}`}
                    >
                      {isMuted ? <VolumeX className="w-4 h-4 text-danger" /> : <Volume2 className="w-4 h-4 text-cyan" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => rtc.requestVideo(peer.userId)}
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
