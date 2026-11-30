import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { Server } from 'socket.io';
import { RoomManager, generateRoomId, normalizeRoomId } from './roomManager.js';
import { createStorageAdapter } from './supabaseFallback.js';
import { handleStreamProxy, handleStreamProxyStatus } from './streamProxy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || '*';
const CLIENT_DIST_DIR = path.resolve(__dirname, '../client/dist');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: CLIENT_ORIGIN,
    methods: ['GET', 'POST', 'DELETE']
  }
});

const roomManager = new RoomManager();
const storage = createStorageAdapter();

app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json());
app.use('/uploads', express.static(UPLOADS_DIR));

app.get('/api/stream-proxy/status', handleStreamProxyStatus);
app.get('/api/stream-proxy', handleStreamProxy);
app.head('/api/stream-proxy', handleStreamProxy);

app.post(
  '/api/upload',
  express.raw({ type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'], limit: '100mb' }),
  (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Empty video file payload.' });
      }
      const rawName = String(req.headers['x-file-name'] || 'upload.mp4');
      const extMatch = rawName.toLowerCase().match(/\.(mp4|webm|mov)$/);
      const ext = extMatch ? extMatch[0] : '.mp4';
      const safeName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const targetPath = path.join(UPLOADS_DIR, safeName);
      fs.writeFileSync(targetPath, req.body);
      return res.status(201).json({
        url: `/uploads/${safeName}`,
        title: rawName.replace(/\.(mp4|webm|mov)$/i, '').replace(/[-_]+/g, ' ').slice(0, 80) || 'Uploaded Video'
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Upload failed.' });
    }
  }
);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    storageMode: storage.mode,
    activeRooms: roomManager.rooms.size,
    timestamp: new Date().toISOString()
  });
});

app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: roomManager.listRoomSummaries() });
});

