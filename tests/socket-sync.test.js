import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(__dirname, '../server');
const TEST_PORT = 4105;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

function waitForEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for event "${eventName}"`));
    }, timeoutMs);
    const handler = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(eventName, handler);
  });
}

function connectClient(roomId, user) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE_URL, {
      transports: ['websocket'],
      forceNew: true
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Socket connection timeout'));
    }, 5000);

    socket.on('connect', () => {
      socket.emit('join-room', { roomId, user }, (ack) => {
        clearTimeout(timer);
        if (!ack?.ok) return reject(new Error(ack?.error || 'join-room failed'));
        resolve({ socket, initial: ack });
      });
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function waitForServerHealthy() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      // Wait for server startup.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Test server failed to become healthy');
}

async function runTests() {
  const serverProc = spawn(process.execPath, ['index.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let serverLogs = '';
  serverProc.stdout.on('data', (d) => {
    serverLogs += d.toString();
  });
  serverProc.stderr.on('data', (d) => {
    serverLogs += d.toString();
  });

  const clients = [];

  try {
    // 1. Health & Storage Fallback Mode
    const health = await waitForServerHealthy();
    assert.equal(health.ok, true);
    assert.equal(health.storageMode, 'fallback');
    console.log('[PASS] 1. Health check & Supabase fallback mode verified');

    // 2. Fallback Auth (Signup / Login / Me) & Saved Rooms CRUD
    const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host@watch.test', password: 'password123', username: 'HostAlice' })
    });
    assert.equal(signupRes.status, 201);
    const signupData = await signupRes.json();
    assert.equal(signupData.user.username, 'HostAlice');

    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host@watch.test', password: 'password123' })
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.ok(loginData.token);

    const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginData.token}` }
    });
    assert.equal(meRes.status, 200);

    const saveRoomRes = await fetch(`${BASE_URL}/api/saved-rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: loginData.user.id,
        roomId: 'SYNC42',
        title: 'Outer Space Tour',
        mediaUrl: 'local://outer-space-tour'
      })
    });
    assert.equal(saveRoomRes.status, 201);

    const listSavedRes = await fetch(`${BASE_URL}/api/saved-rooms?userId=${encodeURIComponent(loginData.user.id)}`);
    const listSavedData = await listSavedRes.json();
    assert.equal(listSavedData.rooms.length, 1);
    assert.equal(listSavedData.rooms[0].room_id, 'SYNC42');

    // Direct MP4 Upload API check
    const uploadRes = await fetch(`${BASE_URL}/api/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'video/mp4',
        'X-File-Name': 'sample-clip.mp4'
      },
      body: Buffer.from('00000018667479706d703432', 'hex')
    });
    assert.equal(uploadRes.status, 201);
    const uploaded = await uploadRes.json();
    assert.ok(uploaded.url.startsWith('/uploads/'));

    // Stream Proxy SSRF guard & status check
    const proxyPrivateRes = await fetch(
      `${BASE_URL}/api/stream-proxy?url=${encodeURIComponent('http://127.0.0.1:4105/api/health')}`
    );
    assert.equal(proxyPrivateRes.status, 400);
    const proxyStatusRes = await fetch(
      `${BASE_URL}/api/stream-proxy/status?url=${encodeURIComponent('https://example.com/demo-stream')}`
    );
    assert.equal(proxyStatusRes.status, 200);
    const proxyStatusData = await proxyStatusRes.json();
    assert.equal(proxyStatusData.status, 'idle');
    console.log('[PASS] 2. Fallback Auth, Saved Rooms CRUD, MP4 Upload & Stream Proxy API verified');

    // 3. Create Room & Connect Host + Guest
    const createRoomRes = await fetch(`${BASE_URL}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'SYNC42',
        mediaTitle: 'Outer Space Tour',
        mediaUrl: 'local://outer-space-tour',
        hostControlsOnly: true
      })
    });
    assert.equal(createRoomRes.status, 201);

    const hostConn = await connectClient('SYNC42', { userId: 'u_host', username: 'HostAlice' });
    clients.push(hostConn.socket);
    assert.equal(hostConn.initial.self.role, 'Host');
    assert.equal(hostConn.initial.room.viewerCount, 1);

    const guestParticipantsPromise = waitForEvent(hostConn.socket, 'participants-updated');
    const hostSyncReqPromise = waitForEvent(hostConn.socket, 'request-host-sync');

    const guestConn = await connectClient('SYNC42', { userId: 'u_guest', username: 'GuestBob' });
    clients.push(guestConn.socket);
    assert.equal(guestConn.initial.self.role, 'Member');

    const pUpdate = await guestParticipantsPromise;
    assert.equal(pUpdate.viewerCount, 2);

    // 4. Join Room Sync (Host polling -> Guest initial-sync)
    const syncReq = await hostSyncReqPromise;
    assert.equal(syncReq.targetSocketId, guestConn.socket.id);
    const guestInitialSyncPromise = waitForEvent(guestConn.socket, 'initial-sync');
    hostConn.socket.emit('host-sync-response', {
      targetSocketId: syncReq.targetSocketId,
      currentTime: 42.5,
      isPlaying: true,
      playbackRate: 1.25
    });
    const initialSync = await guestInitialSyncPromise;
    assert.equal(initialSync.currentTime, 42.5);
    assert.equal(initialSync.isPlaying, true);
    assert.equal(initialSync.playbackRate, 1.25);
    console.log('[PASS] 3-4. Live viewer counts & Join Room Host Sync verified');

    // 5. Playback Sync (play / seek / pause) + Host Controls Lock
    const guestPlayPromise = waitForEvent(guestConn.socket, 'playback-synced');
    const playAck = await new Promise((r) =>
      hostConn.socket.emit('playback-event', { type: 'play', currentTime: 10 }, r)
    );
    assert.equal(playAck.ok, true);
    const syncedPlay = await guestPlayPromise;
    assert.equal(syncedPlay.isPlaying, true);
    assert.equal(syncedPlay.currentTime, 10);

    // Guest blocked while hostControlsOnly = true
    const blockedAck = await new Promise((r) =>
      guestConn.socket.emit('playback-event', { type: 'pause', currentTime: 12 }, r)
    );
    assert.equal(blockedAck.ok, false);
    assert.match(blockedAck.error, /Host Controls Active/i);

    // Host unlocks controls -> Guest can pause
    const lockUpdatePromise = waitForEvent(guestConn.socket, 'host-controls-updated');
    hostConn.socket.emit('toggle-host-controls', { enabled: false });
    const lockUpdate = await lockUpdatePromise;
    assert.equal(lockUpdate.hostControlsOnly, false);

    const hostPausePromise = waitForEvent(hostConn.socket, 'playback-synced');
    const guestPauseAck = await new Promise((r) =>
      guestConn.socket.emit('playback-event', { type: 'pause', currentTime: 25 }, r)
    );
    assert.equal(guestPauseAck.ok, true);
    const syncedPause = await hostPausePromise;
    assert.equal(syncedPause.isPlaying, false);
    assert.equal(syncedPause.currentTime, 25);

    // 5b. 5x Playback Rate Sync
    const guestRatePromise = waitForEvent(guestConn.socket, 'playback-synced');
    const rateAck = await new Promise((r) =>
      hostConn.socket.emit('playback-event', { type: 'rate-change', playbackRate: 5 }, r)
    );
    assert.equal(rateAck.ok, true);
    const syncedRate = await guestRatePromise;
    assert.equal(syncedRate.playbackRate, 5);
    console.log('[PASS] 5. Playback sync, 5x speed sync & Host Controls lock/unlock verified');

    // 6. Periodic Drift Heartbeat propagation
    const driftSyncPromise = waitForEvent(guestConn.socket, 'sync-state');
    hostConn.socket.emit('sync-heartbeat', { currentTime: 63.4, isPlaying: true, playbackRate: 1, duration: 120 });
    const driftState = await driftSyncPromise;
    assert.equal(driftState.currentTime, 63.4);
    assert.ok(driftState.serverTimestamp > 0);
    console.log('[PASS] 6. Periodic drift heartbeat sync-state verified');

    // 7. Playlist Queue, Upvotes & Auto-Next
    const qAddedPromise = waitForEvent(guestConn.socket, 'queue-updated');
    await new Promise((r) =>
      hostConn.socket.emit(
        'queue-add',
        { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'High Priority Stream' },
        r
      )
    );
    const qAfterAdd = await qAddedPromise;
    const addedItem = qAfterAdd.queue.find((q) => q.title === 'High Priority Stream');
    assert.ok(addedItem);

    // Upvote twice (Host + Guest) so it bubbles to #1
    const qUp1 = waitForEvent(hostConn.socket, 'queue-updated');
    hostConn.socket.emit('queue-upvote', { itemId: addedItem.id });
    await qUp1;
    const qUp2 = waitForEvent(hostConn.socket, 'queue-updated');
    guestConn.socket.emit('queue-upvote', { itemId: addedItem.id });
    const qSorted = await qUp2;
    assert.equal(qSorted.queue[0].id, addedItem.id);
    assert.equal(qSorted.queue[0].upvotes, 2);

    const nextPlaybackPromise = waitForEvent(guestConn.socket, 'playback-synced');
    hostConn.socket.emit('queue-next');
    const nextPlayback = await nextPlaybackPromise;
    assert.equal(nextPlayback.mediaTitle, 'High Priority Stream');
    console.log('[PASS] 7. Playlist queue add, upvote ranking, and auto-next verified');

    // 8. Chat Messages & Reactions
    const chatPromise = waitForEvent(guestConn.socket, 'chat-message');
    hostConn.socket.emit('chat-message', { text: 'Welcome to the watch party!' });
    const chatMsg = await chatPromise;
    assert.equal(chatMsg.text, 'Welcome to the watch party!');
    assert.equal(chatMsg.role, 'Host');

    const rxPromise = waitForEvent(guestConn.socket, 'reaction-burst');
    hostConn.socket.emit('reaction', { emoji: '🔥' });
    const rxBurst = await rxPromise;
    assert.equal(rxBurst.emoji, '🔥');
    console.log('[PASS] 8. Real-time chat roles & micro-emoji reaction bursts verified');

    // 8b. Live In-Room Rename without Disconnect
    const renameBroadcastPromise = waitForEvent(hostConn.socket, 'participants-updated');
    const renameAck = await new Promise((r) =>
      guestConn.socket.emit('rename-user', { username: 'CaptainBob' }, r)
    );
    assert.equal(renameAck.ok, true);
    assert.equal(renameAck.participant.username, 'CaptainBob');
    const renameBroadcast = await renameBroadcastPromise;
    assert.ok(renameBroadcast.participants.some((p) => p.username === 'CaptainBob'));
    console.log('[PASS] 8b. Live in-room rename broadcast verified');

    // 9. Host Failover on Disconnect
    const failoverPromise = waitForEvent(guestConn.socket, 'participants-updated');
    hostConn.socket.disconnect();
    const failover = await failoverPromise;
    assert.equal(failover.viewerCount, 1);
    assert.equal(failover.hostSocketId, guestConn.socket.id);
    assert.equal(failover.newHost.role, 'Host');
    console.log('[PASS] 9. Host failover & viewer count decrement verified');

    console.log('\nALL SOCKET & API INTEGRATION TESTS PASSED (9/9)');
  } finally {
    for (const s of clients) {
      try {
        s.disconnect();
      } catch {
        // Ignore cleanup errors.
      }
    }
    serverProc.kill('SIGTERM');
    if (serverLogs && process.env.DEBUG_TESTS) {
      console.log(serverLogs);
    }
  }
}

runTests().catch((err) => {
  console.error('[FAIL] socket-sync.test.js:', err);
  process.exit(1);
});
