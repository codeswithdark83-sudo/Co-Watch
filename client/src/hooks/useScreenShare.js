import { useCallback, useEffect, useRef, useState } from 'react';

const ICE_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

export function useScreenShare({
  socketRef,
  connectionState,
  selfSocketId,
  participants,
  screenShare,
  emitScreenShareState
}) {
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [shareError, setShareError] = useState(null);

  const peersRef = useRef(new Map());
  const localStreamRef = useRef(null);

  const stopAllPeers = useCallback(() => {
    peersRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // Ignore close errors.
      }
    });
    peersRef.current.clear();
  }, []);

  const stopSharing = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    stopAllPeers();
    emitScreenShareState(false);
  }, [emitScreenShareState, stopAllPeers]);

  const createPeerConnection = useCallback(
    (targetSocketId) => {
      const pc = new RTCPeerConnection(ICE_CONFIG);
      peersRef.current.set(targetSocketId, pc);

      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current) {
          socketRef.current.emit('webrtc-ice-candidate', {
            targetSocketId,
            candidate: event.candidate
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          setRemoteStream(stream);
        }
      };

      return pc;
    },
    [socketRef]
  );

  const startSharing = useCallback(async () => {
    setShareError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setShareError('Screen sharing requires a browser supporting getDisplayMedia over HTTPS or localhost.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' },
        audio: true
      });

      localStreamRef.current = stream;
      setLocalStream(stream);
      emitScreenShareState(true);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.addEventListener('ended', () => {
          stopSharing();
        });
      }

      // Send WebRTC offers to all connected room peers.
      const peers = (participants || []).filter((p) => p.socketId !== selfSocketId);
      for (const peer of peers) {
        const pc = createPeerConnection(peer.socketId);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socketRef.current?.emit('webrtc-offer', {
          targetSocketId: peer.socketId,
          offer
        });
      }
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setShareError('Screen share permission was cancelled.');
      } else {
        setShareError(err?.message || 'Failed to start screen sharing.');
      }
    }
  }, [createPeerConnection, emitScreenShareState, participants, selfSocketId, socketRef, stopSharing]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || connectionState !== 'connected') return undefined;

    const handleOffer = async ({ fromSocketId, offer }) => {
      try {
        const pc = createPeerConnection(fromSocketId);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc-answer', { targetSocketId: fromSocketId, answer });
      } catch {
        // Ignore stale signaling frames.
      }
    };

    const handleAnswer = async ({ fromSocketId, answer }) => {
      const pc = peersRef.current.get(fromSocketId);
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      } catch {
        // Ignore.
      }
    };

    const handleIce = async ({ fromSocketId, candidate }) => {
      const pc = peersRef.current.get(fromSocketId);
      if (!pc) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore.
      }
    };

    socket.on('webrtc-offer', handleOffer);
    socket.on('webrtc-answer', handleAnswer);
    socket.on('webrtc-ice-candidate', handleIce);

    return () => {
      socket.off('webrtc-offer', handleOffer);
      socket.off('webrtc-answer', handleAnswer);
      socket.off('webrtc-ice-candidate', handleIce);
    };
  }, [createPeerConnection, socketRef, connectionState]);

  // Offer WebRTC stream to late-joining peers when already sharing locally.
  useEffect(() => {
    const stream = localStreamRef.current;
    const socket = socketRef.current;
    if (!stream || !socket || connectionState !== 'connected') return;

    const remotePeers = (participants || []).filter((p) => p.socketId !== selfSocketId);
    for (const peer of remotePeers) {
      if (peersRef.current.has(peer.socketId)) continue;
      (async () => {
        try {
          const pc = createPeerConnection(peer.socketId);
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('webrtc-offer', { targetSocketId: peer.socketId, offer });
        } catch {
          // Ignore peer signaling errors.
        }
      })();
    }
  }, [participants, selfSocketId, connectionState, createPeerConnection, socketRef]);

  useEffect(() => {
    if (!screenShare?.active) {
      setRemoteStream(null);
      if (!localStreamRef.current) {
        stopAllPeers();
      }
    }
  }, [screenShare?.active, stopAllPeers]);

  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      stopAllPeers();
    };
  }, [stopAllPeers]);

  return {
    localStream,
    remoteStream,
    isSharingLocally: Boolean(localStream),
    shareError,
    clearShareError: () => setShareError(null),
    startSharing,
    stopSharing
  };
}