app.post('/api/rooms', (req, res) => {
  try {
    const requestedId = req.body?.roomId ? normalizeRoomId(req.body.roomId) : generateRoomId();
    const room = roomManager.getOrCreateRoom(requestedId, {
      name: req.body?.name,
      mediaUrl: req.body?.mediaUrl,
      mediaTitle: req.body?.mediaTitle,
      hostControlsOnly: req.body?.hostControlsOnly
    });
    res.status(201).json({ room: roomManager.getRoomSnapshot(room) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/rooms/:roomId', (req, res) => {
  const room = roomManager.getRoom(req.params.roomId);
  if (!room) {
    return res.status(404).json({ error: 'Room not found.' });
  }
  return res.json({ room: roomManager.getRoomSnapshot(room) });
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const result = await storage.signUp(req.body || {});
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const result = await storage.signIn(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const user = await storage.getUserFromToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated.', mode: storage.mode });
  }
  return res.json({ user, mode: storage.mode });
});

app.get('/api/saved-rooms', async (req, res) => {
  const userId = String(req.query.userId || req.headers['x-user-id'] || '').trim();
  if (!userId) {
    return res.status(400).json({ error: 'userId is required.' });
  }
  const rooms = await storage.listSavedRooms(userId);
  return res.json({ rooms, mode: storage.mode });
});

app.post('/api/saved-rooms', async (req, res) => {
  const userId = String(req.body?.userId || '').trim();
  const roomId = normalizeRoomId(req.body?.roomId);
  if (!userId || !roomId) {
    return res.status(400).json({ error: 'userId and valid roomId are required.' });
  }
  const saved = await storage.saveRoom(userId, {
    roomId,
    title: req.body?.title,
    mediaUrl: req.body?.mediaUrl
  });
  return res.status(201).json({ room: saved, mode: storage.mode });
});

app.delete('/api/saved-rooms/:roomId', async (req, res) => {
  const userId = String(req.query.userId || req.headers['x-user-id'] || '').trim();
  const roomId = normalizeRoomId(req.params.roomId);
  if (!userId || !roomId) {
    return res.status(400).json({ error: 'userId and valid roomId are required.' });
  }
  await storage.deleteSavedRoom(userId, roomId);
  return res.json({ ok: true });
});

io.on('connection', (socket) => {
  socket.data.roomId = null;

  socket.on('join-room', ({ roomId, user }, ack) => {
    try {
      const normalized = normalizeRoomId(roomId);
      if (socket.data.roomId && socket.data.roomId !== normalized) {
        const prev = roomManager.leaveRoom(socket.data.roomId, socket.id);
        socket.leave(socket.data.roomId);
        if (prev) {
          io.to(socket.data.roomId).emit('participants-updated', {
            participants: prev.room.participants,
            viewerCount: prev.room.participants.length,
            hostSocketId: prev.room.hostSocketId,
            newHost: prev.newHost
          });
        }
      }

      const { room, participant, shouldPollHost } = roomManager.joinRoom(normalized, socket.id, user);
      socket.data.roomId = room.roomId;
      socket.join(room.roomId);

      const snapshot = roomManager.getRoomSnapshot(room);
      socket.emit('room-state', { ...snapshot, self: participant });

      io.to(room.roomId).emit('participants-updated', {
        participants: room.participants,
        viewerCount: room.participants.length,
        hostSocketId: room.hostSocketId
      });

      // Join Room Sync: poll the active host for exact live playback timestamp.
      if (shouldPollHost && room.hostSocketId) {
        io.to(room.hostSocketId).emit('request-host-sync', {
          targetSocketId: socket.id
        });
      }

      if (typeof ack === 'function') {
        ack({ ok: true, room: snapshot, self: participant });
      }
    } catch (err) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: err.message });
      } else {
        socket.emit('room-error', { error: err.message });
      }
    }
  });

  socket.on('host-sync-response', ({ targetSocketId, currentTime, isPlaying, playbackRate, mediaUrl, mediaTitle }) => {
    const roomId = socket.data.roomId;
    const room = roomManager.getRoom(roomId);
    if (!room || room.hostSocketId !== socket.id || !targetSocketId) return;

    if (typeof currentTime === 'number' && Number.isFinite(currentTime)) {
      room.playback.currentTime = Math.max(0, currentTime);
    }
    if (typeof isPlaying === 'boolean') {
      room.playback.isPlaying = isPlaying;
    }
    if (typeof playbackRate === 'number' && Number.isFinite(playbackRate)) {
      room.playback.playbackRate = playbackRate;
    }
    room.playback.updatedAt = Date.now();

    io.to(targetSocketId).emit('initial-sync', {
      ...room.playback,
      mediaUrl: mediaUrl || room.playback.mediaUrl,
      mediaTitle: mediaTitle || room.playback.mediaTitle,
      serverTimestamp: room.playback.updatedAt
    });
  });

  socket.on('playback-event', (payload, ack) => {
    const roomId = socket.data.roomId;
    try {
      const playback = roomManager.applyPlaybackEvent(roomId, socket.id, payload);
      io.to(roomId).emit('playback-synced', {
        ...playback,
        triggeredBy: socket.id,
        eventType: payload?.type,
        serverTimestamp: playback.updatedAt
      });
      if (typeof ack === 'function') ack({ ok: true, playback });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
      else socket.emit('room-error', { error: err.message });
    }
  });

  socket.on('sync-heartbeat', (payload) => {
    const roomId = socket.data.roomId;
    const syncState = roomManager.recordHeartbeat(roomId, socket.id, payload);
    if (!syncState) return;
    socket.to(roomId).emit('sync-state', syncState);
  });

  socket.on('toggle-host-controls', ({ enabled }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const hostControlsOnly = roomManager.toggleHostControls(roomId, socket.id, enabled);
      io.to(roomId).emit('host-controls-updated', { hostControlsOnly });
      if (typeof ack === 'function') ack({ ok: true, hostControlsOnly });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
      else socket.emit('room-error', { error: err.message });
    }
  });

  socket.on('set-role', ({ targetSocketId, role }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const participants = roomManager.setParticipantRole(roomId, socket.id, targetSocketId, role);
      const room = roomManager.getRoom(roomId);
      io.to(roomId).emit('participants-updated', {
        participants,
        viewerCount: participants.length,
        hostSocketId: room.hostSocketId
      });
      if (typeof ack === 'function') ack({ ok: true, participants });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('rename-user', ({ username }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const { room, participant, screenShareUpdated } = roomManager.renameParticipant(
        roomId,
        socket.id,
        username
      );
      io.to(roomId).emit('participants-updated', {
        participants: room.participants,
        viewerCount: room.participants.length,
        hostSocketId: room.hostSocketId
      });
      if (screenShareUpdated) {
        io.to(roomId).emit('screen-share-updated', room.screenShare);
      }
      if (typeof ack === 'function') ack({ ok: true, participant });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('queue-add', (item, ack) => {
    const roomId = socket.data.roomId;
    try {
      const queue = roomManager.addToQueue(roomId, socket.id, item);
      io.to(roomId).emit('queue-updated', { queue });
      if (typeof ack === 'function') ack({ ok: true, queue });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
      else socket.emit('room-error', { error: err.message });
    }
  });

  socket.on('queue-upvote', ({ itemId }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const queue = roomManager.upvoteQueueItem(roomId, socket.id, itemId);
      io.to(roomId).emit('queue-updated', { queue });
      if (typeof ack === 'function') ack({ ok: true, queue });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('queue-play-now', ({ itemId }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const { playback, queue } = roomManager.playQueueItemNow(roomId, socket.id, itemId);
      io.to(roomId).emit('queue-updated', { queue });
      io.to(roomId).emit('playback-synced', {
        ...playback,
        triggeredBy: socket.id,
        eventType: 'media-change',
        serverTimestamp: playback.updatedAt
      });
      if (typeof ack === 'function') ack({ ok: true, playback, queue });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
      else socket.emit('room-error', { error: err.message });
    }
  });

  socket.on('queue-next', (ack) => {
    const roomId = socket.data.roomId;
    try {
      const result = roomManager.playNextFromQueue(roomId, socket.id);
      if (!result) return;
      io.to(roomId).emit('queue-updated', { queue: result.queue });
      io.to(roomId).emit('playback-synced', {
        ...result.playback,
        triggeredBy: socket.id,
        eventType: result.advanced ? 'media-change' : 'pause',
        serverTimestamp: result.playback.updatedAt
      });
      if (typeof ack === 'function') ack({ ok: true, ...result });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('queue-remove', ({ itemId }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const queue = roomManager.removeQueueItem(roomId, socket.id, itemId);
      io.to(roomId).emit('queue-updated', { queue });
      if (typeof ack === 'function') ack({ ok: true, queue });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('chat-message', ({ text }, ack) => {
    const roomId = socket.data.roomId;
    try {
      const message = roomManager.addMessage(roomId, socket.id, text);
      io.to(roomId).emit('chat-message', message);
      if (typeof ack === 'function') ack({ ok: true, message });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('reaction', ({ emoji }) => {
    const roomId = socket.data.roomId;
    const room = roomManager.getRoom(roomId);
    if (!room || !emoji) return;
    const participant = room.participants.find((p) => p.socketId === socket.id);
    io.to(roomId).emit('reaction-burst', {
      id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      emoji: Array.from(String(emoji).trim()).slice(0, 12).join(''),
      username: participant?.username || 'Viewer',
      xOffset: Math.floor(Math.random() * 72) + 14
    });
  });

  socket.on('screen-share-state', ({ active }) => {
    const roomId = socket.data.roomId;
    const room = roomManager.getRoom(roomId);
    if (!room) return;
    const participant = room.participants.find((p) => p.socketId === socket.id);
    room.screenShare = active
      ? { active: true, sharerSocketId: socket.id, sharerName: participant?.username || 'Host' }
      : { active: false, sharerSocketId: null, sharerName: null };

    io.to(roomId).emit('screen-share-updated', room.screenShare);
  });

  socket.on('webrtc-offer', ({ targetSocketId, offer }) => {
    if (!targetSocketId || !offer) return;
    io.to(targetSocketId).emit('webrtc-offer', { fromSocketId: socket.id, offer });
  });

  socket.on('webrtc-answer', ({ targetSocketId, answer }) => {
    if (!targetSocketId || !answer) return;
    io.to(targetSocketId).emit('webrtc-answer', { fromSocketId: socket.id, answer });
  });

  socket.on('webrtc-ice-candidate', ({ targetSocketId, candidate }) => {
    if (!targetSocketId || !candidate) return;
    io.to(targetSocketId).emit('webrtc-ice-candidate', { fromSocketId: socket.id, candidate });
  });

  socket.on('disconnecting', () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const left = roomManager.leaveRoom(roomId, socket.id);
    if (!left) return;

    io.to(roomId).emit('participants-updated', {
      participants: left.room.participants,
      viewerCount: left.room.participants.length,
      hostSocketId: left.room.hostSocketId,
      newHost: left.newHost
    });

    if (left.screenShareStopped) {
      io.to(roomId).emit('screen-share-updated', left.room.screenShare);
    }
  });
});

if (fs.existsSync(path.join(CLIENT_DIST_DIR, 'index.html'))) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api') ||
      req.path.startsWith('/socket.io') ||
      req.path.startsWith('/uploads')
    ) {
      return next();
    }
    return res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

server.listen(PORT, HOST, () => {
  console.log(`Co-Watch server listening on http://${HOST}:${PORT} (storage: ${storage.mode})`);
});
