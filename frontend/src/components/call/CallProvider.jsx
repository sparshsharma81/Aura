import axios from 'axios';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';

import { CallContext } from '@/lib/callContext';
import { API_URL } from '@/lib/config';
import { playIncomingRingtone, playRingbackTone } from '@/lib/ringtone';

import CallScreen from './CallScreen';

const RING_TIMEOUT_MS = 30000;
// How long "Connecting…" may last before we retry (ICE restart), and before we give up.
const CONNECT_RETRY_MS = 12000;
const CONNECT_GIVE_UP_MS = 30000;
const NETWORK_HELP =
  "Couldn't connect: your networks block direct calls. The site needs a TURN relay server (see README › Calls).";
const FALLBACK_ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

const newCallId = () =>
  window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const mediaErrorMessage = (error) => {
  if (!navigator.mediaDevices?.getUserMedia) return 'Calls need a secure (https) connection.';
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Allow camera and microphone access in your browser to make calls.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera or microphone was found.';
    case 'NotReadableError':
      return 'Your camera or microphone is being used by another app.';
    default:
      return 'Could not access your camera or microphone.';
  }
};

const getMedia = (type) =>
  navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: type === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
  });

/**
 * One-to-one audio/video calls with WebRTC.
 * Media goes peer-to-peer; Socket.IO only carries the signaling messages.
 */
