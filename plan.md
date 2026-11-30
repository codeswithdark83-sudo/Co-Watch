# WatchParty Implementation & Testing Plan

## Design Read (Antislop)
Reading this as: Real-time social watch party workspace for co-viewing audiences, in a dark slate-navy cinema-room style with focused cyan/violet accents and layered glass overlays, dial ENERGY 2 / RHYTHM 2 / MOTION 2.

### Visual & Purpose Decisions (R-31)
- **Color Palette (`#0f172a` ground, `#162033` surface, `#22d3ee` cyan primary accent, `#8b5cf6` violet secondary accent)**: Deep slate-navy minimizes screen glare around video playback; cyan marks active playback and live viewer state; violet marks Host authority and reaction highlights.
- **Glassmorphism Dose Cap (R-10)**: Backdrop blur is applied deliberately to 2 overlay surfaces: the floating Chat/Participants panel and the player overlay control bar, keeping the rest of the workspace crisp and grounded.
- **Typography (R-06)**: Plus Jakarta Sans for clean, readable UI headings/copy and JetBrains Mono exclusively for timestamps, room codes, and sync drift telemetry.
- **Motion (R-19)**: Focused on micro-emoji float animations on reaction clicks, drawer slide transitions, and subtle hover/focus feedback, all honoring `prefers-reduced-motion`.
- **Honest Live Data (R-17, R-23, R-38)**: Live viewer count reflects actual connected Socket.io clients (`roomUsers.length`); no fabricated stats or fake chat histories.

## File Structure
```
watch-party/
├── plan.md
├── AGENTS_TEST_LOG.md
├── package.json
├── server/
│   ├── package.json
│   ├── index.js
│   ├── roomManager.js
│   └── supabaseFallback.js
├── client/
│   ├── package.json
│   ├── index.html
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── vite.config.js
│   └── src/
│       ├── index.css
│       ├── main.jsx
│       ├── App.jsx
│       ├── utils/
│       │   ├── mediaHelpers.js
│       │   └── supabaseClient.js
│       ├── hooks/
│       │   ├── useSocketRoom.js
│       │   └── useScreenShare.js
│       └── components/
│           ├── Navbar.jsx
│           ├── LobbyView.jsx
│           ├── VideoPlayerStage.jsx
│           ├── CustomPlayerControls.jsx
│           ├── PlaylistQueue.jsx
│           ├── SocialSidebar.jsx
│           ├── AuthModal.jsx
│           └── FloatingReactions.jsx
└── tests/
    ├── package.json
    ├── socket-sync.test.js
    └── e2e-browser.test.js
```

## Core Engineering Milestones
1. **Server (`server/`)**:
   - Express REST API (`/api/health`, `/api/rooms`, `/api/auth/*`, `/api/saved-rooms`) + Socket.io server.
   - Room state engine: alphanumeric rooms, auto-host assignment & host failover, `hostControlsOnly` enforcement, playback event broadcasts (`play`, `pause`, `seek`, `media-change`, `rate-change`), 3-second drift heartbeat + >1.5s auto-correction protocol, Join Room Sync host polling, playlist queue with upvotes & auto-next, real-time chat with Host/Mod/Member roles, and floating reaction events.
   - Supabase integration with seamless in-memory fallback when env vars are missing/invalid.
2. **Client (`client/`)**:
   - React + Tailwind CSS + `lucide-react` + `react-player` + `hls.js` + `socket.io-client`.
   - Lobby (`/`) for creating/joining rooms, viewing saved rooms, and managing auth/nickname profile.
   - Watch Room (`/room/:roomId`) with left Video Stage + Custom Controls + Playlist Queue ("Outer Space Tour" playable public-domain sample + custom URL input for YouTube, Twitch, `.m3u8`, `.mp4`), WebRTC `getDisplayMedia` screen sharing, and right floating glass Chat/Participants drawer with live reactive micro-emojis.
   - Full mobile drawer toggle (`< lg`), `44x44px` touch targets, WCAG AA contrast, keyboard navigation (`Tab`, `Enter`, `Space`, `Escape`), and explicit empty/loading/error states.
3. **Verification (`tests/`)**:
   - Automated Node Socket.io multi-client synchronization & API integration test suite.
   - Automated headless browser E2E verification across two concurrent clients in the same room + responsive breakpoint overflow & interactive element click-through audit.
   - Continuous update of `AGENTS_TEST_LOG.md` until all checks pass with zero errors.
