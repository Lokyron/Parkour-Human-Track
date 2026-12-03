import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

// Cache module pour ne récupérer la configuration ICE (STUN + TURN) qu'une seule fois en cas de succès.
let cachedRtcConfig = null;
let rtcConfigPromise = null;

async function getRtcConfig() {
  if (cachedRtcConfig) return cachedRtcConfig;
  if (!rtcConfigPromise) {
    rtcConfigPromise = (async () => {
      try {
        if (typeof fetch !== 'function') {
          return DEFAULT_RTC_CONFIG;
        }
        const res = await fetch('/api/rtc-config');
        if (!res.ok) {
          return DEFAULT_RTC_CONFIG;
        }
        const data = await res.json();
        const iceServers =
          Array.isArray(data?.iceServers) && data.iceServers.length > 0
            ? data.iceServers
            : DEFAULT_RTC_CONFIG.iceServers;
        cachedRtcConfig = { iceServers };
        return cachedRtcConfig;
      } catch {
        return DEFAULT_RTC_CONFIG;
      } finally {
        rtcConfigPromise = null;
      }
    })();
  }
  return rtcConfigPromise;
}

// Ferme proprement une RTCPeerConnection et détache ses callbacks.
function closePeerConnection(pc) {
  if (!pc) return;
  pc.onicecandidate = null;
  pc.ontrack = null;
  pc.onnegotiationneeded = null;
  pc.oniceconnectionstatechange = null;
  try {
    pc.close();
  } catch {
    // ignore
  }
}

// Attache une piste locale en réutilisant un transceiver recvonly existant si possible (passage écoute -> micro).
function attachTrackToPc(pc, track, stream) {
  if (track.kind === 'audio' && typeof pc.getTransceivers === 'function') {
    const recvTransceiver = pc.getTransceivers().find(
      (t) =>
        !t.sender?.track &&
        (t.receiver?.track?.kind === 'audio' || t.direction === 'recvonly')
    );
    if (recvTransceiver?.sender) {
      try {
        recvTransceiver.direction = 'sendrecv';
      } catch {
        // ignore
      }
      recvTransceiver.sender.replaceTrack(track).catch(() => {});
      return;
    }
  }
  pc.addTrack(track, stream);
}