const CallProvider = ({ children }) => {
  const { socket } = useSelector((store) => store.socketio);
  const me = useSelector((store) => store.auth.user);

  const [call, setCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  const callRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const stopToneRef = useRef(null);
  const ringTimerRef = useRef(null);
  const connectTimersRef = useRef([]);
  const restartedRef = useRef(false);
  const socketRef = useRef(socket);
  socketRef.current = socket;

  const updateCall = useCallback((next) => {
    callRef.current = typeof next === 'function' ? next(callRef.current) : next;
    setCall(callRef.current);
  }, []);

  const stopTone = () => {
    stopToneRef.current?.();
    stopToneRef.current = null;
  };

  const emit = (event, payload) => socketRef.current?.emit(event, payload);

  /** Releases camera/mic, closes the connection and clears the UI. */
  const cleanup = useCallback(
    (message) => {
      stopTone();
      clearTimeout(ringTimerRef.current);
      connectTimersRef.current.forEach(clearTimeout);
      connectTimersRef.current = [];
      restartedRef.current = false;
      if (pcRef.current) {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      pendingCandidatesRef.current = [];
      setLocalStream(null);
      setRemoteStream(null);
      setMuted(false);
      setCameraOff(false);
      updateCall(null);
      if (message) toast(message);
    },
    [updateCall],
  );

  /** ICE config for one call. Fetched per call because TURN credentials expire. */
  const loadIceConfig = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/v1/call/ice-servers`, { withCredentials: true });
      return {
        iceServers: res.data.iceServers?.length ? res.data.iceServers : FALLBACK_ICE_SERVERS,
        iceTransportPolicy: res.data.iceTransportPolicy === 'relay' ? 'relay' : 'all',
      };
    } catch {
      return { iceServers: FALLBACK_ICE_SERVERS, iceTransportPolicy: 'all' };
    }
  };

  /**
   * Caller-side ICE restart: gathers fresh network paths (e.g. after Wi-Fi changes or a slow
   * relay) and renegotiates. The callee simply answers the new offer.
   */
  const restartIce = async () => {
    const pc = pcRef.current;
    const current = callRef.current;
    if (!pc || !current || current.direction !== 'outgoing' || pc.signalingState === 'closed') return;
    restartedRef.current = true;
    try {
      pc.restartIce?.();
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      emit('call:signal', {
        to: current.peer._id,
        callId: current.callId,
        data: { sdp: pc.localDescription },
      });
    } catch (error) {
      console.warn('ICE restart failed', error);
    }
  };

  const giveUp = (message = NETWORK_HELP) => {
    const current = callRef.current;
    if (!current) return;
    emit('call:end', { to: current.peer._id, callId: current.callId, reason: 'failed' });
    cleanup(message);
  };

  /** While "Connecting…": retry once, then end the call with an explanation. */
  const watchConnection = () => {
    connectTimersRef.current.forEach(clearTimeout);
    const stillConnecting = () => callRef.current && callRef.current.status !== 'connected';
    connectTimersRef.current = [
      setTimeout(() => stillConnecting() && restartIce(), CONNECT_RETRY_MS),
      setTimeout(() => stillConnecting() && giveUp(), CONNECT_GIVE_UP_MS),
    ];
  };

  const createPeerConnection = async () => {
    const current = callRef.current;
    const pc = new RTCPeerConnection(await loadIceConfig());
    pcRef.current = pc;

    localStreamRef.current?.getTracks().forEach((track) => pc.addTrack(track, localStreamRef.current));

    pc.onicecandidate = ({ candidate }) => {
      if (candidate)
        emit('call:signal', { to: current.peer._id, callId: current.callId, data: { candidate } });
    };
    pc.ontrack = ({ streams, track }) => {
      setRemoteStream((existing) => {
        if (streams?.[0]) return streams[0];
        const stream = existing || new MediaStream();
        stream.addTrack(track);
        return stream;
      });
    };
    pc.onconnectionstatechange = () => {
      if (pc !== pcRef.current) return;
      const state = pc.connectionState;
      if (state === 'connected') {
        connectTimersRef.current.forEach(clearTimeout);
        connectTimersRef.current = [];
        restartedRef.current = false;
        updateCall((c) =>
          c ? { ...c, status: 'connected', reconnecting: false, startedAt: c.startedAt || Date.now() } : c,
        );
      } else if (state === 'disconnected') {
        // Often temporary (network switch). Show "Reconnecting…" and try an ICE restart.
        updateCall((c) => (c && c.status === 'connected' ? { ...c, reconnecting: true } : c));
        connectTimersRef.current.push(
          setTimeout(() => pc === pcRef.current && pc.connectionState !== 'connected' && restartIce(), 3000),
        );
      } else if (state === 'failed') {
        if (current.direction === 'outgoing' && !restartedRef.current) restartIce();
        else if (current.direction === 'outgoing') giveUp();
        // The callee waits for the caller's restart (or the caller's hang-up).
      }
    };
    watchConnection();
    return pc;
  };

  const flushCandidates = async () => {
    const pc = pcRef.current;
    const queued = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const candidate of queued) await pc.addIceCandidate(candidate).catch(() => {});
  };

  // ---- Public actions ------------------------------------------------------

  const startCall = useCallback(
    async (peer, type = 'video') => {
      if (!peer?._id) return;
      if (callRef.current) {
        toast.error('You are already in a call.');
        return;
      }
      if (!socketRef.current?.connected) {
        toast.error('You are offline. Please wait for the connection and try again.');
        return;
      }

      let stream;
      try {
        stream = await getMedia(type);
      } catch (error) {
        toast.error(mediaErrorMessage(error));
        return;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);
      const callId = newCallId();
      const peerInfo = { _id: peer._id, username: peer.username, profilePicture: peer.profilePicture };
      updateCall({ callId, peer: peerInfo, type, direction: 'outgoing', status: 'ringing', startedAt: null });

      emit('call:invite', { to: peer._id, callId, type });
      stopToneRef.current = playRingbackTone();
      ringTimerRef.current = setTimeout(() => {
        if (callRef.current?.callId === callId && callRef.current.status === 'ringing') {
          emit('call:end', { to: peer._id, callId, reason: 'no-answer' });
          cleanup(`${peer.username} didn't answer.`);
        }
      }, RING_TIMEOUT_MS);
    },

    [cleanup, updateCall],
  );

  const acceptCall = useCallback(async () => {
    const current = callRef.current;
    if (!current || current.direction !== 'incoming' || current.status !== 'ringing') return;
    stopTone();
    clearTimeout(ringTimerRef.current);

    let stream;
    try {
      stream = await getMedia(current.type);
    } catch (error) {
      emit('call:reject', { to: current.peer._id, callId: current.callId });
      cleanup();
      toast.error(mediaErrorMessage(error));
      return;
    }
    localStreamRef.current = stream;
    setLocalStream(stream);
    updateCall((c) => ({ ...c, status: 'connecting' }));
    await createPeerConnection();
    emit('call:accept', { to: current.peer._id, callId: current.callId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanup, updateCall]);

  const declineCall = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    emit('call:reject', { to: current.peer._id, callId: current.callId });
    cleanup();
  }, [cleanup]);

  const endCall = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    emit('call:end', { to: current.peer._id, callId: current.callId, reason: 'ended' });
    cleanup();
  }, [cleanup]);

  const toggleMute = useCallback(() => {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    const nextMuted = !muted;
    tracks.forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  }, [muted]);

  const toggleCamera = useCallback(() => {
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    const nextOff = !cameraOff;
    tracks.forEach((track) => {
      track.enabled = !nextOff;
    });
    setCameraOff(nextOff);
  }, [cameraOff]);

  // ---- Signaling -------------------------------------------------------------

  useEffect(() => {
    if (!socket) return undefined;
    const isCurrent = (callId) => callRef.current?.callId === callId;

    const onIncoming = ({ callId, type, from, fromUser }) => {
      if (callRef.current) {
        socket.emit('call:reject', { to: from, callId, reason: 'busy' });
        return;
      }
      updateCall({
        callId,
        type,
        direction: 'incoming',
        status: 'ringing',
        startedAt: null,
        peer: fromUser || { _id: from, username: 'Someone' },
      });
      stopToneRef.current = playIncomingRingtone();
      ringTimerRef.current = setTimeout(() => {
        if (isCurrent(callId) && callRef.current.status === 'ringing') {
          cleanup(`Missed ${type} call from ${fromUser?.username || 'someone'}.`);
        }
      }, RING_TIMEOUT_MS + 2000);
    };

    const onAccepted = async ({ callId }) => {
      if (!isCurrent(callId)) return;
      stopTone();
      clearTimeout(ringTimerRef.current);
      updateCall((c) => ({ ...c, status: 'connecting' }));
      const pc = await createPeerConnection();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('call:signal', {
        to: callRef.current.peer._id,
        callId,
        data: { sdp: pc.localDescription },
      });
    };

    const onSignal = async ({ callId, data }) => {
      if (!isCurrent(callId) || !pcRef.current) return;
      const pc = pcRef.current;
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          await flushCandidates();
          if (data.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit('call:signal', {
              to: callRef.current.peer._id,
              callId,
              data: { sdp: pc.localDescription },
            });
          }
        } else if (data.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
          else pendingCandidatesRef.current.push(data.candidate);
        }
      } catch (error) {
        console.error('Call signaling error', error);
      }
    };

    const onRejected = ({ callId, reason }) => {
      if (!isCurrent(callId)) return;
      const name = callRef.current.peer.username;
      cleanup(reason === 'busy' ? `${name} is on another call.` : `${name} declined the call.`);
    };
    const onBusy = ({ callId }) =>
      isCurrent(callId) && cleanup(`${callRef.current.peer.username} is on another call.`);
    const onUnavailable = ({ callId }) =>
      isCurrent(callId) && cleanup(`${callRef.current.peer.username} is offline right now.`);
    const onEnded = ({ callId, reason }) => {
      if (!isCurrent(callId)) return;
      const { status, peer, type } = callRef.current;
      if (status === 'ringing') cleanup(`Missed ${type} call from ${peer.username}.`);
      else if (reason === 'failed')
        cleanup(NETWORK_HELP); // the other side couldn't connect either
      else cleanup(reason === 'disconnected' ? 'Call ended: connection lost.' : 'Call ended.');
    };
    const onHandledElsewhere = ({ callId }) => isCurrent(callId) && cleanup();

    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:signal', onSignal);
    socket.on('call:rejected', onRejected);
    socket.on('call:busy', onBusy);
    socket.on('call:unavailable', onUnavailable);
    socket.on('call:ended', onEnded);
    socket.on('call:handled', onHandledElsewhere);

    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:signal', onSignal);
      socket.off('call:rejected', onRejected);
      socket.off('call:busy', onBusy);
      socket.off('call:unavailable', onUnavailable);
      socket.off('call:ended', onEnded);
      socket.off('call:handled', onHandledElsewhere);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, cleanup, updateCall]);

  // Hang up when logging out or closing the tab.
  useEffect(() => {
    if (!me && callRef.current) endCall();
  }, [me, endCall]);

  useEffect(() => {
    const onUnload = () => {
      const current = callRef.current;
      if (current) emit('call:end', { to: current.peer._id, callId: current.callId, reason: 'ended' });
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  const value = useMemo(
    () => ({
      call,
      localStream,
      remoteStream,
      muted,
      cameraOff,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleCamera,
    }),
    [
      call,
      localStream,
      remoteStream,
      muted,
      cameraOff,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleCamera,
    ],
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      <CallScreen />
    </CallContext.Provider>
  );
};

export default CallProvider;
