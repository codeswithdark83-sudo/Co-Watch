import crypto from 'node:crypto';

const DEFAULT_MEDIA = {
  mediaUrl: 'local://outer-space-tour',
  mediaTitle: 'Outer Space Tour',
  mediaType: 'local-demo'
};

const DEFAULT_QUEUE = [
  {
    id: 'q_default_1',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    title: 'Orbital Telemetry Stream (HLS)',
    mediaType: 'hls',
    addedBy: 'Room Preset',
    upvotes: 1,
    upvotedBy: [],
    addedAt: new Date().toISOString()
  },
  {
    id: 'q_default_2',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
    title: 'Deep Nebula Short Film (MP4)',
    mediaType: 'mp4',
    addedBy: 'Room Preset',
    upvotes: 0,
    upvotedBy: [],
    addedAt: new Date().toISOString()
  }
];

export function normalizeRoomId(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 32);
  return cleaned;
}

export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

export function detectMediaType(url) {
  const value = String(url || '').toLowerCase();
  if (value.startsWith('local://')) return 'local-demo';
  if (value.includes('youtube.com') || value.includes('youtu.be')) return 'youtube';
  if (value.includes('twitch.tv')) return 'twitch';
  if (value.includes('.m3u8')) return 'hls';
  if (value.includes('.mp4') || value.includes('.webm') || value.includes('.mov')) return 'mp4';
  return 'stream';
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  getOrCreateRoom(rawRoomId, options = {}) {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId || roomId.length < 2) {
      throw new Error('Room ID must be at least 2 alphanumeric characters.');
    }

    if (this.rooms.has(roomId)) {
      return this.rooms.get(roomId);
    }

    const room = {
      roomId,
      name: options.name || `Watch Room ${roomId}`,
      createdAt: new Date().toISOString(),
      hostSocketId: null,
      hostControlsOnly: options.hostControlsOnly !== undefined ? Boolean(options.hostControlsOnly) : true,
      participants: [],
      playback: {
        mediaUrl: options.mediaUrl || DEFAULT_MEDIA.mediaUrl,
        mediaTitle: options.mediaTitle || DEFAULT_MEDIA.mediaTitle,
        mediaType: detectMediaType(options.mediaUrl || DEFAULT_MEDIA.mediaUrl),
        isPlaying: false,
        currentTime: 0,
        playbackRate: 1,
        duration: 0,
        updatedAt: Date.now()
      },
      queue: DEFAULT_QUEUE.map((item) => ({ ...item, upvotedBy: [...item.upvotedBy] })),
      messages: [],
      screenShare: {
        active: false,
        sharerSocketId: null,
        sharerName: null
      }
    };

    this.rooms.set(roomId, room);
    return room;
  }

  getRoom(rawRoomId) {
    const roomId = normalizeRoomId(rawRoomId);
    return this.rooms.get(roomId) || null;
  }

  listRoomSummaries() {
    return Array.from(this.rooms.values()).map((room) => ({
      roomId: room.roomId,
      name: room.name,
      viewerCount: room.participants.length,
      mediaTitle: room.playback.mediaTitle,
      isPlaying: room.playback.isPlaying,
      hostControlsOnly: room.hostControlsOnly,
      createdAt: room.createdAt
    }));
  }

  getEstimatedCurrentTime(room) {
    if (!room.playback.isPlaying) {
      return room.playback.currentTime;
    }
    const elapsedSec = Math.max(0, (Date.now() - room.playback.updatedAt) / 1000);
    return room.playback.currentTime + elapsedSec * (room.playback.playbackRate || 1);
  }

  joinRoom(rawRoomId, socketId, user = {}) {
    const room = this.getOrCreateRoom(rawRoomId);
    const existingIdx = room.participants.findIndex((p) => p.socketId === socketId);

    const isFirstParticipant = room.participants.length === 0;
    const role = isFirstParticipant || !room.hostSocketId ? 'Host' : 'Member';

    const participant = {
      socketId,
      userId: user.userId || `guest_${socketId.slice(0, 6)}`,
      username: String(user.username || `Viewer_${socketId.slice(0, 4)}`).trim().slice(0, 28),
      role,
      joinedAt: new Date().toISOString()
    };

    if (existingIdx >= 0) {
      room.participants[existingIdx] = { ...room.participants[existingIdx], ...participant };
    } else {
      room.participants.push(participant);
    }

    if (role === 'Host') {
      room.hostSocketId = socketId;
    }

    return {
      room,
      participant,
      shouldPollHost: Boolean(room.hostSocketId && room.hostSocketId !== socketId)
    };
  }

  leaveRoom(rawRoomId, socketId) {
    const room = this.getRoom(rawRoomId);
    if (!room) return null;

    const departing = room.participants.find((p) => p.socketId === socketId) || null;
    room.participants = room.participants.filter((p) => p.socketId !== socketId);

    let newHost = null;
    if (room.hostSocketId === socketId) {
      room.hostSocketId = null;
      if (room.participants.length > 0) {
        const modCandidate = room.participants.find((p) => p.role === 'Mod');
        const promoted = modCandidate || room.participants[0];
        promoted.role = 'Host';
        room.hostSocketId = promoted.socketId;
        newHost = promoted;
      }
    }

    let screenShareStopped = false;
    if (room.screenShare.active && room.screenShare.sharerSocketId === socketId) {
      room.screenShare = { active: false, sharerSocketId: null, sharerName: null };
      screenShareStopped = true;
    }

    if (room.participants.length === 0) {
      room.playback.isPlaying = false;
    }

    return { room, departing, newHost, screenShareStopped };
  }

  canControl(room, socketId) {
    if (!room) return false;
    if (!room.hostControlsOnly) return true;
    return room.hostSocketId === socketId;
  }

  applyPlaybackEvent(rawRoomId, socketId, event = {}) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (!this.canControl(room, socketId)) {
      throw new Error('Host Controls Active: only the host can change playback.');
    }

    const now = Date.now();
    const type = event.type;

    if (type === 'play') {
      room.playback.isPlaying = true;
      if (typeof event.currentTime === 'number' && Number.isFinite(event.currentTime)) {
        room.playback.currentTime = Math.max(0, event.currentTime);
      }
    } else if (type === 'pause') {
      room.playback.isPlaying = false;
      if (typeof event.currentTime === 'number' && Number.isFinite(event.currentTime)) {
        room.playback.currentTime = Math.max(0, event.currentTime);
      } else {
        room.playback.currentTime = this.getEstimatedCurrentTime(room);
      }
    } else if (type === 'seek') {
      if (typeof event.currentTime === 'number' && Number.isFinite(event.currentTime)) {
        room.playback.currentTime = Math.max(0, event.currentTime);
      }
      if (typeof event.isPlaying === 'boolean') {
        room.playback.isPlaying = event.isPlaying;
      }
    } else if (type === 'rate-change') {
      const rate = Number(event.playbackRate);
      if (Number.isFinite(rate) && rate >= 0.25 && rate <= 5) {
        room.playback.currentTime = this.getEstimatedCurrentTime(room);
        room.playback.playbackRate = rate;
      }
    } else if (type === 'media-change') {
      const mediaUrl = String(event.mediaUrl || '').trim();
      if (!mediaUrl) throw new Error('Media URL is required.');
      room.playback.mediaUrl = mediaUrl;
      room.playback.mediaTitle = String(event.mediaTitle || mediaUrl).trim().slice(0, 120);
      room.playback.mediaType = detectMediaType(mediaUrl);
      room.playback.currentTime = 0;
      room.playback.isPlaying = event.autoPlay !== undefined ? Boolean(event.autoPlay) : true;
    }

    if (typeof event.duration === 'number' && Number.isFinite(event.duration) && event.duration > 0) {
      room.playback.duration = event.duration;
    }

    room.playback.updatedAt = now;
    return room.playback;
  }

  recordHeartbeat(rawRoomId, socketId, payload = {}) {
    const room = this.getRoom(rawRoomId);
    if (!room) return null;
    if (room.hostSocketId && room.hostSocketId !== socketId) {
      return null;
    }

    if (typeof payload.currentTime === 'number' && Number.isFinite(payload.currentTime)) {
      room.playback.currentTime = Math.max(0, payload.currentTime);
    }
    if (typeof payload.isPlaying === 'boolean') {
      room.playback.isPlaying = payload.isPlaying;
    }
    if (typeof payload.playbackRate === 'number' && Number.isFinite(payload.playbackRate)) {
      room.playback.playbackRate = payload.playbackRate;
    }
    if (typeof payload.duration === 'number' && Number.isFinite(payload.duration) && payload.duration > 0) {
      room.playback.duration = payload.duration;
    }
    room.playback.updatedAt = Date.now();
    return {
      ...room.playback,
      serverTimestamp: room.playback.updatedAt
    };
  }

  toggleHostControls(rawRoomId, socketId, enabled) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (room.hostSocketId !== socketId) {
      throw new Error('Only the host can change room control permissions.');
    }
    room.hostControlsOnly = Boolean(enabled);
    return room.hostControlsOnly;
  }

  setParticipantRole(rawRoomId, requesterSocketId, targetSocketId, role) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (room.hostSocketId !== requesterSocketId) {
      throw new Error('Only the host can assign roles.');
    }
    if (!['Host', 'Mod', 'Member'].includes(role)) {
      throw new Error('Invalid role.');
    }
    const target = room.participants.find((p) => p.socketId === targetSocketId);
    if (!target) throw new Error('Participant not found.');

    if (role === 'Host') {
      const currentHost = room.participants.find((p) => p.socketId === room.hostSocketId);
      if (currentHost) currentHost.role = 'Mod';
      target.role = 'Host';
      room.hostSocketId = target.socketId;
    } else if (target.socketId !== room.hostSocketId) {
      target.role = role;
    }
    return room.participants;
  }

  renameParticipant(rawRoomId, socketId, nextUsername) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    const cleaned = String(nextUsername || '').trim().slice(0, 28);
    if (!cleaned) throw new Error('Display name cannot be empty.');
    const participant = room.participants.find((p) => p.socketId === socketId);
    if (!participant) throw new Error('Participant not found.');
    participant.username = cleaned;
    let screenShareUpdated = false;
    if (room.screenShare.active && room.screenShare.sharerSocketId === socketId) {
      room.screenShare.sharerName = cleaned;
      screenShareUpdated = true;
    }
    return { room, participant, screenShareUpdated };
  }

  addToQueue(rawRoomId, socketId, item = {}) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (!this.canControl(room, socketId)) {
      throw new Error('Host Controls Active: only the host can add to the playlist.');
    }
    const url = String(item.url || '').trim();
    if (!url) throw new Error('Video URL is required.');
    const participant = room.participants.find((p) => p.socketId === socketId);
    const entry = {
      id: `q_${crypto.randomUUID().slice(0, 8)}`,
      url,
      title: String(item.title || url).trim().slice(0, 100),
      mediaType: detectMediaType(url),
      addedBy: participant?.username || 'Viewer',
      upvotes: 0,
      upvotedBy: [],
      addedAt: new Date().toISOString()
    };
    room.queue.push(entry);
    return room.queue;
  }

  upvoteQueueItem(rawRoomId, socketId, itemId) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    const item = room.queue.find((q) => q.id === itemId);
    if (!item) throw new Error('Playlist item not found.');

    const participant = room.participants.find((p) => p.socketId === socketId);
    const voterKey = participant?.userId || socketId;

    if (item.upvotedBy.includes(voterKey)) {
      item.upvotedBy = item.upvotedBy.filter((id) => id !== voterKey);
    } else {
      item.upvotedBy.push(voterKey);
    }
    item.upvotes = item.upvotedBy.length;

    room.queue.sort((a, b) => b.upvotes - a.upvotes || a.addedAt.localeCompare(b.addedAt));
    return room.queue;
  }

  playQueueItemNow(rawRoomId, socketId, itemId) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (!this.canControl(room, socketId)) {
      throw new Error('Host Controls Active: only the host can switch media.');
    }
    const idx = room.queue.findIndex((q) => q.id === itemId);
    if (idx < 0) throw new Error('Playlist item not found.');
    const [selected] = room.queue.splice(idx, 1);
    const playback = this.applyPlaybackEvent(rawRoomId, socketId, {
      type: 'media-change',
      mediaUrl: selected.url,
      mediaTitle: selected.title,
      autoPlay: true
    });
    return { playback, queue: room.queue };
  }

  playNextFromQueue(rawRoomId, socketId) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (room.hostSocketId && room.hostSocketId !== socketId && room.hostControlsOnly) {
      return null;
    }
    if (room.queue.length === 0) {
      room.playback.isPlaying = false;
      room.playback.updatedAt = Date.now();
      return { playback: room.playback, queue: room.queue, advanced: false };
    }
    const nextItem = room.queue.shift();
    room.playback.mediaUrl = nextItem.url;
    room.playback.mediaTitle = nextItem.title;
    room.playback.mediaType = nextItem.mediaType;
    room.playback.currentTime = 0;
    room.playback.isPlaying = true;
    room.playback.updatedAt = Date.now();
    return { playback: room.playback, queue: room.queue, advanced: true };
  }

  removeQueueItem(rawRoomId, socketId, itemId) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    if (!this.canControl(room, socketId)) {
      throw new Error('Host Controls Active: only the host can remove items.');
    }
    room.queue = room.queue.filter((q) => q.id !== itemId);
    return room.queue;
  }

  addMessage(rawRoomId, socketId, text) {
    const room = this.getRoom(rawRoomId);
    if (!room) throw new Error('Room not found.');
    const cleaned = String(text || '').trim().slice(0, 500);
    if (!cleaned) throw new Error('Message cannot be empty.');
    const participant = room.participants.find((p) => p.socketId === socketId);
    const msg = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      socketId,
      userId: participant?.userId || socketId,
      username: participant?.username || 'Viewer',
      role: participant?.role || 'Member',
      text: cleaned,
      timestamp: new Date().toISOString()
    };
    room.messages.push(msg);
    if (room.messages.length > 200) {
      room.messages.shift();
    }
    return msg;
  }

  getRoomSnapshot(room) {
    return {
      roomId: room.roomId,
      name: room.name,
      hostSocketId: room.hostSocketId,
      hostControlsOnly: room.hostControlsOnly,
      participants: room.participants,
      viewerCount: room.participants.length,
      playback: {
        ...room.playback,
        currentTime: this.getEstimatedCurrentTime(room),
        serverTimestamp: Date.now()
      },
      queue: room.queue,
      messages: room.messages,
      screenShare: room.screenShare
    };
  }
}
