import { useCallback, useEffect, useRef, useState } from 'react';

const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function useRtcStar({ socket, gameId, userId, gmUserId, isGm }) {
  const [joined, setJoined] = useState(false);
  const [peers, setPeers] = useState([]);
  const [micOpen, setMicOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [videoRequestPending, setVideoRequestPending] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [localMuted, setLocalMuted] = useState({});
  const [rtcError, setRtcError] = useState('');

  const pcsRef = useRef(new Map());
  const localAudioTrackRef = useRef(null);
  const localVideoTrackRef = useRef(null);
  const localStreamRef = useRef(null);

  const ensureLocalStream = useCallback(async ({ audio = true, video = false } = {}) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Micro ou caméra non pris en charge par ce navigateur.');
    }
    if (!localStreamRef.current) {
      localStreamRef.current = new MediaStream();
    }
    if (audio && !localAudioTrackRef.current) {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const track = s.getAudioTracks()[0];
      if (track) {
        track.enabled = false;
        localAudioTrackRef.current = track;
        localStreamRef.current.addTrack(track);
        for (const pc of pcsRef.current.values()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }
    }
    if (video && !localVideoTrackRef.current) {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
      const track = s.getVideoTracks()[0];
      if (track) {
        localVideoTrackRef.current = track;
        localStreamRef.current.addTrack(track);
        for (const pc of pcsRef.current.values()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }
    }
    return localStreamRef.current;
  }, []);

  const getOrCreatePc = useCallback((targetId, initiator) => {
    if (pcsRef.current.has(targetId)) return pcsRef.current.get(targetId);
    const pc = new RTCPeerConnection(RTC_CONFIG);

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && socket) {
        socket.emit('rtc:ice', { gameId, targetUserId: targetId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0] || new MediaStream([e.track]);
      setRemoteStreams((prev) => ({ ...prev, [targetId]: stream }));
    };

    pc.onnegotiationneeded = async () => {
      if (!initiator || !socket) return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('rtc:offer', { gameId, targetUserId: targetId, sdp: pc.localDescription });
      } catch {
        // ignore
      }
    };

    pcsRef.current.set(targetId, pc);
    return pc;
  }, [gameId, socket]);

  useEffect(() => {
    if (!socket) return undefined;

    function onPeers({ peers: list }) {
      setPeers(list || []);
      if (joined && !isGm && gmUserId && (list || []).some((p) => p.userId === gmUserId)) {
        const pc = getOrCreatePc(gmUserId, true);
        if (pc.signalingState === 'stable' && !pc.localDescription) {
          pc.createOffer()
            .then((offer) => pc.setLocalDescription(offer))
            .then(() => socket.emit('rtc:offer', { gameId, targetUserId: gmUserId, sdp: pc.localDescription }))
            .catch(() => {});
        }
      }
    }

    async function onOffer({ fromUserId, sdp }) {
      try {
        const pc = getOrCreatePc(fromUserId, false);
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('rtc:answer', { gameId, targetUserId: fromUserId, sdp: pc.localDescription });
      } catch {
        // ignore
      }
    }

    async function onAnswer({ fromUserId, sdp }) {
      const pc = pcsRef.current.get(fromUserId);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      } catch {
        // ignore
      }
    }

    async function onIce({ fromUserId, candidate }) {
      const pc = pcsRef.current.get(fromUserId);
      if (!pc || !candidate) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore
      }
    }

    function onVideoRequested() {
      setVideoRequestPending(true);
    }

    socket.on('rtc:peers', onPeers);
    socket.on('rtc:offer', onOffer);
    socket.on('rtc:answer', onAnswer);
    socket.on('rtc:ice', onIce);
    socket.on('rtc:videoRequested', onVideoRequested);

    return () => {
      socket.off('rtc:peers', onPeers);
      socket.off('rtc:offer', onOffer);
      socket.off('rtc:answer', onAnswer);
      socket.off('rtc:ice', onIce);
      socket.off('rtc:videoRequested', onVideoRequested);
    };
  }, [socket, gameId, joined, isGm, gmUserId, getOrCreatePc]);

  const leaveRtc = useCallback(() => {
    socket?.emit('rtc:leave', { gameId });
    for (const pc of pcsRef.current.values()) pc.close();
    pcsRef.current.clear();
    localAudioTrackRef.current?.stop();
    localVideoTrackRef.current?.stop();
    localAudioTrackRef.current = null;
    localVideoTrackRef.current = null;
    localStreamRef.current = null;
    setRemoteStreams({});
    setMicOpen(false);
    setVideoOpen(false);
    setJoined(false);
  }, [gameId, socket]);

  useEffect(() => () => leaveRtc(), [leaveRtc]);

  const joinRtc = useCallback(async () => {
    setRtcError('');
    try {
      await ensureLocalStream({ audio: true, video: false });
      socket?.emit('rtc:join', { gameId });
      setJoined(true);
    } catch (err) {
      setRtcError(err.message || 'Impossible d’activer le micro.');
    }
  }, [ensureLocalStream, gameId, socket]);

  const toggleMic = useCallback(async (forceValue) => {
    if (!joined) await joinRtc();
    const next = typeof forceValue === 'boolean' ? forceValue : !micOpen;
    if (localAudioTrackRef.current) {
      localAudioTrackRef.current.enabled = next;
    }
    setMicOpen(next);
    socket?.emit('rtc:state', { gameId, micOpen: next, videoOpen });
  }, [gameId, joined, joinRtc, micOpen, socket, videoOpen]);

  const toggleVideo = useCallback(async (forceValue) => {
    setRtcError('');
    const next = typeof forceValue === 'boolean' ? forceValue : !videoOpen;
    try {
      if (next) {
        if (!joined) await joinRtc();
        await ensureLocalStream({ audio: true, video: true });
        if (localVideoTrackRef.current) localVideoTrackRef.current.enabled = true;
      } else if (localVideoTrackRef.current) {
        localVideoTrackRef.current.enabled = false;
      }
      setVideoOpen(next);
      setVideoRequestPending(false);
      socket?.emit('rtc:state', { gameId, micOpen, videoOpen: next });
      if (next && !isGm && gmUserId) {
        const pc = getOrCreatePc(gmUserId, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket?.emit('rtc:offer', { gameId, targetUserId: gmUserId, sdp: pc.localDescription });
      }
    } catch (err) {
      setRtcError(err.message || 'Impossible d’activer la caméra.');
    }
  }, [ensureLocalStream, gameId, getOrCreatePc, gmUserId, isGm, joined, joinRtc, micOpen, socket, videoOpen]);

  const requestVideo = useCallback((targetUserId) => {
    socket?.emit('rtc:requestVideo', { gameId, targetUserId });
  }, [gameId, socket]);

  const toggleLocalMute = useCallback((targetUserId) => {
    setLocalMuted((prev) => ({ ...prev, [targetUserId]: !prev[targetUserId] }));
  }, []);

  return {
    joined,
    peers: peers.filter((p) => p.userId !== userId),
    micOpen,
    videoOpen,
    videoRequestPending,
    dismissVideoRequest: () => setVideoRequestPending(false),
    remoteStreams,
    localMuted,
    rtcError,
    joinRtc,
    leaveRtc,
    toggleMic,
    toggleVideo,
    requestVideo,
    toggleLocalMute,
  };
}
