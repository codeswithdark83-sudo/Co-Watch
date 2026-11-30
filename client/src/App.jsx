import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Lock, Unlock, AlertCircle, X } from 'lucide-react';
import Navbar from './components/Navbar';
import LobbyView from './components/LobbyView';
import VideoPlayerStage from './components/VideoPlayerStage';
import PlaylistQueue from './components/PlaylistQueue';
import SocialSidebar from './components/SocialSidebar';
import AuthModal from './components/AuthModal';
import { useSocketRoom } from './hooks/useSocketRoom';
import { useScreenShare } from './hooks/useScreenShare';
import { detectMediaFormat } from './utils/mediaHelpers';
import {
  getProfilePreferences,
  getStoredSession,
  listSavedRooms,
  removeRoomBookmark,
  saveRoomBookmark,
  saveProfilePreferences
} from './utils/supabaseClient';

function parseRoomIdFromPath(pathname) {
  const match = String(pathname || '').match(/^\/room\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

export default function App() {
  const [roomId, setRoomId] = useState(() => parseRoomIdFromPath(window.location.pathname));
  const [session, setSession] = useState(() => getStoredSession());
  const [profilePrefs, setProfilePrefs] = useState(() => getProfilePreferences());
  const [savedRooms, setSavedRooms] = useState([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const playerRef = useRef(null);
  const stageSeekRef = useRef(null);
  const localDemoStateRef = useRef({ currentTime: 0, duration: 120 });
  const latestPlaybackRef = useRef({
    mediaUrl: 'local://outer-space-tour',
    mediaTitle: 'Outer Space Tour',
    isPlaying: false,
    playbackRate: 1,
    duration: 120
  });

  useEffect(() => {
    const onPopState = () => {
      setRoomId(parseRoomIdFromPath(window.location.pathname));
      setMobileDrawerOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback((path) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoomId(parseRoomIdFromPath(path));
    setMobileDrawerOpen(false);
  }, []);

  const currentUserId = session?.user?.id || 'guest_local';
  const storedNickname = profilePrefs.nickname || session?.user?.username || 'GuestViewer';

  useEffect(() => {
    listSavedRooms(currentUserId).then((rooms) => setSavedRooms(rooms || []));
  }, [currentUserId]);

  const socketUser = useMemo(
    () => ({
      userId: currentUserId,
      username: storedNickname
    }),
    [currentUserId, storedNickname]
  );

  const seekLocalPlayer = useCallback((seconds) => {
    const target = Math.max(0, Number(seconds) || 0);
    const isLocalDemo = detectMediaFormat(latestPlaybackRef.current.mediaUrl) === 'local-demo';
    if (isLocalDemo) {
      localDemoStateRef.current.currentTime = target;
    } else if (stageSeekRef.current) {
      stageSeekRef.current(target);
    } else if (playerRef.current && typeof playerRef.current.seekTo === 'function') {
      playerRef.current.seekTo(target, 'seconds', Boolean(latestPlaybackRef.current.isPlaying));
    }
  }, []);

  const getLocalPlaybackState = useCallback(() => {
    const pb = latestPlaybackRef.current;
    const isLocalDemo = detectMediaFormat(pb.mediaUrl) === 'local-demo';
    let currentTime = pb.currentTime || 0;

    if (isLocalDemo) {
      currentTime = localDemoStateRef.current.currentTime || 0;
    } else if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
      const t = playerRef.current.getCurrentTime();
      if (typeof t === 'number' && Number.isFinite(t)) {
        currentTime = t;
      }
    }

    return {
      currentTime,
      isPlaying: Boolean(pb.isPlaying),
      playbackRate: pb.playbackRate || 1,
      duration: pb.duration || localDemoStateRef.current.duration || 120,
      mediaUrl: pb.mediaUrl,
      mediaTitle: pb.mediaTitle
    };
  }, []);

  const onRemotePlaybackSync = useCallback(
    (syncPayload, meta = {}) => {
      latestPlaybackRef.current = { ...latestPlaybackRef.current, ...syncPayload };
      if (meta.isSelfTriggered && meta.eventType === 'seek') {
        return;
      }
      if (meta.initial || meta.eventType === 'seek' || meta.eventType === 'media-change') {
        seekLocalPlayer(syncPayload.currentTime || 0);
      }
    },
    [seekLocalPlayer]
  );

  const room = useSocketRoom({
    roomId,
    user: socketUser,
    onRemotePlaybackSync,
    getLocalPlaybackState,
    seekLocalPlayer
  });

  latestPlaybackRef.current = room.playback;

  const screen = useScreenShare({
    socketRef: room.socketRef,
    connectionState: room.connectionState,
    selfSocketId: room.self?.socketId,
    participants: room.participants,
    screenShare: room.screenShare,
    emitScreenShareState: room.emitScreenShareState
  });

  const isRoomSaved = Boolean(roomId && savedRooms.some((item) => item.room_id === roomId));

  const handleToggleSaveRoom = async () => {
    if (!roomId) return;
    if (isRoomSaved) {
      const next = await removeRoomBookmark(currentUserId, roomId);
      setSavedRooms(next);
    } else {
      const next = await saveRoomBookmark(currentUserId, {
        roomId,
        title: room.playback.mediaTitle || `Room ${roomId}`,
        mediaUrl: room.playback.mediaUrl
      });
      setSavedRooms(next);
    }
  };

  const handlePlayPause = () => {
    if (!room.canControl) return;
    const live = getLocalPlaybackState();
    room.emitPlaybackEvent({
      type: room.playback.isPlaying ? 'pause' : 'play',
      currentTime: live.currentTime,
      duration: live.duration
    });
  };

  const handleSeek = (seconds) => {
    if (!room.canControl) return;
    latestPlaybackRef.current = { ...latestPlaybackRef.current, currentTime: seconds };
    seekLocalPlayer(seconds);
    room.emitPlaybackEvent({
      type: 'seek',
      currentTime: seconds,
      isPlaying: room.playback.isPlaying
    });
  };

  const handleRateChange = (playbackRate) => {
    if (!room.canControl) return;
    room.emitPlaybackEvent({
      type: 'rate-change',
      playbackRate
    });
  };

  const handleManualSync = () => {
    const target = room.playback.currentTime || 0;
    seekLocalPlayer(target);
  };

  const handlePlayDirect = ({ mediaUrl, mediaTitle }) => {
    if (!room.canControl) return;
    room.emitPlaybackEvent({
      type: 'media-change',
      mediaUrl,
      mediaTitle,
      autoPlay: true
    });
  };

  const handleProfileChange = (patch) => {
    const next = saveProfilePreferences(patch);
    setProfilePrefs(next);
    if (roomId && patch?.nickname) {
      room.renameSelf(patch.nickname);
    }
  };

  const handleRenameSelf = async (nextName) => {
    const cleaned = String(nextName || '').trim().slice(0, 28);
    if (!cleaned) return { ok: false, error: 'Display name cannot be empty.' };
    const nextPrefs = saveProfilePreferences({ nickname: cleaned });
    setProfilePrefs(nextPrefs);
    if (roomId) {
      return room.renameSelf(cleaned);
    }
    return { ok: true };
  };

  const activeDisplayName = (roomId && room.self?.username) || storedNickname;
  const combinedError = room.error || screen.shareError;

  return (
    <div className="min-h-screen bg-[#FAF7FF] text-[#1A1033] flex flex-col">
      <Navbar
        roomId={roomId}
        viewerCount={room.participants.length}
        connectionState={room.connectionState}
        isSharingScreen={screen.isSharingLocally}
        isRoomSaved={isRoomSaved}
        nickname={activeDisplayName}
        onGoLobby={() => navigateTo('/')}
        onToggleScreenShare={() =>
          screen.isSharingLocally ? screen.stopSharing() : screen.startSharing()
        }
        onToggleSaveRoom={handleToggleSaveRoom}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenMobileDrawer={() => setMobileDrawerOpen(true)}
      />

      {!roomId ? (
        <LobbyView
          savedRooms={savedRooms}
          onEnterRoom={(code) => navigateTo(`/room/${code}`)}
          onRemoveSavedRoom={async (code) => {
            const next = await removeRoomBookmark(currentUserId, code);
            setSavedRooms(next);
          }}
        />
      ) : (
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 sm:px-6 sm:py-5">
          {combinedError && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm text-rose-900"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
                <span>{combinedError}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss error message"
                onClick={() => {
                  room.clearError();
                  screen.clearShareError();
                }}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md hover:bg-rose-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
            {/* Left Workspace: Room Title + Video Stage + Playlist Queue */}
            <div className="min-w-0 flex-1 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1
                      className="truncate text-lg sm:text-xl font-bold text-[#1A1033]"
                      data-testid="room-media-title"
                    >
                      {room.playback.mediaTitle || 'Outer Space Tour'}
                    </h1>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#C9AEFF] bg-[#E6D9FF] px-2.5 py-1 text-xs font-semibold text-[#1A1033]"
                      data-testid="live-watching-badge"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                      <span>{room.participants.length} Watching</span>
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#463370] font-mono">
                    Sync: {room.connectionState}
                    {room.lastDriftInfo?.drift > 0 ? ` | Drift ${room.lastDriftInfo.drift}s` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {room.isHost ? (
                    <button
                      type="button"
                      onClick={() => room.toggleHostControls(!room.hostControlsOnly)}
                      data-testid="header-host-controls-btn"
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition ${
                        room.hostControlsOnly
                          ? 'border-[#B79AFF] bg-[#B79AFF] text-[#1A1033] hover:bg-[#C9AEFF]'
                          : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#E6D9FF]'
                      }`}
                    >
                      {room.hostControlsOnly ? (
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {room.hostControlsOnly ? 'Host Controls Active' : 'Host Controls Off'}
                      </span>
                    </button>
                  ) : (
                    <span
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium ${
                        room.hostControlsOnly
                          ? 'border-[#B79AFF] bg-[#E6D9FF] text-[#1A1033]'
                          : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033]'
                      }`}
                    >
                      {room.hostControlsOnly ? (
                        <Lock className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                      )}
                      <span>
                        {room.hostControlsOnly ? 'Host Controls Active' : 'Open Room Controls'}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <VideoPlayerStage
                playback={room.playback}
                canControl={room.canControl}
                hostControlsOnly={room.hostControlsOnly}
                isHost={room.isHost}
                reactions={room.reactions}
                screenShare={room.screenShare}
                localScreenStream={screen.localStream}
                remoteScreenStream={screen.remoteStream}
                lastDriftInfo={room.lastDriftInfo}
                playerRef={playerRef}
                stageSeekRef={stageSeekRef}
                localDemoStateRef={localDemoStateRef}
                onPlayPause={handlePlayPause}
                onSeek={handleSeek}
                onRateChange={handleRateChange}
                onDuration={(d) => {
                  localDemoStateRef.current.duration = d;
                  latestPlaybackRef.current = { ...latestPlaybackRef.current, duration: d };
                }}
                onProgress={(sec) => {
                  latestPlaybackRef.current = { ...latestPlaybackRef.current, currentTime: sec };
                }}
                onEnded={() => {
                  if (room.isHost || !room.hostControlsOnly) {
                    room.playNextQueueItem();
                  }
                }}
                onManualSync={handleManualSync}
                onSwitchToOfflineDemo={() =>
                  handlePlayDirect({
                    mediaUrl: 'local://outer-space-tour',
                    mediaTitle: 'Outer Space Tour'
                  })
                }
                onStopScreenShare={screen.stopSharing}
              />

              <PlaylistQueue
                queue={room.queue}
                canControl={room.canControl}
                selfUserId={currentUserId}
                onAddQueue={room.addQueueItem}
                onPlayDirect={handlePlayDirect}
                onUpvote={room.upvoteQueueItem}
                onPlayNow={room.playQueueItemNow}
                onRemove={room.removeQueueItem}
              />
            </div>

            {/* Right Sidebar: Floating Glass Chat & Participants */}
            <div className="w-full lg:w-[360px] xl:w-[400px] shrink-0">
              <SocialSidebar
                isOpenMobile={mobileDrawerOpen}
                onCloseMobile={() => setMobileDrawerOpen(false)}
                messages={room.messages}
                participants={room.participants}
                self={room.self}
                isHost={room.isHost}
                hostControlsOnly={room.hostControlsOnly}
                onSendMessage={room.sendChatMessage}
                onSendReaction={room.sendReaction}
                onToggleHostControls={room.toggleHostControls}
                onSetRole={room.setParticipantRole}
                onRenameSelf={handleRenameSelf}
              />
            </div>
          </div>
        </main>
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        session={session}
        profilePrefs={profilePrefs}
        onSessionChange={setSession}
        onProfileChange={handleProfileChange}
      />
    </div>
  );
}
