import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneCall, PhoneOff, Video, Volume2, VolumeX, Maximize2, X } from 'lucide-react';

function MediaStreamPlayer({ stream, muted, videoOnly = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream) {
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

  return (
    <div className="card-sub p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">Radio et vidéo (WebRTC)</span>
        {!rtc.joined ? (
          <button type="button" onClick={rtc.joinRtc} className="btn-cyber btn-primary px-3 min-h-9 text-xs inline-flex items-center gap-1.5">
            <PhoneCall className="w-3.5 h-3.5" /> Activer radio
          </button>
        ) : (
          <button type="button" onClick={rtc.leaveRtc} className="btn-cyber btn-danger px-3 min-h-9 text-xs inline-flex items-center gap-1.5">
            <PhoneOff className="w-3.5 h-3.5" /> Couper
          </button>
        )}
      </div>

      {rtc.rtcError && (
        <p className="text-[11px] text-danger">{rtc.rtcError}</p>
      )}

      {rtc.joined && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => rtc.toggleMic()}
            className={`btn-cyber flex-1 min-h-10 text-xs ${rtc.micOpen ? 'btn-primary' : 'btn-ghost'}`}
          >
            {rtc.micOpen ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {rtc.micOpen ? 'Micro GM ouvert' : 'Micro GM coupé'}
          </button>
        </div>
      )}

      {rtc.peers.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted">En ligne ({rtc.peers.length})</p>
          {rtc.peers.map((peer) => {
            const p = playerMap.get(peer.userId);
            const name = p?.pseudo || p?.firstName || 'Joueur';
            const stream = rtc.remoteStreams[peer.userId];
            const isMuted = Boolean(rtc.localMuted[peer.userId]);
            const hasVideo = Boolean(stream && stream.getVideoTracks().length > 0 && peer.videoOpen);

            return (
              <div key={peer.userId} className="rounded-lg bg-deep/60 border border-violet/20 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink truncate">
                    {name} {peer.micOpen ? '🎙️' : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => rtc.toggleLocalMute(peer.userId)}
                      className="p-1.5 rounded text-muted hover:text-ink cursor-pointer"
                      title={isMuted ? 'Rétablir le son' : 'Couper le micro localement'}
                    >
                      {isMuted ? <VolumeX className="w-3.5 h-3.5 text-danger" /> : <Volume2 className="w-3.5 h-3.5 text-cyan" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => rtc.requestVideo(peer.userId)}
                      className="p-1.5 rounded text-muted hover:text-cyan cursor-pointer"
                      title="Demander la vidéo"
                    >
                      <Video className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {stream && <MediaStreamPlayer stream={stream} muted={isMuted} />}
                {hasVideo && (
                  <div className="relative rounded overflow-hidden border border-cyan/30">
                    <MediaStreamPlayer stream={stream} muted={true} videoOnly className="w-full h-32 object-cover" />
                    <button
                      type="button"
                      onClick={() => setExpandedUserId(peer.userId)}
                      className="absolute top-1.5 right-1.5 p-1 rounded bg-deep/80 text-ink cursor-pointer"
                      title="Plein écran"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {expandedUserId && rtc.remoteStreams[expandedUserId] && (
        <div className="fixed inset-0 z-[2500] bg-deep/95 flex items-center justify-center p-4" onClick={() => setExpandedUserId(null)}>
          <button
            type="button"
            onClick={() => setExpandedUserId(null)}
            className="btn-cyber btn-ghost absolute top-4 right-4 p-2 min-h-11 min-w-11"
          >
            <X className="w-5 h-5" />
          </button>
          <MediaStreamPlayer
            stream={rtc.remoteStreams[expandedUserId]}
            muted={Boolean(rtc.localMuted[expandedUserId])}
            videoOnly
            className="max-w-full max-h-[85vh] rounded-xl border border-cyan/40"
          />
        </div>
      )}
    </div>
  );
}
