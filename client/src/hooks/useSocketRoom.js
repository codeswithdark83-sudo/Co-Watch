import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const DRIFT_THRESHOLD_SECONDS = 1.5;
const HEARTBEAT_INTERVAL_MS = 3000;

export function useSocketRoom({ roomId, user, onRemotePlaybackSync, getLocalPlaybackState, seekLocalPlayer }) {
  const socketRef = useRef(null);
  const [connectionState, setConnectionState] = useState('connecting');
  const [error, setError] = useState(null);
  const [self, setSelf] = useState(null);
  const [hostSocketId, setHostSocketId] = useState(null);
  const [hostControlsOnly, setHostControlsOnly] = useState(true);
  const [participants, setParticipants] = useState([]);
  const [playback, setPlayback] = useState({
    mediaUrl: 'local://outer-space-tour',
    mediaTitle: 'Outer Space Tour',
    mediaType: 'local-demo',
    isPlaying: false,
    currentTime: 0,
    playbackRate: 1,
    duration: 0
  });
  const [queue, setQueue] = useState([]);
  const [messages, setMessages] = useState([]);
  const [reactions, setReactions] = useState([]);
  const [screenShare, setScreenShare] = useState({
    active: false,
    sharerSocketId: null,
    sharerName: null
  });
  const [lastDriftInfo, setLastDriftInfo] = useState({ drift: 0, correctedAt: null });

  const getLocalRef = useRef(getLocalPlaybackState);
  getLocalRef.current = getLocalPlaybackState;

  const seekLocalRef = useRef(seekLocalPlayer);
  seekLocalRef.current = seekLocalPlayer;

  const onSyncRef = useRef(onRemotePlaybackSync);
  onSyncRef.current = onRemotePlaybackSync;

  const latestUserRef = useRef(user);
  latestUserRef.current = user;

  const lastDriftSeekAtRef = useRef(0);

  const isHost = Boolean(self?.socketId && hostSocketId && self.socketId === hostSocketId);
  const canControl = isHost || !hostControlsOnly;

  useEffect(() => {
    if (!roomId) return undefined;

    setConnectionState('connecting');
    setError(null);

    const serverUrl = import.meta.env.VITE_SOCKET_URL || undefined;
    const socket = io(serverUrl, {
      transports: ['websocket', 'polling']
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnectionState('connected');
      socket.emit('join-room', { roomId, user: latestUserRef.current }, (ack) => {
        if (ack && !ack.ok) {
          setError(ack.error || 'Unable to join room.');
        }
      });
    });

    socket.on('connect_error', () => {
      setConnectionState('error');
      setError('Cannot reach the Co-Watch sync server. Check that the backend is running.');
    });

    socket.on('disconnect', () => {
      setConnectionState('disconnected');
    });

    socket.on('room-state', (state) => {
      setSelf(state.self || null);
      setHostSocketId(state.hostSocketId || null);
      setHostControlsOnly(Boolean(state.hostControlsOnly));
      setParticipants(state.participants || []);
      setQueue(state.queue || []);
      setMessages(state.messages || []);
      setScreenShare(state.screenShare || { active: false, sharerSocketId: null, sharerName: null });
      if (state.playback) {
        setPlayback(state.playback);
        onSyncRef.current?.(state.playback, { initial: true });
      }
    });

    socket.on('participants-updated', (payload) => {
      setParticipants(payload.participants || []);
      setHostSocketId(payload.hostSocketId || null);
      setSelf((prev) => {
        if (!prev) return prev;
        const updated = (payload.participants || []).find((p) => p.socketId === prev.socketId);
        return updated || prev;
      });
    });

    socket.on('request-host-sync', ({ targetSocketId }) => {
      const live = getLocalRef.current?.() || {};
      socket.emit('host-sync-response', {
        targetSocketId,
        currentTime: live.currentTime ?? 0,
        isPlaying: Boolean(live.isPlaying),
        playbackRate: live.playbackRate ?? 1,
        mediaUrl: live.mediaUrl,
        mediaTitle: live.mediaTitle
      });
    });

    socket.on('initial-sync', (syncPayload) => {
      setPlayback((prev) => ({ ...prev, ...syncPayload }));
      onSyncRef.current?.(syncPayload, { initial: true });
    });

    socket.on('playback-synced', (syncPayload) => {
      setPlayback((prev) => ({ ...prev, ...syncPayload }));
      onSyncRef.current?.(syncPayload, {
        eventType: syncPayload.eventType,
        isSelfTriggered: Boolean(syncPayload.triggeredBy && syncPayload.triggeredBy === socket.id)
      });
    });

    socket.on('sync-state', (serverState) => {
      // Periodic 3-second drift validation for non-host clients.
      const local = getLocalRef.current?.();
      if (!local) return;

      const networkLatencySec = serverState.serverTimestamp
        ? Math.max(0, (Date.now() - serverState.serverTimestamp) / 1000)
        : 0;
      const expectedTime = serverState.isPlaying
        ? serverState.currentTime + networkLatencySec * (serverState.playbackRate || 1)
        : serverState.currentTime;

      const drift = Math.abs((local.currentTime || 0) - expectedTime);
      const now = Date.now();
      if (drift > DRIFT_THRESHOLD_SECONDS) {
        // Avoid spamming seeks every 3s while the player is still buffering an active seek.
        if (now - lastDriftSeekAtRef.current > 7000) {
          lastDriftSeekAtRef.current = now;
          seekLocalRef.current?.(expectedTime);
          setPlayback((prev) => ({ ...prev, currentTime: expectedTime, updatedAt: now }));
          setLastDriftInfo({ drift: Number(drift.toFixed(2)), correctedAt: now });
        }
      } else {
        setLastDriftInfo((prev) => ({ ...prev, drift: Number(drift.toFixed(2)) }));
      }

      if (typeof serverState.isPlaying === 'boolean' && serverState.isPlaying !== local.isPlaying) {
        setPlayback((prev) => ({ ...prev, isPlaying: serverState.isPlaying }));
        onSyncRef.current?.(serverState, { driftFix: true });
      }
    });

    socket.on('host-controls-updated', ({ hostControlsOnly: nextLocked }) => {
      setHostControlsOnly(Boolean(nextLocked));
    });

    socket.on('queue-updated', ({ queue: nextQueue }) => {
      setQueue(nextQueue || []);
    });

    socket.on('chat-message', (msg) => {
      setMessages((prev) => [...prev.slice(-199), msg]);
    });

    socket.on('reaction-burst', (burst) => {
      setReactions((prev) => [...prev.slice(-24), burst]);
      window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== burst.id));
      }, 2200);
    });

    socket.on('screen-share-updated', (shareState) => {
      setScreenShare(shareState || { active: false, sharerSocketId: null, sharerName: null });
    });

    socket.on('room-error', (payload) => {
      if (payload?.error) setError(payload.error);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomId, user?.userId]);

  // Host emits periodic playback heartbeat every 3 seconds.
  useEffect(() => {
    if (!isHost || connectionState !== 'connected') return undefined;

    const timer = window.setInterval(() => {
      const socket = socketRef.current;
      const live = getLocalRef.current?.();
      if (!socket || !live) return;
      socket.emit('sync-heartbeat', {
        currentTime: live.currentTime ?? 0,
        isPlaying: Boolean(live.isPlaying),
        playbackRate: live.playbackRate ?? 1,
        duration: live.duration ?? 0
      });
    }, HEARTBEAT_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [isHost, connectionState]);

  const emitPlaybackEvent = useCallback((payload) => {
    return new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket) return resolve({ ok: false, error: 'Not connected' });
      socket.emit('playback-event', payload, (ack) => {
        if (ack && !ack.ok && ack.error) setError(ack.error);
        resolve(ack || { ok: true });
      });
    });
  }, []);

  const toggleHostControls = useCallback((enabled) => {
    socketRef.current?.emit('toggle-host-controls', { enabled }, (ack) => {
      if (ack && !ack.ok && ack.error) setError(ack.error);
    });
  }, []);

  const setParticipantRole = useCallback((targetSocketId, role) => {
    socketRef.current?.emit('set-role', { targetSocketId, role }, (ack) => {
      if (ack && !ack.ok && ack.error) setError(ack.error);
    });
  }, []);

  const renameSelf = useCallback((username) => {
    return new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket) return resolve({ ok: false, error: 'Not connected' });
      socket.emit('rename-user', { username }, (ack) => {
        if (ack && !ack.ok && ack.error) setError(ack.error);
        if (ack?.ok && ack.participant) {
          setSelf(ack.participant);
        }
        resolve(ack || { ok: true });
      });
    });
  }, []);

  const addQueueItem = useCallback((item) => {
    return new Promise((resolve) => {
      socketRef.current?.emit('queue-add', item, (ack) => {
        if (ack && !ack.ok && ack.error) setError(ack.error);
        resolve(ack || { ok: true });
      });
    });
  }, []);

  const upvoteQueueItem = useCallback((itemId) => {
    socketRef.current?.emit('queue-upvote', { itemId }, (ack) => {
      if (ack && !ack.ok && ack.error) setError(ack.error);
    });
  }, []);

  const playQueueItemNow = useCallback((itemId) => {
    socketRef.current?.emit('queue-play-now', { itemId }, (ack) => {
      if (ack && !ack.ok && ack.error) setError(ack.error);
    });
  }, []);

  const playNextQueueItem = useCallback(() => {
    socketRef.current?.emit('queue-next', (ack) => {
      if (ack && !ack.ok && ack.error) setError(ack.error);
    });
  }, []);

  const removeQueueItem = useCallback((itemId) => {
    socketRef.current?.emit('queue-remove', { itemId }, (ack) => {
      if (ack && !ack.ok && ack.error) setError(ack.error);
    });
  }, []);

  const sendChatMessage = useCallback((text) => {
    return new Promise((resolve) => {
      socketRef.current?.emit('chat-message', { text }, (ack) => {
        if (ack && !ack.ok && ack.error) setError(ack.error);
        resolve(ack || { ok: true });
      });
    });
  }, []);

  const sendReaction = useCallback((emoji) => {
    socketRef.current?.emit('reaction', { emoji });
  }, []);

  const emitScreenShareState = useCallback((active) => {
    socketRef.current?.emit('screen-share-state', { active });
  }, []);

  return {
    socketRef,
    connectionState,
    error,
    clearError: () => setError(null),
    self,
    isHost,
    canControl,
    hostSocketId,
    hostControlsOnly,
    participants,
    playback,
    queue,
    messages,
    reactions,
    screenShare,
    lastDriftInfo,
    emitPlaybackEvent,
    toggleHostControls,
    setParticipantRole,
    renameSelf,
    addQueueItem,
    upvoteQueueItem,
    playQueueItemNow,
    playNextQueueItem,
    removeQueueItem,
    sendChatMessage,
    sendReaction,
    emitScreenShareState
  };
}
