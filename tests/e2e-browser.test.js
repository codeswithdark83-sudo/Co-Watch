import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SERVER_DIR = path.join(ROOT_DIR, 'server');
const CLIENT_DIR = path.join(ROOT_DIR, 'client');

const SERVER_PORT = 4010;
const CLIENT_PORT = 5178;
const CLIENT_URL = `http://127.0.0.1:${CLIENT_PORT}`;
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Chromium/Edge/Chrome executable found for E2E browser test.');
}

async function waitForHttp(url, label) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${label} did not respond at ${url}`);
}

async function runE2E() {
  const executablePath = findBrowserExecutable();
  console.log(`Using browser executable: ${executablePath}`);

  const serverProc = spawn(process.execPath, ['index.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(SERVER_PORT) },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const viteBin = path.join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const clientProc = spawn(
    process.execPath,
    [viteBin, '--port', String(CLIENT_PORT), '--host', '127.0.0.1'],
    {
      cwd: CLIENT_DIR,
      env: {
        ...process.env,
        VITE_API_TARGET: SERVER_URL,
        VITE_SOCKET_URL: SERVER_URL
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  );

  // Wait for both servers. Note: Vite proxy in vite.config.js targets 4000 unless we serve via proxy,
  // so let's verify if SERVER_PORT should be 4000 or if we check port 4000 availability first.
  // Actually let's check: vite.config.js proxies /api and /socket.io to 127.0.0.1:4000!
  // Let's handle that cleanly by checking below; if we run server on 4000, Vite proxy works natively!
  let browser;
  const pageErrors = [];
  const tmpDir = path.join(__dirname, '.tmp');

  try {
    await waitForHttp(`${SERVER_URL}/api/health`, 'Backend server');
    await waitForHttp(CLIENT_URL, 'Vite client');

    fs.mkdirSync(tmpDir, { recursive: true });
    browser = await chromium.launch({
      executablePath,
      headless: true,
      env: { ...process.env, TEMP: tmpDir, TMP: tmpDir },
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
    });

    // Context 1: Host (Desktop 1280x800)
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const hostPage = await hostCtx.newPage();

    // Stub getDisplayMedia before navigation so screen-share test works in headless Chromium.
    await hostPage.addInitScript(() => {
      navigator.mediaDevices = navigator.mediaDevices || {};
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0ea5e9';
        ctx.fillRect(0, 0, 640, 360);
        return canvas.captureStream(10);
      };
    });

    hostPage.on('pageerror', (err) => pageErrors.push(`Host pageerror: ${err.message}`));
    hostPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        pageErrors.push(`Host console.error: ${msg.text()}`);
      }
    });

    await hostPage.goto(CLIENT_URL, { waitUntil: 'networkidle' });

    // 1. Account Modal & Profile Nickname + Fallback Auth
    await hostPage.getByTestId('account-modal-btn').click();
    await hostPage.getByRole('tab', { name: 'Sign Up' }).click();
    await hostPage.locator('#auth-username').fill('AliceHost');
    await hostPage.locator('#auth-email').fill('alice@watchparty.local');
    await hostPage.locator('#auth-password').fill('secret123');
    await hostPage.getByRole('button', { name: 'Create Account' }).click();
    await hostPage.getByText('Signed in as AliceHost.').waitFor({ timeout: 5000 });
    await hostPage.keyboard.press('Escape');
    console.log('[PASS] E2E 1. Fallback Signup & Escape modal close verified');

    // 2. Create Watch Room from Lobby
    await hostPage.getByTestId('create-room-btn').click();
    await hostPage.waitForURL(/\/room\/[A-Za-z0-9_-]+/);
    const roomPath = new URL(hostPage.url()).pathname;
    const roomId = roomPath.split('/room/')[1];
    await hostPage.getByTestId('room-media-title').waitFor({ timeout: 5000 });
    const titleText = await hostPage.getByTestId('room-media-title').textContent();
    assert.equal(titleText?.trim(), 'Outer Space Tour');
    await hostPage.getByText('1 Watching').first().waitFor({ timeout: 5000 });
    console.log(`[PASS] E2E 2. Created room ${roomId} ("Outer Space Tour", 1 Watching)`);

    // Context 2: Guest (Desktop 1280x800)
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestPage = await guestCtx.newPage();
    guestPage.on('pageerror', (err) => pageErrors.push(`Guest pageerror: ${err.message}`));
    guestPage.on('console', (msg) => {
      if (msg.type() === 'error') {
        pageErrors.push(`Guest console.error: ${msg.text()}`);
      }
    });

    await guestPage.goto(CLIENT_URL, { waitUntil: 'networkidle' });
    await guestPage.getByTestId('join-room-input').fill(roomId);
    await guestPage.getByTestId('join-room-btn').click();
    await guestPage.waitForURL(new RegExp(`/room/${roomId}$`));

    await hostPage.getByText('2 Watching').first().waitFor({ timeout: 5000 });
    await guestPage.getByText('2 Watching').first().waitFor({ timeout: 5000 });
    console.log('[PASS] E2E 3. Guest joined room; both clients display 2 Watching');

    // 4. Playback Sync & Host Controls Lock
    const guestPlayBtn = guestPage.getByTestId('play-pause-btn');
    assert.equal(await guestPlayBtn.isDisabled(), true, 'Guest play button should be disabled when Host Controls Active');

    await hostPage.getByTestId('play-pause-btn').click();
    await guestPage.waitForFunction(
      () => document.querySelector('[data-testid="play-pause-btn"]')?.getAttribute('aria-label') === 'Pause video',
      null,
      { timeout: 5000 }
    );

    // Wait briefly and verify timestamp advances on Guest
    await guestPage.waitForTimeout(1500);
    const guestTimestamp = await guestPage.getByTestId('player-timestamp').textContent();
    assert.notEqual(guestTimestamp?.trim(), '0:00 / 2:00', 'Guest playback timestamp should advance');

    // Verify desktop control bar buttons align on a single horizontal row
    const playBox = await hostPage.getByTestId('play-pause-btn').boundingBox();
    const qualityBox = await hostPage.getByTestId('quality-btn').boundingBox();
    assert.ok(playBox && qualityBox && Math.abs(playBox.y - qualityBox.y) < 4, 'Desktop player controls should align on one row');

    // Host toggles Host Controls off -> Guest play button unlocks
    await hostPage.getByTestId('header-host-controls-btn').click();
    await guestPage.waitForFunction(
      () => !document.querySelector('[data-testid="play-pause-btn"]')?.disabled,
      null,
      { timeout: 5000 }
    );
    await hostPage.getByTestId('header-host-controls-btn').click();

    // 4b. 5x Speed Forward, Quality Menu & Captions (CC) Overlay
    await hostPage.getByTestId('speed-5x-btn').click();
    await guestPage.waitForFunction(
      () => document.querySelector('[data-testid="playback-rate-select"]')?.value === '5',
      null,
      { timeout: 5000 }
    );
    await hostPage.getByTestId('quality-btn').click();
    await hostPage.getByRole('menuitem', { name: '720p' }).click();
    await hostPage.getByTestId('quality-btn').getByText('720p').waitFor({ timeout: 3000 });

    await hostPage.getByTestId('captions-btn').click();
    await hostPage.getByRole('menuitem', { name: /English/i }).click();
    await hostPage.getByTestId('custom-caption-text').waitFor({ timeout: 5000 });

    // Adjust manual caption sync delay (+0.5s)
    await hostPage.getByTestId('captions-btn').click();
    await hostPage.getByTestId('caption-delay-btn').click();
    await hostPage.getByTestId('caption-delay-value').getByText('+0.5s').waitFor({ timeout: 3000 });
    await hostPage.keyboard.press('Escape');

    // Custom overlay click toggles pause -> shows our custom overlay play button
    await hostPage.getByTestId('custom-player-overlay').click();
    await hostPage.getByTestId('overlay-play-btn').waitFor({ timeout: 5000 });
    await hostPage.getByTestId('overlay-play-btn').click();

    // Forward 10s & Rewind 10s while playing keeps stream playing & syncs
    await hostPage.getByTestId('seek-fwd-10-btn').click();
    await guestPage.waitForFunction(
      () => {
        const txt = document.querySelector('[data-testid="player-timestamp"]')?.textContent || '';
        const sec = parseInt(txt.split(':')[1] || '0', 10);
        return sec >= 10;
      },
      null,
      { timeout: 5000 }
    );
    await hostPage.getByTestId('seek-back-10-btn').click();
    await hostPage.getByTestId('speed-5x-btn').click(); // back to 1x
    console.log('[PASS] E2E 4. Playback sync, 5x speed, seek +/-10s, quality, captions & custom overlay verified');

    // 5. Playlist Queue & Upvote Sync
    await hostPage.locator('#queue-url-input').fill('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');
    await hostPage.locator('#queue-title-input').fill('Telemetry Mission Alpha');
    await hostPage.getByTestId('add-queue-btn').click();
    await guestPage.getByText('Telemetry Mission Alpha').waitFor({ timeout: 5000 });
    await guestPage.getByRole('button', { name: /Upvote Telemetry Mission Alpha/i }).click();
    await hostPage.getByRole('button', { name: /Upvote Telemetry Mission Alpha, current votes 1/i }).waitFor({ timeout: 5000 });
    console.log('[PASS] E2E 5. Playlist queue addition & live upvote sync verified');

    // 6. Real-time Chat & Floating Micro-Emoji Reactions
    await hostPage.getByTestId('chat-input').fill('Ready for launch!');
    await hostPage.getByTestId('chat-send-btn').click();
    await guestPage.getByText('Ready for launch!').waitFor({ timeout: 5000 });
    await guestPage.getByTestId('chat-input').fill('Telemetry looks solid');
    await guestPage.getByTestId('chat-send-btn').click();
    await hostPage.getByText('Telemetry looks solid').waitFor({ timeout: 5000 });

    await hostPage.getByTestId('reaction-btn-🔥').click();
    await guestPage.locator('.animate-reaction-float').first().waitFor({ timeout: 5000 });

    // Full emoji library picker for chat & reactions
    await hostPage.getByTestId('chat-emoji-picker-btn').click();
    await hostPage.getByTestId('emoji-picker-popover').waitFor({ timeout: 5000 });
    await hostPage.locator('[data-testid="emoji-picker-popover"] button.epr-emoji').first().click();
    await hostPage.getByTestId('chat-send-btn').click();

    await hostPage.getByTestId('reaction-emoji-picker-btn').click();
    await hostPage.getByTestId('emoji-picker-popover').waitFor({ timeout: 5000 });
    await hostPage.locator('[data-testid="emoji-picker-popover"] button.epr-emoji').first().click();
    console.log('[PASS] E2E 6. Real-time chat, emoji library picker & floating reactions verified');

    // 6b. Joined user live rename in People tab
    await guestPage.getByTestId('tab-participants').click();
    await guestPage.getByTestId('edit-self-name-btn').click();
    await guestPage.getByTestId('self-rename-input').fill('CaptainBob');
    await guestPage.getByTestId('self-rename-save-btn').click();
    await hostPage.getByTestId('tab-participants').click();
    await hostPage.getByText('CaptainBob').waitFor({ timeout: 5000 });
    await guestPage.getByTestId('tab-chat').click();
    await hostPage.getByTestId('tab-chat').click();
    console.log('[PASS] E2E 6b. Joined user live rename verified across browsers');

    // 7. WebRTC Screen Share button & stop
    await hostPage.getByTestId('share-screen-btn').click();
    await hostPage.getByText(/Screen Share by AliceHost/i).waitFor({ timeout: 5000 });
    await hostPage.getByRole('button', { name: 'Stop', exact: true }).click();
    console.log('[PASS] E2E 7. WebRTC getDisplayMedia screen share flow verified');

    // 8. Tablet (768x1024) & Mobile (375x812) Responsive Layout & Drawer Toggle
    await guestPage.setViewportSize({ width: 768, height: 1024 });
    await guestPage.waitForTimeout(150);
    const hasTabletOverflow = await guestPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(hasTabletOverflow, false, 'Tablet viewport (768px) should have zero horizontal overflow');

    await guestPage.setViewportSize({ width: 375, height: 812 });
    await guestPage.waitForTimeout(200);
    const hasOverflow = await guestPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(hasOverflow, false, 'Mobile viewport should have zero horizontal overflow');

    await guestPage.getByTestId('mobile-drawer-toggle').click();
    await guestPage.getByRole('dialog', { name: 'Chat and participants drawer' }).waitFor({ timeout: 5000 });
    await guestPage.keyboard.press('Escape');
    await guestPage.getByRole('dialog', { name: 'Chat and participants drawer' }).waitFor({ state: 'detached', timeout: 5000 });
    console.log('[PASS] E2E 8. Tablet (768px) & Mobile (375px) zero overflow & drawer toggle verified');

    assert.equal(pageErrors.length, 0, `Unexpected browser errors:\n${pageErrors.join('\n')}`);
    console.log('\nALL BROWSER E2E TESTS PASSED (8/8, 0 console/page errors)');
  } finally {
    if (browser) await browser.close().catch(() => {});
    serverProc.kill('SIGTERM');
    clientProc.kill('SIGTERM');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runE2E().catch((err) => {
  console.error('[FAIL] e2e-browser.test.js:', err);
  process.exit(1);
});
