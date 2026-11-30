import React, { useEffect, useState } from 'react';
import { Plus, ArrowRight, Bookmark, Trash2, Users, RefreshCw } from 'lucide-react';

export default function LobbyView({
  savedRooms,
  onEnterRoom,
  onRemoveSavedRoom
}) {
  const [roomTitle, setRoomTitle] = useState('Outer Space Tour');
  const [hostControlsOnly, setHostControlsOnly] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [activeRooms, setActiveRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [lobbyError, setLobbyError] = useState(null);
  const [creating, setCreating] = useState(false);

  const loadActiveRooms = async () => {
    setLoadingRooms(true);
    setLobbyError(null);
    try {
      const res = await fetch('/api/rooms');
      if (!res.ok) throw new Error('Unable to load active rooms.');
      const payload = await res.json();
      setActiveRooms(payload.rooms || []);
    } catch (err) {
      setLobbyError(err.message || 'Server unavailable.');
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    loadActiveRooms();
  }, []);

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    setCreating(true);
    setLobbyError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roomTitle.trim() || 'Co-Watch Session',
          mediaTitle: roomTitle.trim() || 'Outer Space Tour',
          hostControlsOnly
        })
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not create room.');
      onEnterRoom(payload.room.roomId);
    } catch (err) {
      setLobbyError(err.message || 'Failed to create room.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinRoom = (e) => {
    e.preventDefault();
    setLobbyError(null);
    const cleaned = joinCode
      .trim()
      .replace(/^.*\/room\//i, '')
      .replace(/[^A-Za-z0-9_-]/g, '');
    if (cleaned.length < 2) {
      setLobbyError('Enter a room code of at least 2 alphanumeric characters.');
      return;
    }
    onEnterRoom(cleaned);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-8 max-w-2xl">
        <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#1A1033]">
          Synchronized Watch Rooms
        </h1>
        <p className="mt-2 text-sm sm:text-base text-[#463370] leading-relaxed">
          Start a shared room for YouTube, Twitch, HLS, MP4, or live screen sharing. Playback timestamps, queue votes, and chat stay aligned in real time.
        </p>
      </div>

      {lobbyError && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          {lobbyError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create Room Panel */}
        <section
          aria-labelledby="create-room-heading"
          className="lg:col-span-7 rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] p-5 sm:p-6"
        >
          <h2 id="create-room-heading" className="text-lg font-semibold text-[#1A1033] mb-4">
            Create a New Room
          </h2>

          <form onSubmit={handleCreateRoom} className="space-y-4">
            <div>
              <label htmlFor="create-room-title" className="block text-xs font-medium text-[#463370] mb-1.5">
                Room Title
              </label>
              <input
                id="create-room-title"
                type="text"
                value={roomTitle}
                onChange={(e) => setRoomTitle(e.target.value)}
                placeholder="Outer Space Tour"
                className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-sm text-[#1A1033] placeholder:text-[#5B3EA8]/70"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#D9C5FF] bg-[#E6D9FF]/60 px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium text-[#1A1033]">Host Controls Active</p>
                <p className="text-xs text-[#463370]">
                  Restrict play, pause, seek, and queue edits to the host by default
                </p>
              </div>
              <input
                id="create-host-controls"
                type="checkbox"
                checked={hostControlsOnly}
                onChange={(e) => setHostControlsOnly(e.target.checked)}
                aria-label="Enable host-only playback controls"
                className="h-5 w-5 accent-[#5B3EA8]"
              />
            </div>

            <button
              type="submit"
              disabled={creating}
              data-testid="create-room-btn"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#B79AFF] px-4 text-sm font-semibold text-[#1A1033] transition hover:bg-[#C9AEFF] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{creating ? 'Creating Room...' : 'Launch Watch Room'}</span>
            </button>
          </form>
        </section>

        {/* Join Existing Room + Saved Rooms */}
        <div className="lg:col-span-5 space-y-6">
          <section
            aria-labelledby="join-room-heading"
            className="rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] p-5"
          >
            <h2 id="join-room-heading" className="text-lg font-semibold text-[#1A1033] mb-3">
              Join by Room Code
            </h2>
            <form onSubmit={handleJoinRoom} className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1">
                <label htmlFor="join-room-code" className="sr-only">
                  Room code or link
                </label>
                <input
                  id="join-room-code"
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Enter code (e.g. NOVA42)"
                  data-testid="join-room-input"
                  className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 font-mono text-sm text-[#1A1033] placeholder:font-sans placeholder:text-[#463370]/70"
                />
              </div>
              <button
                type="submit"
                data-testid="join-room-btn"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#C9AEFF] px-4 text-sm font-semibold text-[#1A1033] transition hover:bg-[#B79AFF]"
              >
                <span>Join Room</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          </section>

          <section
            aria-labelledby="saved-rooms-heading"
            className="rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] p-5"
          >
            <div className="flex items-center gap-2 mb-3">
              <Bookmark className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
              <h2 id="saved-rooms-heading" className="text-base font-semibold text-[#1A1033]">
                Saved Rooms
              </h2>
            </div>

            {savedRooms.length === 0 ? (
              <p className="text-xs text-[#463370] py-3">
                No saved rooms yet. Click the bookmark button inside any room to save it here.
              </p>
            ) : (
              <ul className="space-y-2">
                {savedRooms.map((item) => (
                  <li
                    key={item.room_id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => onEnterRoom(item.room_id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-sm font-medium text-[#1A1033]">{item.title}</p>
                      <p className="font-mono text-xs text-[#5B3EA8]">/{item.room_id}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSavedRoom(item.room_id)}
                      aria-label={`Remove saved room ${item.room_id}`}
                      className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-[#463370] hover:bg-[#E6D9FF] hover:text-rose-700"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Live Active Rooms Directory */}
      <section aria-labelledby="active-rooms-heading" className="mt-8">
        <div className="flex items-center justify-between mb-3">
          <h2 id="active-rooms-heading" className="text-base font-semibold text-[#1A1033]">
            Active Rooms on Server
          </h2>
          <button
            type="button"
            onClick={loadActiveRooms}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-3 text-xs font-medium text-[#1A1033] hover:bg-[#E6D9FF]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {loadingRooms ? (
          <div className="rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] px-4 py-6 text-sm text-[#463370]">
            Loading active rooms...
          </div>
        ) : activeRooms.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#C9AEFF] bg-[#F2ECFF] px-4 py-6 text-sm text-[#463370]">
            No active rooms right now. Create one above to start watching.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeRooms.map((room) => (
              <button
                key={room.roomId}
                type="button"
                onClick={() => onEnterRoom(room.roomId)}
                className="flex flex-col justify-between rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] p-4 text-left transition hover:border-[#B79AFF] hover:bg-[#E6D9FF]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[#5B3EA8]">/{room.roomId}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-[#463370]">
                      <Users className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                      {room.viewerCount}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-sm font-semibold text-[#1A1033]">
                    {room.mediaTitle}
                  </p>
                </div>
                <p className="mt-3 text-xs text-[#463370]">
                  {room.isPlaying ? 'Playing now' : 'Paused'}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
