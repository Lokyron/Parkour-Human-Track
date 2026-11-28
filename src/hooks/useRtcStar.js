import { useCallback, useEffect, useRef, useState } from 'react';

const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

// Ferme proprement une RTCPeerConnection et détache ses callbacks.
function closePeerConnection(pc) {
  if (!pc) return;
  pc.onicecandidate = null;
  pc.ontrack = null;
  pc.onnegotiationneeded = null;
  try {
    pc.close();
  } catch {
    // ignore
  }
}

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

  // Refs synchronisées pour éviter les fermetures obsolètes et les réabonnements socket.
  const joinedRef = useRef(false);
  const micOpenRef = useRef(false);
  const videoOpenRef = useRef(false);
  const peersRef = useRef([]);
  const socketRef = useRef(socket);
  const gameIdRef = useRef(gameId);
  const gmUserIdRef = useRef(gmUserId);
  const isGmRef = useRef(isGm);

  socketRef.current = socket;
  gameIdRef.current = gameId;
  gmUserIdRef.current = gmUserId;
  isGmRef.current = isGm;

  const cleanupPeer = useCallback((targetUserId) => {
    if (!targetUserId) return;
    const pc = pcsRef.current.get(targetUserId);
    if (pc) {
      closePeerConnection(pc);
      pcsRef.current.delete(targetUserId);
    }
    setRemoteStreams((prev) => {
      if (!(targetUserId in prev)) return prev;
      const next = { ...prev };
      delete next[targetUserId];
      return next;
    });
  }, []);

  // Capture micro/caméra uniquement à la demande (via joinRtc ou toggleVideo(true)).
  const ensureLocalStream = useCallback(async ({ audio = true, video = false } = {}) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Micro ou caméra non pris en charge par ce navigateur.');
    }
    if (!localStreamRef.current) {
      localStreamRef.current = new MediaStream();
    }

    const acquiredAudioHere = Boolean(audio && !localAudioTrackRef.current);
    try {
      if (audio && !localAudioTrackRef.current) {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        const track = s.getAudioTracks()[0];
        if (track) {
          track.enabled = micOpenRef.current;
          localAudioTrackRef.current = track;
          localStreamRef.current.addTrack(track);
          for (const pc of pcsRef.current.values()) {
            pc.addTrack(track, localStreamRef.current);
          }
        }
      }
      if (video && !localVideoTrackRef.current) {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'environment' },
        });
        const track = s.getVideoTracks()[0];
        if (track) {
          track.enabled = true;
          localVideoTrackRef.current = track;
          localStreamRef.current.addTrack(track);
          for (const pc of pcsRef.current.values()) {
            pc.addTrack(track, localStreamRef.current);
          }
        }
      }
      return localStreamRef.current;
    } catch (err) {
      // Si l'appel initial échoue à mi-chemin, on libère le micro éventuellement acquis.
      if (!joinedRef.current && acquiredAudioHere && localAudioTrackRef.current) {
        try {
          localAudioTrackRef.current.stop();
        } catch {
          // ignore
        }
        try {
          localStreamRef.current?.removeTrack(localAudioTrackRef.current);
        } catch {
          // ignore
        }
        localAudioTrackRef.current = null;
      }
      if (!joinedRef.current && localStreamRef.current && localStreamRef.current.getTracks().length === 0) {
        localStreamRef.current = null;
      }
      throw err;
    }
  }, []);

  // Stoppe immédiatement la piste vidéo et la retire du flux local et des pairs WebRTC.
  const stopLocalVideo = useCallback(() => {
    const track = localVideoTrackRef.current;
    if (!track) return;
    try {
      track.stop();
    } catch {
      // ignore
    }
    if (localStreamRef.current) {
      try {
        localStreamRef.current.removeTrack(track);
      } catch {
        // ignore
      }
    }
    for (const pc of pcsRef.current.values()) {
      for (const sender of pc.getSenders()) {
        if (sender.track === track || sender.track?.kind === 'video') {
          if (typeof pc.removeTrack === 'function') {
            try {
              pc.removeTrack(sender);
            } catch {
              // ignore
            }
          }
          if (sender.track !== null && typeof sender.replaceTrack === 'function') {
            sender.replaceTrack(null).catch(() => {});
          }
        }
      }
    }
    localVideoTrackRef.current = null;
  }, []);

  const getOrCreatePc = useCallback((targetId, initiator) => {
    if (pcsRef.current.has(targetId)) return pcsRef.current.get(targetId);
    const pc = new RTCPeerConnection(RTC_CONFIG);

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        if (track.readyState !== 'ended') {
          pc.addTrack(track, localStreamRef.current);
        }
      }
    }

    pc.onicecandidate = (e) => {
      const sock = socketRef.current;
      if (e.candidate && sock) {
        sock.emit('rtc:ice', {
          gameId: gameIdRef.current,
          targetUserId: targetId,
          candidate: e.candidate,
        });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0] || new MediaStream([e.track]);
      setRemoteStreams((prev) => ({ ...prev, [targetId]: stream }));
    };

    pc.onnegotiationneeded = async () => {
      const sock = socketRef.current;
      if (!initiator || !sock) return;
      if (pc.signalingState !== 'stable' || pc._makingOffer) return;
      try {
        pc._makingOffer = true;
        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') return;
        await pc.setLocalDescription(offer);
        sock.emit('rtc:offer', {
          gameId: gameIdRef.current,
          targetUserId: targetId,
          sdp: pc.localDescription,
        });
      } catch {
        // ignore
      } finally {
        pc._makingOffer = false;
      }
    };

    pcsRef.current.set(targetId, pc);
    return pc;
  }, []);

  const connectToGmIfReady = useCallback((peerList) => {
    const sock = socketRef.current;
    const gmId = gmUserIdRef.current;
    if (!sock || !joinedRef.current || isGmRef.current || !gmId) return;
    if (!peerList.some((p) => p.userId === gmId)) return;

    const pc = getOrCreatePc(gmId, true);
    if (pc.signalingState === 'stable' && !pc.localDescription && !pc._makingOffer) {
      pc._makingOffer = true;
      pc.createOffer()
        .then((offer) => {
          if (pc.signalingState !== 'stable') return null;
          return pc.setLocalDescription(offer);
        })
        .then((desc) => {
          if (desc !== null && pc.localDescription) {
            sock.emit('rtc:offer', {
              gameId: gameIdRef.current,
              targetUserId: gmId,
              sdp: pc.localDescription,
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          pc._makingOffer = false;
        });
    }
  }, [getOrCreatePc]);

  useEffect(() => {
    if (!socket) return undefined;

    function onPeers({ peers: list } = {}) {
      const nextList = Array.isArray(list) ? list : [];
      const nextIds = new Set(nextList.map((p) => p.userId));
      for (const prevPeer of peersRef.current) {
        if (prevPeer?.userId && !nextIds.has(prevPeer.userId)) {
          cleanupPeer(prevPeer.userId);
        }
      }
      peersRef.current = nextList;
      setPeers(nextList);
      connectToGmIfReady(nextList);
    }

    function onPeerLeft({ userId: leftUserId } = {}) {
      if (!leftUserId) return;
      cleanupPeer(leftUserId);
      peersRef.current = peersRef.current.filter((p) => p.userId !== leftUserId);
      setPeers((prev) => prev.filter((p) => p.userId !== leftUserId));
    }

    async function onOffer({ fromUserId, sdp }) {
      try {
        const pc = getOrCreatePc(fromUserId, false);
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('rtc:answer', {
          gameId: gameIdRef.current,
          targetUserId: fromUserId,
          sdp: pc.localDescription,
        });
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
    socket.on('rtc:peerLeft', onPeerLeft);
    socket.on('rtc:offer', onOffer);
    socket.on('rtc:answer', onAnswer);
    socket.on('rtc:ice', onIce);
    socket.on('rtc:videoRequested', onVideoRequested);

    return () => {
      socket.off('rtc:peers', onPeers);
      socket.off('rtc:peerLeft', onPeerLeft);
      socket.off('rtc:offer', onOffer);
      socket.off('rtc:answer', onAnswer);
      socket.off('rtc:ice', onIce);
      socket.off('rtc:videoRequested', onVideoRequested);
    };
  }, [socket, cleanupPeer, connectToGmIfReady, getOrCreatePc]);

  // Si gmUserId est reçu après rtc:peers alors que le joueur vient de rejoindre.
  useEffect(() => {
    connectToGmIfReady(peersRef.current);
  }, [gmUserId, isGm, gameId, connectToGmIfReady]);

  const leaveRtc = useCallback(() => {
    socketRef.current?.emit('rtc:leave', { gameId: gameIdRef.current });
    for (const pc of pcsRef.current.values()) {
      closePeerConnection(pc);
    }
    pcsRef.current.clear();

    try {
      localAudioTrackRef.current?.stop();
    } catch {
      // ignore
    }
    try {
      localVideoTrackRef.current?.stop();
    } catch {
      // ignore
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }

    localAudioTrackRef.current = null;
    localVideoTrackRef.current = null;
    localStreamRef.current = null;
    joinedRef.current = false;
    micOpenRef.current = false;
    videoOpenRef.current = false;
    setRemoteStreams({});
    setMicOpen(false);
    setVideoOpen(false);
    setVideoRequestPending(false);
    setJoined(false);
  }, []);

  useEffect(() => () => {
    if (
      joinedRef.current ||
      pcsRef.current.size > 0 ||
      localAudioTrackRef.current ||
      localVideoTrackRef.current
    ) {
      leaveRtc();
    }
  }, [leaveRtc]);

  const joinRtc = useCallback(async () => {
    setRtcError('');
    if (joinedRef.current && localAudioTrackRef.current) return true;
    try {
      await ensureLocalStream({ audio: true, video: false });
      joinedRef.current = true;
      setJoined(true);
      socketRef.current?.emit('rtc:join', { gameId: gameIdRef.current });
      return true;
    } catch (err) {
      setRtcError(err.message || 'Impossible d’activer le micro.');
      return false;
    }
  }, [ensureLocalStream]);

  const toggleMic = useCallback(async (forceValue) => {
    if (!joinedRef.current) {
      if (forceValue === false) return;
      const ok = await joinRtc();
      if (!ok) return;
    }
    const next = typeof forceValue === 'boolean' ? forceValue : !micOpenRef.current;
    if (localAudioTrackRef.current) {
      localAudioTrackRef.current.enabled = next;
    }
    micOpenRef.current = next;
    setMicOpen(next);
    socketRef.current?.emit('rtc:state', {
      gameId: gameIdRef.current,
      micOpen: next,
      videoOpen: videoOpenRef.current,
    });
  }, [joinRtc]);

  const toggleVideo = useCallback(async (forceValue) => {
    setRtcError('');
    const next = typeof forceValue === 'boolean' ? forceValue : !videoOpenRef.current;
    try {
      if (next) {
        const wasJoined = joinedRef.current;
        await ensureLocalStream({ audio: true, video: true });
        if (localVideoTrackRef.current) {
          localVideoTrackRef.current.enabled = true;
        }
        if (!wasJoined) {
          joinedRef.current = true;
          setJoined(true);
          socketRef.current?.emit('rtc:join', { gameId: gameIdRef.current });
        }
        videoOpenRef.current = true;
        setVideoOpen(true);
        setVideoRequestPending(false);
        socketRef.current?.emit('rtc:state', {
          gameId: gameIdRef.current,
          micOpen: micOpenRef.current,
          videoOpen: true,
        });
        connectToGmIfReady(peersRef.current);
      } else {
        stopLocalVideo();
        videoOpenRef.current = false;
        setVideoOpen(false);
        if (joinedRef.current) {
          socketRef.current?.emit('rtc:state', {
            gameId: gameIdRef.current,
            micOpen: micOpenRef.current,
            videoOpen: false,
          });
        }
      }
    } catch (err) {
      setRtcError(err.message || 'Impossible d’activer la caméra.');
    }
  }, [connectToGmIfReady, ensureLocalStream, stopLocalVideo]);

  const requestVideo = useCallback((targetUserId) => {
    socketRef.current?.emit('rtc:requestVideo', { gameId: gameIdRef.current, targetUserId });
  }, []);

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
    hangup: leaveRtc,
    toggleMic,
    toggleVideo,
    requestVideo,
    toggleLocalMute,
  };
}