export function useRtcStar({ socket, gameId, userId, gmUserId, isGm }) {
  const [joined, setJoined] = useState(false);
  const [listenOnly, setListenOnly] = useState(false);
  const [rtcStatus, setRtcStatus] = useState('idle'); // 'idle' | 'connecting' | 'connected' | 'reconnecting'
  const [peers, setPeers] = useState([]);
  const [micOpen, setMicOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState(null);
  const [incomingCall, setIncomingCall] = useState(false);
  const [videoRequestPending, setVideoRequestPending] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [localMuted, setLocalMuted] = useState({});
  const [rtcError, setRtcError] = useState('');

  const pcsRef = useRef(new Map());
  const creatingPcRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const localAudioTrackRef = useRef(null);
  const localVideoTrackRef = useRef(null);
  const localStreamRef = useRef(null);
  const sessionGenRef = useRef(0);
  const socketDisconnectedRef = useRef(socket?.connected === false);

  // Refs synchronisées pour éviter les fermetures obsolètes et les réabonnements socket.
  const joinedRef = useRef(false);
  const listenOnlyRef = useRef(false);
  const micOpenRef = useRef(false);
  const videoOpenRef = useRef(false);
  const peersRef = useRef([]);
  const socketRef = useRef(socket);
  const gameIdRef = useRef(gameId);
  const userIdRef = useRef(userId);
  const gmUserIdRef = useRef(gmUserId);
  const isGmRef = useRef(isGm);

  socketRef.current = socket;
  gameIdRef.current = gameId;
  userIdRef.current = userId;
  gmUserIdRef.current = gmUserId;
  isGmRef.current = isGm;

  // Précharge la configuration ICE dès le montage du hook.
  useEffect(() => {
    getRtcConfig().catch(() => {});
  }, []);

  const syncRtcStatus = useCallback(() => {
    const activePcs = [...pcsRef.current.values()].filter((pc) => pc.iceConnectionState !== 'closed');
    if (!joinedRef.current && activePcs.length === 0) {
      setRtcStatus((prev) => (prev === 'idle' ? prev : 'idle'));
      return;
    }
    if (socketDisconnectedRef.current) {
      setRtcStatus((prev) => (prev === 'reconnecting' ? prev : 'reconnecting'));
      return;
    }
    let next = 'connecting';
    const hasConnected = activePcs.some(
      (pc) => pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed'
    );
    if (hasConnected) {
      next = 'connected';
    } else if (
      activePcs.some(
        (pc) =>
          pc.iceConnectionState === 'failed' ||
          pc.iceConnectionState === 'disconnected' ||
          pc._hasConnected
      )
    ) {
      next = 'reconnecting';
    }
    setRtcStatus((prev) => (prev === next ? prev : next));
  }, []);

  const cleanupPeer = useCallback(
    (targetUserId) => {
      if (!targetUserId) return;
      pendingCandidatesRef.current.delete(targetUserId);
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
      syncRtcStatus();
    },
    [syncRtcStatus]
  );

  // Vide les candidats ICE reçus avant la définition de remoteDescription pour ce pair.
  const flushPendingCandidates = useCallback(async (targetId, pc) => {
    const queue = pendingCandidatesRef.current.get(targetId);
    if (!queue || queue.length === 0) return;
    pendingCandidatesRef.current.delete(targetId);
    for (const candidate of queue) {
      if (pc.signalingState === 'closed' || pc.iceConnectionState === 'closed') break;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore les candidats obsolètes ou invalides
      }
    }
  }, []);

  // Capture micro/caméra uniquement à la demande (via joinRtc, toggleMic ou toggleVideo(true)).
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
            attachTrackToPc(pc, track, localStreamRef.current);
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
            attachTrackToPc(pc, track, localStreamRef.current);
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

  const getOrCreatePc = useCallback(
    async (targetId, initiator) => {
      const existing = pcsRef.current.get(targetId);
      if (existing) return existing;
      const inflight = creatingPcRef.current.get(targetId);
      if (inflight) return inflight;

      const genAtStart = sessionGenRef.current;
      const promise = (async () => {
        const rtcConfig = await getRtcConfig();
        if (sessionGenRef.current !== genAtStart) return null;
        const alreadyCreated = pcsRef.current.get(targetId);
        if (alreadyCreated) return alreadyCreated;

        const pc = new RTCPeerConnection(rtcConfig);
        pc._hasConnected = false;
        pc._makingOffer = false;
        pc._ignoreOffer = false;
        pc._isSettingRemoteAnswerPending = false;
        pc._lastIceRestartAt = 0;

        let hasLocalAudio = false;
        if (localStreamRef.current) {
          for (const track of localStreamRef.current.getTracks()) {
            if (track.readyState !== 'ended') {
              if (track.kind === 'audio') hasLocalAudio = true;
              pc.addTrack(track, localStreamRef.current);
            }
          }
        }
        // En mode écoute seule, on ajoute un transceiver recvonly pour recevoir l'audio du GM sans micro.
        if (initiator && !hasLocalAudio && typeof pc.addTransceiver === 'function') {
          try {
            pc.addTransceiver('audio', { direction: 'recvonly' });
          } catch {
            // ignore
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
          setRemoteStreams((prev) => {
            const incoming = e.streams?.[0];
            if (incoming) return { ...prev, [targetId]: incoming };
            const existing = prev[targetId];
            if (existing) {
              if (!existing.getTracks().some((t) => t.id === e.track.id)) {
                existing.addTrack(e.track);
              }
              return { ...prev };
            }
            return { ...prev, [targetId]: new MediaStream([e.track]) };
          });
        };

        pc.oniceconnectionstatechange = () => {
          const state = pc.iceConnectionState;
          if (state === 'connected' || state === 'completed') {
            pc._hasConnected = true;
          } else if (state === 'failed' || state === 'disconnected') {
            const now = Date.now();
            if (now - pc._lastIceRestartAt > 2000 && typeof pc.restartIce === 'function') {
              pc._lastIceRestartAt = now;
              try {
                pc.restartIce();
              } catch {
                // ignore
              }
            }
          }
          syncRtcStatus();
        };

        pc.onnegotiationneeded = async () => {
          const sock = socketRef.current;
          if (!sock || sock.connected === false) return;
          if (pc.signalingState !== 'stable' || pc._makingOffer) return;
          try {
            pc._makingOffer = true;
            const offer = await pc.createOffer();
            if (pc.signalingState !== 'stable') return;
            await pc.setLocalDescription(offer);
            if (pc.localDescription) {
              sock.emit('rtc:offer', {
                gameId: gameIdRef.current,
                targetUserId: targetId,
                sdp: pc.localDescription,
              });
            }
          } catch {
            // ignore
          } finally {
            pc._makingOffer = false;
          }
        };

        pcsRef.current.set(targetId, pc);
        syncRtcStatus();
        return pc;
      })();

      creatingPcRef.current.set(targetId, promise);
      try {
        return await promise;
      } finally {
        creatingPcRef.current.delete(targetId);
      }
    },
    [syncRtcStatus]
  );

  const connectToGmIfReady = useCallback(
    async (peerList) => {
      const sock = socketRef.current;
      const gmId = gmUserIdRef.current;
      if (!sock || !joinedRef.current || isGmRef.current || !gmId) return;
      if (!peerList.some((p) => p.userId === gmId)) return;

      const genAtStart = sessionGenRef.current;
      const pc = await getOrCreatePc(gmId, true);
      if (!pc || sessionGenRef.current !== genAtStart || !joinedRef.current) return;
      if (pc.signalingState === 'stable' && !pc.localDescription && !pc.remoteDescription && !pc._makingOffer) {
        pc._makingOffer = true;
        try {
          const offerOptions =
            !localAudioTrackRef.current && typeof pc.addTransceiver !== 'function'
              ? { offerToReceiveAudio: true }
              : undefined;
          const offer = await pc.createOffer(offerOptions);
          if (pc.signalingState !== 'stable' || sessionGenRef.current !== genAtStart) return;
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            socketRef.current?.emit('rtc:offer', {
              gameId: gameIdRef.current,
              targetUserId: gmId,
              sdp: pc.localDescription,
            });
          }
        } catch {
          // ignore
        } finally {
          pc._makingOffer = false;
        }
      }
    },
    [getOrCreatePc]
  );

  useEffect(() => {
    if (!socket) return undefined;
    socketDisconnectedRef.current = socket.connected === false;

    function onConnect() {
      socketDisconnectedRef.current = false;
      if (!joinedRef.current) return;
      // Conserve les RTCPeerConnection P2P déjà établies lors d'une reconnexion Socket.IO.
      for (const [peerId, pc] of [...pcsRef.current.entries()]) {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          continue;
        }
        cleanupPeer(peerId);
      }
      socket.emit('rtc:join', { gameId: gameIdRef.current });
      if (micOpenRef.current || videoOpenRef.current) {
        socket.emit('rtc:state', {
          gameId: gameIdRef.current,
          micOpen: micOpenRef.current,
          videoOpen: videoOpenRef.current,
        });
      }
      syncRtcStatus();
    }

    function onDisconnect() {
      socketDisconnectedRef.current = true;
      if (joinedRef.current) {
        syncRtcStatus();
      }
    }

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
      if (!fromUserId || !sdp) return;
      try {
        const pc = await getOrCreatePc(fromUserId, false);
        if (!pc) return;
        const polite = String(userIdRef.current ?? '') < String(fromUserId ?? '');
        const readyForOffer =
          !pc._makingOffer &&
          (pc.signalingState === 'stable' || pc._isSettingRemoteAnswerPending);
        const offerCollision = sdp.type === 'offer' && !readyForOffer;

        pc._ignoreOffer = !polite && offerCollision;
        if (pc._ignoreOffer) {
          pendingCandidatesRef.current.delete(fromUserId);
          return;
        }

        if (offerCollision && polite && pc.signalingState !== 'stable') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushPendingCandidates(fromUserId, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socketRef.current?.emit('rtc:answer', {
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
      if (!pc || !sdp) return;
      try {
        pc._ignoreOffer = false;
        pc._isSettingRemoteAnswerPending = true;
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushPendingCandidates(fromUserId, pc);
      } catch {
        // ignore
      } finally {
        pc._isSettingRemoteAnswerPending = false;
      }
    }

    async function onIce({ fromUserId, candidate }) {
      if (!fromUserId || !candidate) return;
      const pc = pcsRef.current.get(fromUserId);
      if (pc?._ignoreOffer) return;
      // Si l'offre distante n'est pas encore posée, on met le candidat en file pour ce pair.
      if (!pc || !pc.remoteDescription) {
        const queue = pendingCandidatesRef.current.get(fromUserId) || [];
        queue.push(candidate);
        pendingCandidatesRef.current.set(fromUserId, queue);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore
      }
    }

    function onVideoRequested() {
      setVideoRequestPending(true);
    }

    function onIncomingCall() {
      setIncomingCall(true);
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('rtc:peers', onPeers);
    socket.on('rtc:peerLeft', onPeerLeft);
    socket.on('rtc:offer', onOffer);
    socket.on('rtc:answer', onAnswer);
    socket.on('rtc:ice', onIce);
    socket.on('rtc:videoRequested', onVideoRequested);
    socket.on('rtc:incomingCall', onIncomingCall);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('rtc:peers', onPeers);
      socket.off('rtc:peerLeft', onPeerLeft);
      socket.off('rtc:offer', onOffer);
      socket.off('rtc:answer', onAnswer);
      socket.off('rtc:ice', onIce);
      socket.off('rtc:videoRequested', onVideoRequested);
      socket.off('rtc:incomingCall', onIncomingCall);
    };
  }, [socket, cleanupPeer, connectToGmIfReady, flushPendingCandidates, getOrCreatePc, syncRtcStatus]);

  // Si gmUserId est reçu après rtc:peers alors que le joueur vient de rejoindre.
  useEffect(() => {
    connectToGmIfReady(peersRef.current);
  }, [gmUserId, isGm, gameId, connectToGmIfReady]);

  const leaveRtc = useCallback(() => {
    sessionGenRef.current += 1;
    socketRef.current?.emit('rtc:leave', { gameId: gameIdRef.current });
    for (const pc of pcsRef.current.values()) {
      closePeerConnection(pc);
    }
    pcsRef.current.clear();
    creatingPcRef.current.clear();
    pendingCandidatesRef.current.clear();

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
    listenOnlyRef.current = false;
    micOpenRef.current = false;
    videoOpenRef.current = false;
    setRemoteStreams({});
    setMicOpen(false);
    setVideoOpen(false);
    setVideoRequestPending(false);
    setJoined(false);
    setListenOnly(false);
    setRtcStatus('idle');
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

  const joinRtc = useCallback(
    async (options) => {
      const wantListenOnly = Boolean(options?.listenOnly);
      setRtcError('');
      if (joinedRef.current && (wantListenOnly || localAudioTrackRef.current)) return true;

      const genAtStart = sessionGenRef.current;
      try {
        await getRtcConfig();
        if (sessionGenRef.current !== genAtStart) return false;
        if (!wantListenOnly) {
          await ensureLocalStream({ audio: true, video: false });
          if (sessionGenRef.current !== genAtStart) return false;
        }
        const alreadyJoined = joinedRef.current;
        joinedRef.current = true;
        listenOnlyRef.current = wantListenOnly && !localAudioTrackRef.current;
        setJoined(true);
        setListenOnly(listenOnlyRef.current);
        if (!alreadyJoined) {
          socketRef.current?.emit('rtc:join', { gameId: gameIdRef.current });
        }
        syncRtcStatus();
        connectToGmIfReady(peersRef.current);
        return true;
      } catch (err) {
        setRtcError(err.message || 'Impossible d’activer le micro.');
        return false;
      }
    },
    [connectToGmIfReady, ensureLocalStream, syncRtcStatus]
  );

  const toggleMic = useCallback(
    async (forceValue) => {
      if (!joinedRef.current || (!localAudioTrackRef.current && forceValue !== false)) {
        if (forceValue === false) {
          micOpenRef.current = false;
          setMicOpen(false);
          return;
        }
        const ok = await joinRtc({ listenOnly: false });
        if (!ok) return;
      }
      const next = typeof forceValue === 'boolean' ? forceValue : !micOpenRef.current;
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.enabled = next;
      }
      micOpenRef.current = next;
      setMicOpen(next);
      if (joinedRef.current) {
        socketRef.current?.emit('rtc:state', {
          gameId: gameIdRef.current,
          micOpen: next,
          videoOpen: videoOpenRef.current,
        });
      }
    },
    [joinRtc]
  );

  const toggleVideo = useCallback(
    async (forceValue) => {
      setRtcError('');
      const next = typeof forceValue === 'boolean' ? forceValue : !videoOpenRef.current;
      try {
        if (next) {
          const genAtStart = sessionGenRef.current;
          await getRtcConfig();
          if (sessionGenRef.current !== genAtStart) return;
          const wasJoined = joinedRef.current;
          await ensureLocalStream({ audio: true, video: true });
          if (sessionGenRef.current !== genAtStart) return;
          if (localVideoTrackRef.current) {
            localVideoTrackRef.current.enabled = true;
          }
          if (!wasJoined) {
            joinedRef.current = true;
            setJoined(true);
            socketRef.current?.emit('rtc:join', { gameId: gameIdRef.current });
          }
          listenOnlyRef.current = false;
          setListenOnly(false);
          videoOpenRef.current = true;
          setVideoOpen(true);
          setVideoRequestPending(false);
          socketRef.current?.emit('rtc:state', {
            gameId: gameIdRef.current,
            micOpen: micOpenRef.current,
            videoOpen: true,
          });
          syncRtcStatus();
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
    },
    [connectToGmIfReady, ensureLocalStream, stopLocalVideo, syncRtcStatus]
  );

  const targetUserIdRef = useRef(null);

  const applyAudioRouting = useCallback((nextTargetId) => {
    const audioTrack = localAudioTrackRef.current;
    for (const [peerId, pc] of pcsRef.current.entries()) {
      const shouldSend = nextTargetId === null || peerId === nextTargetId;
      const desiredTrack = shouldSend ? audioTrack : null;
      const sender =
        pc.getSenders?.().find((s) => s.track?.kind === 'audio') ||
        pc.getTransceivers?.().find((t) => t.receiver?.track?.kind === 'audio' || t.sender?.track?.kind === 'audio')
          ?.sender;
      if (sender && typeof sender.replaceTrack === 'function') {
        sender.replaceTrack(desiredTrack).catch(() => {});
      }
    }
  }, []);

  const setAudioTarget = useCallback(
    (nextTargetId) => {
      const normalized = nextTargetId ? String(nextTargetId) : null;
      targetUserIdRef.current = normalized;
      setTargetUserId(normalized);
      applyAudioRouting(normalized);
    },
    [applyAudioRouting]
  );

  const callPlayer = useCallback(
    async (playerId) => {
      if (!playerId) return;
      const normalized = String(playerId);
      setAudioTarget(normalized);
      if (!joinedRef.current || !localAudioTrackRef.current) {
        const ok = await joinRtc({ listenOnly: false });
        if (!ok) return;
      }
      applyAudioRouting(normalized);
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.enabled = true;
      }
      micOpenRef.current = true;
      setMicOpen(true);
      socketRef.current?.emit('rtc:state', {
        gameId: gameIdRef.current,
        micOpen: true,
        videoOpen: videoOpenRef.current,
      });
      socketRef.current?.emit('rtc:callPlayer', {
        gameId: gameIdRef.current,
        targetUserId: normalized,
      });
    },
    [applyAudioRouting, joinRtc, setAudioTarget]
  );

  const requestVideo = useCallback((targetId) => {
    socketRef.current?.emit('rtc:requestVideo', { gameId: gameIdRef.current, targetUserId: targetId });
  }, []);

  const toggleLocalMute = useCallback((targetId) => {
    setLocalMuted((prev) => ({ ...prev, [targetId]: !prev[targetId] }));
  }, []);

  return {
    joined,
    listenOnly,
    rtcStatus,
    peers: peers.filter((p) => p.userId !== userId),
    micOpen,
    videoOpen,
    targetUserId,
    incomingCall,
    dismissIncomingCall: () => setIncomingCall(false),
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
    setAudioTarget,
    callPlayer,
    requestVideo,
    toggleLocalMute,
  };
}
