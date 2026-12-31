# Voice Channel Implementation Plan (LiveKit Cloud)

A self-sufficient, phased, security-first implementation plan for adding an optional built-in voice channel to **cardCasino** tables (Texas Hold'em, Bluff, Joker, and the waiting room) without routing audio through the Render server.

> **For a new session / implementer:** This document contains the full repo context, exact file paths, contracts, security invariants, edge cases, and phased checklist needed to implement the feature end-to-end without prior conversation history. Read `AGENTS.md` first for repo git/code rules.

---

## Current Repo Context

- **Stack:** Monorepo (`shared/`, `server/`, `client/`), Node 22, Express 4 + Socket.IO 4, React 18 + Vite 6, TypeScript, Vitest.
- **Deploy:** Single Node web service on Render (`render.yaml`, region `singapore`, free plan). Build runs `vite build && esbuild server/index.ts --bundle --platform=node --format=esm --target=node20 --packages=external --outfile=dist/server/index.js`.
- **Rooms:** Live strictly in memory (`server/rooms.ts`). Keep Render at **one instance**.
- **State pattern:** Client uses `useSyncExternalStore` in `client/src/lib/store.ts` (one shared Socket.IO connection).
- **UI design system:** `client/src/styles/app.css` and `client/src/styles/shell.css` — dark ink surfaces, gold `#e0b062`, Fraunces + Manrope fonts. Check desktop (`1440px`), `375px` portrait mobile, and short landscape phones.
- **Key existing files:**
  - `shared/protocol.ts` — Socket.IO contracts (`RoomView`, `ClientToServer`, `ServerToClient`, `Ack`).
  - `server/app.ts` — HTTP + Socket.IO server factory (`createServer(opts)`). Currently has synchronous `respond()` only; needs `respondAsync()`.
  - `server/index.ts` — Entry point (does **not** auto-load `.env`; use `node --env-file=.env` or shell env vars locally).
  - `server/rooms.ts` — `Room`, `RoomManager`, `seatOf(socketId)`, `removeMember()`, `dispose()`, `Room.view()`.
  - `client/src/lib/store.ts` — `leaveLocal()` and `socket.on("room:state")` (`changedRoom`), `actions`.
  - `client/src/components/TableShell.tsx` — Shared top bar, table menu, feed rail/drawer, `PlayersPanel` for Hold'em, Bluff, and Joker.
  - `client/src/components/SeatPod.tsx` — Seat pod used by all 3 games (`.ring` SVG is the existing gold turn countdown ring at `inset: -4px`).
  - `client/src/screens/Lobby.tsx` — Waiting room. **Note:** `Lobby.tsx` renders its own `<div className="seat">` with `<Avatar />` instead of `SeatPod`, so wire voice indicators there too.
  - `client/src/components/PlayersPanel.tsx` — Player rows used in both `Lobby` and `TableShell`.
  - `client/src/components/Icons.tsx` — Inline SVG `<Sprite />` (`#i-<name>`) + `IconName` union type.
- **Verification commands:** `npm run typecheck`, `npm test`, `npm run build`.
- **Git rules (`AGENTS.md`):** No `Co-Authored-By:` or AI attribution anywhere; never commit `node_modules`, `dist`, or `.env*`.

---

## Goals & Invariants

- **Zero audio on Render:** Clients exchange audio directly with **LiveKit Cloud** (managed WebRTC SFU). Render only mints short-lived JWTs and sends occasional revocation calls.
- **No sign-up required:** Reuse cardCasino's existing room + seat ownership model.
- **Graceful degradation:** If voice env vars are missing/invalid, voice controls stay cleanly hidden and the rest of the app works identically.
- **Audio-only & least-privilege:** No video, screen sharing, data channels, or recording.
- **Private by default:** Explicit click to join voice; never auto-capture a microphone on page load.
- **Supports all tables & sizes:** Works in Lobby, Hold'em, Bluff, and Joker up to 15 seated players; bots never join voice.
- **Seamless game switching:** Switching games inside the same room (`room:switchGame`) keeps voice connected.
- **Single-instance compatible:** Matches the existing in-memory room architecture on Render.

---

## Architecture Overview

```text
Browser ──(1) socket "voice:token" { listenOnly? } ──► cardCasino server (Render)
                                                        ├─ verifies socket owns an active seat
                                                        ├─ rejects bots & checks rate limit
                                                        └─ signs short-lived audio-only JWT
Browser ◄─(2) { ok: true, url, token, expiresIn } ──── cardCasino server (Render)
Browser ◄─(3) WebRTC audio (DTLS-SRTP) ──────────────► LiveKit Cloud (SFU)

On kick / ban / leave / room delete:
cardCasino server ──(4) RoomServiceClient.removeParticipant / deleteRoom ──► LiveKit Cloud
```

### Dependencies to install

```bash
npm install livekit-server-sdk livekit-client
```

*(Note: `esbuild` bundles `server/index.ts` with `--packages=external`, so adding `livekit-server-sdk` to `dependencies` works with zero build-config changes.)*

### Environment variables

Add to local `.env` (gitignored) and Render dashboard (`sync: false` in `render.yaml`):

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `LIVEKIT_URL` | Yes | Public WebSocket endpoint (`wss://<project>.livekit.cloud`) |
| `LIVEKIT_API_KEY` | Yes | Server API key for signing JWTs and calling RoomService |
| `LIVEKIT_API_SECRET` | Yes | Server API secret (**server-only**, never prefixed with `VITE_`) |
| `VOICE_TOKEN_TTL_SECONDS` | No | Token lifetime in seconds (default `300`; clamp `60..900`) |

> **Important SDK gotcha:** `RoomServiceClient` expects an **HTTP(S)** host URL, not `wss://`. Convert with:
> `const hostUrl = livekitUrl.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");`

---

## Defaults & Resolved Product Decisions

To keep implementation unblocked out of the box (change only if requested):

| Decision | Default |
| :--- | :--- |
| **Listen-only fallback** | Enabled — players who deny mic permission or have no mic stay connected listen-only with a friendly toast. |
| **Default mic state on join** | **Muted** (private by default — players explicitly unmute when ready to speak). |
| **Deafen behavior** | Mutes all incoming remote audio **and** mutes your own mic. Un-deafening restores remote audio and leaves your mic **muted** until you explicitly unmute. |
| **Push-to-talk** | Phase 5 (opt-in toggle, hold `Space` outside inputs/dialogs). |
| **Host mute moderation** | Phase 5 (optional server command `voice:mute` using `mutePublishedTrack`). |
| **Device selector** | Phase 5 (desktop mic picker via `enumerateDevices`). |

---

## Security Design & Threat Model

| Threat | Mitigation |
| :--- | :--- |
| **Outsider guessing a 6-letter room code to eavesdrop** | Each `Room` generates a random `readonly voiceRoomId = randomBytes(16).toString("base64url")` at creation — **never** use the 6-letter `room.code` as the LiveKit room name. |
| **Token minting without a seat / spoofing room or user** | Server calls `this.seatOf(socketId)` in `RoomManager`. Never accept `roomCode`, `playerId`, or `name` from the client payload. |
| **Collision across server restarts or reused 6-letter codes** | Random 128-bit `voiceRoomId` per `Room` instance prevents collisions across restarts and code reuse. |
| **Privilege escalation via JWT** | Minimal `VideoGrant`: `roomJoin: true`, `room: room.voiceRoomId`, `canPublish: !listenOnly`, `canSubscribe: true`, `canPublishData: false`, `canPublishSources: listenOnly ? [] : [TrackSource.MICROPHONE]`, `hidden: false`, `recorder: false`. No `roomCreate`, `roomAdmin`, `roomList`, or `ingressAdmin`. |
| **Stolen/leaked token reuse** | Short TTL (default 5 min, max 15 min) + LiveKit `identity` strictly bound to `player.id`. Tokens stay in memory only — never stored in `localStorage`, `sessionStorage`, URLs, logs, or analytics. |
| **Kicked / banned / departed player staying on voice** | Call `voice.kickParticipant(room.voiceRoomId, playerId)` inside `Room.removeMember()` for `"left"`, `"kicked"`, `"banned"`, and `"timeout"`. Banned users are already blocked from reclaiming seats or minting new tokens. |
| **Lingering voice rooms after deletion** | Call `voice.closeRoom(room.voiceRoomId)` inside `Room.dispose()` (best-effort, timed out). |
| **Token endpoint abuse / DoS** | Per-member rate limit in `RoomManager`: max **1 token per 5s**, max **10 per 60s**. Reject bots automatically. |
| **Transport eavesdropping** | Require `wss://` for `LIVEKIT_URL` in production (`NODE_ENV === "production"` or non-local host); allow `ws://localhost` / `ws://127.0.0.1` only in dev. `getUserMedia` requires HTTPS (Render provides it) or `localhost`. All WebRTC media uses DTLS-SRTP. |
| **Secret leakage** | Keep `LIVEKIT_API_SECRET` strictly in `server/`. Never log JWTs or secrets. Never commit `.env*`. Verify `dist/client/` contains no secret strings after build. |
| **Identity spoofing in voice UI** | Client maps LiveKit participant `identity` back to `room.players` by `id`, renders sanitized names from `room.players`, and ignores any participant not in `room.players`. |
| **Unintended mic capture** | Mic is requested only after clicking **Join voice**. Joining calls `room.startAudio()` inside the user gesture (iOS Safari requirement). Display clear live muted/speaking state at all times. |

---

## Phased Implementation Plan

### Phase 0 — Provider Setup & Config Plumbing
**Goal:** Safe env-var configuration and feature flag before writing game/UI code.

1. Create a **LiveKit Cloud** project (for **Data region**, choose **Frankfurt** if your players are in India/Europe — LiveKit routes actual voice audio via its nearest global edge automatically; set **Agent observability** to **Disabled** since you aren't running AI agents).
2. Install `livekit-server-sdk` and `livekit-client`.
3. Add env vars to `render.yaml` (`sync: false`):
   ```yaml
   - key: LIVEKIT_URL
     sync: false
   - key: LIVEKIT_API_KEY
     sync: false
   - key: LIVEKIT_API_SECRET
     sync: false
   ```
4. Create `server/voice.ts` with config loader:
   - Reads `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `VOICE_TOKEN_TTL_SECONDS`.
   - Validates `LIVEKIT_URL` starts with `wss://` (or `ws://localhost` / `ws://127.0.0.1` outside production).
   - Clamps `VOICE_TOKEN_TTL_SECONDS` to `60..900` (default `300`).
   - If missing or invalid, exports a disabled no-op `VoiceService` (`enabled: false`) and logs one startup warning instead of crashing.
   - Derives `hostUrl` for `RoomServiceClient` by converting `wss://` → `https://` (`ws://` → `http://`).
5. Document local testing command in `README.md` (`node --env-file=.env dist/server/index.js` or setting env vars in shell).

**Exit check:** Server starts cleanly both with and without LiveKit env vars set.

---

### Phase 1 — Shared Contract & Server Token Issuing
**Goal:** Authoritative, rate-limited, least-privilege token issuance over Socket.IO.

1. **`shared/protocol.ts`:**
   - Add `voiceEnabled: boolean` to `RoomView`.
   - Export:
     ```ts
     export interface VoiceTokenResult {
       url: string;
       token: string;
       expiresIn: number;
     }
     ```
   - Add to `ClientToServer`:
     ```ts
     "voice:token": (p: { listenOnly?: boolean } | undefined, ack: Ack<VoiceTokenResult>) => void;
     ```
2. **`server/voice.ts`:**
   - Export interface:
     ```ts
     export interface VoiceService {
       readonly enabled: boolean;
       issueToken(opts: {
         voiceRoomId: string;
         playerId: string;
         name: string;
         listenOnly?: boolean;
       }): Promise<VoiceTokenResult>;
       kickParticipant(voiceRoomId: string, playerId: string): Promise<void>;
       closeRoom(voiceRoomId: string): Promise<void>;
     }
     ```
   - Sign JWT via `new AccessToken(apiKey, apiSecret, { identity: playerId, name, ttl })` and `await at.toJwt()` (async in `livekit-server-sdk` v2).
   - Grant:
     ```ts
     at.addGrant({
       roomJoin: true,
       room: voiceRoomId,
       canPublish: !listenOnly,
       canSubscribe: true,
       canPublishData: false,
       canPublishSources: listenOnly ? [] : [TrackSource.MICROPHONE],
       hidden: false,
       recorder: false,
     });
     ```
   - Wrap `RoomServiceClient.removeParticipant` and `deleteRoom` in a 3s timeout (`AbortController` / `Promise.race`) and catch/log errors without throwing into room lifecycle paths.
3. **`server/rooms.ts`:**
   - Accept optional `voice: VoiceService = DISABLED_VOICE` in `RoomManager` constructor.
   - Add `readonly voiceRoomId = randomBytes(16).toString("base64url")` on `Room`.
   - Add `voiceTokenTimes: number[]` on `Member` (initialized to `[]`).
   - Add `voiceEnabled: this.mgr.voice.enabled` in `Room.view()`.
   - Add `async voiceToken(socketId: string, payload?: unknown): Promise<VoiceTokenResult>`:
     - If `!this.voice.enabled`, throw `new RoomError("Voice chat isn't enabled on this server.")`.
     - Call `const { room, playerId } = this.seatOf(socketId)`.
     - Validate member exists and `!m.bot`.
     - Strictly parse `listenOnly = Boolean(payload && typeof payload === "object" && (payload as Record<string, unknown>).listenOnly === true)`.
     - Rate-limit `m.voiceTokenTimes`: prune older than 60s; reject if last token was `< 5_000ms` ago or count `>= 10` in the past 60s (`new RoomError("Please wait a moment before rejoining voice.")`).
     - Record timestamp and return `await this.voice.issueToken({ voiceRoomId: room.voiceRoomId, playerId, name: m.name, listenOnly })`.
4. **`server/app.ts`:**
   - Add optional `voice?: VoiceService` to `ServerOptions` (defaults to `createVoiceServiceFromEnv()`).
   - Add `respondAsync<T extends object>(ack: unknown, fn: () => Promise<T | void>): void` mirroring `respond()` (catches rejected promises, maps `userMessage(err)`, logs unexpected errors).
   - Register:
     ```ts
     socket.on("voice:token", (p, ack) => {
       // Handle clients that omit the optional payload and pass ack as first arg.
       if (typeof p === "function") return respondAsync(p, () => rooms.voiceToken(socket.id));
       return respondAsync(ack, () => rooms.voiceToken(socket.id, p));
     });
     ```
5. **Tests (`server/voice.test.ts` + `server/rooms.test.ts`):**
   - Config rejects non-`wss://` in production; allows `ws://localhost` in dev; disables cleanly when missing.
   - Real JWT decode check: verifies `sub === playerId`, `video.room === voiceRoomId` (never `room.code`), `canPublish`, `canSubscribe: true`, `canPublishData: false`, `canPublishSources`, `recorder: false`, no admin grants, and TTL bounds.
   - Listen-only JWT has `canPublish: false` and `canPublishSources: []`.
   - Unseated socket rejected; omitted payload accepted; rate limit enforced (`1/5s` and `10/60s`).

**Exit check:** `npm run typecheck`, `npm test`, and `npm run build` pass.

---

### Phase 2 — Server-Side Revocation & Lifecycle Cleanup
**Goal:** Prevent removed, banned, or departing users from staying connected to voice.

1. **`Room.removeMember(id, reason)`** in `server/rooms.ts`:
   - If `!m.bot`, fire-and-forget `void this.mgr.voice.kickParticipant(this.voiceRoomId, id)`.
   - Covers `"left"`, `"kicked"`, `"banned"`, and `"timeout"`.
2. **`Room.dispose()`** in `server/rooms.ts`:
   - Fire-and-forget `void this.mgr.voice.closeRoom(this.voiceRoomId)`.
3. **Host kick/ban guarantee:**
   - Already cannot reclaim seat or mint a new `voice:token` because `this.banned` rejects rejoin and `seatOf` requires an active seat.
4. **Tests (`server/rooms.test.ts`):**
   - Assert mock `kickParticipant` called on `room:leave`, `room:kick`, and `room:kick` with `ban: true`.
   - Assert mock `closeRoom` called when last player leaves / room is deleted.
   - Assert rejected promises from mock `kickParticipant`/`closeRoom` do not break room actions.

**Exit check:** Revocation fires on every exit path and never blocks room state updates.

---

### Phase 3 — Client Voice State & LiveKit Engine
**Goal:** Reliable, leak-free audio connection management isolated from React components.

1. **Create `client/src/lib/voice.ts`** using `useSyncExternalStore` (matching `client/src/lib/store.ts`):
   ```ts
   export interface VoiceParticipantState {
     speaking: boolean;
     muted: boolean;
     listenOnly: boolean;
     connected: boolean;
     localVolume: number; // 0..1 (client-only)
     localMuted: boolean; // client-only
   }

   export interface VoiceState {
     status: "idle" | "connecting" | "connected" | "reconnecting" | "error";
     listenOnly: boolean;
     micMuted: boolean;
     deafened: boolean;
     needsAudioUnlock: boolean; // true when browser blocks autoplay
     error: string | null;
     participants: Record<string, VoiceParticipantState>; // keyed by playerId
   }
   ```
   Actions:
   - `joinVoice({ listenOnly = false } = {})`:
     1. Guard against duplicate joins; request `{ url, token }` via `socket.emit("voice:token", { listenOnly }, ack)` (wrapped with `request()` helper from `store.ts`).
     2. Validate `url` starts with `wss://` (or `ws://localhost` / `ws://127.0.0.1` in dev).
     3. Create `new Room({ adaptiveStream: false, dynacast: false, audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`.
     4. Call `await room.connect(url, token)` and `await room.startAudio()` (inside the click gesture for iOS Safari).
     5. If `!listenOnly`, try `await room.localParticipant.setMicrophoneEnabled(true)`. On `NotAllowedError` / `NotFoundError` / `NotReadableError`, stay connected in **listen-only** mode with a toast (e.g., `"Microphone unavailable — joined listen-only"`).
     6. Wire LiveKit events: `ActiveSpeakersChanged`, `ParticipantConnected`, `ParticipantDisconnected`, `TrackMuted`, `TrackUnmuted`, `TrackSubscribed`, `TrackUnsubscribed`, `Reconnecting`, `Reconnected`, `Disconnected`, `AudioPlaybackStatusChanged`.
     7. Filter participants against current `getState().room?.players` IDs; ignore unknown identities.
   - `leaveVoice()`: Stop local mic tracks, remove all attached `<audio>` elements, call `room.disconnect()`, reset state to `idle`.
   - `toggleMic()`:
     - If `listenOnly`: request a **fresh** `voice:token` with `{ listenOnly: false }` and reconnect (a `canPublish: false` JWT cannot be upgraded client-side).
     - Otherwise toggle `room.localParticipant.setMicrophoneEnabled(micMuted)`.
     - If currently `deafened` and user unmutes mic, also clear `deafened` so they can hear replies.
   - `toggleDeafen()`:
     - Turning on: mute all attached remote `<audio>` elements **and** mute local mic.
     - Turning off: restore remote `<audio>` elements according to each participant's `localMuted`/`localVolume`; keep local mic **muted** until explicitly unmuted.
   - `unlockAudio()`: Calls `room.startAudio()` (wired to a `"Tap to enable audio"` button/toast if `needsAudioUnlock` is true).
   - `setLocalParticipantVolume(playerId, volume)` / `toggleLocalParticipantMute(playerId)`: Purely client-side control applied to the participant's `<audio>` element.
   - Clean up remote `<audio>` elements inside a dedicated container attached to `document.body` (removed on `TrackUnsubscribed` and `leaveVoice()`).
2. **Lifecycle hooks in `client/src/lib/store.ts`:**
   - Call `leaveVoice()` inside `leaveLocal()` (leaving table, kicked, room unavailable).
   - Call `leaveVoice()` inside `socket.on("room:state")` when `changedRoom` is `true` (do **not** disconnect on `switched` game changes!).
   - Attach `pagehide` listener to call `leaveVoice()`.
   - Prune `voice.participants` when players leave `room.players`.
3. **Reconnect / expired token handling:**
   - On unexpected disconnect (non-user-initiated), fetch a fresh `voice:token` before attempting reconnect rather than reusing an expired JWT.
   - Never persist JWTs to `localStorage` or `sessionStorage`.

**Exit check:** Join, mute, deafen, listen-only fallback + upgrade, game switching, leaving, and getting kicked all work cleanly with no leaked OS mic dot or orphaned `<audio>` elements.

---

### Phase 4 — Table & Lobby UI Integration
**Goal:** Native-feeling controls following `client/src/styles/app.css` (dark ink surfaces, gold `#e0b062`, Fraunces + Manrope).

1. **`client/src/components/Icons.tsx`:**
   - Add `<symbol>` entries in `SPRITE` and extend `IconName` union: `mic`, `micOff`, `headphones`, `phoneOff`.
2. **Create `client/src/components/VoiceControls.tsx`:**
   - Rendered only when `room.voiceEnabled` is `true`.
   - Idle: compact **Voice** button (`Join voice`, icon + label on desktop, icon-only on narrow phones via `.hide-sm`).
   - Connecting / reconnecting: subtle disabled state.
   - Connected:
     - **Mic toggle** (`aria-pressed={micMuted}`, red-tinted border/icon when muted, subtle emerald pulse when speaking).
     - **Deafen toggle** (or inside menu on very narrow screens; compact icon button on desktop).
     - **Leave voice** (`phoneOff` icon).
   - If `needsAudioUnlock` is true: show a compact `"Enable audio"` prompt button.
   - Mount in the top bar of both **`TableShell.tsx`** and **`Lobby.tsx`**.
3. **Seat indicators:**
   - **`SeatPod.tsx`** (covers Hold'em, Bluff, Joker):
     - Add `.is-speaking` class when `voice.participants[p.id]?.speaking`. Style with a soft emerald/gold `box-shadow` glow on `.avatar` so it layers cleanly with the existing SVG turn countdown `.ring` (`inset: -4px`).
     - Render a compact mic-off or headphones icon dot on the avatar corner when connected to voice and `muted` / `listenOnly` (skip bots).
   - **`Lobby.tsx`**:
     - Wire the same speaking glow and muted/listen-only badge directly onto Lobby's `<div className="seat">` avatar (Lobby does not use `SeatPod`).
   - Verify clearance with Bluff's card fan, Joker's card backs, Hold'em's shown hole cards, `.bot-tag`, and table chat bubbles.
4. **`PlayersPanel.tsx`:**
   - Show a small voice status icon (speaking / muted / listen-only) next to players currently in voice.
   - Clicking/toggling a remote player in voice expands a compact **local mute** button and **volume slider** (`0%–100%`, client-side only).
5. **Accessibility & responsive checks:**
   - `aria-label` and `aria-pressed` on every voice toggle.
   - Test desktop (`1440×900`), `375px` portrait mobile, and short landscape phones (`max-height: 560px`).

**Exit check:** Controls feel native to cardCasino and cause zero overlap or layout shift across all screens.

---

### Phase 5 — Optional Polish (Post-MVP)
Add after validating the MVP in real game nights:

- **Push-to-talk (PTT):** Opt-in toggle in table menu (`Open mic` vs `Push to talk`). Hold `Space` to unmute (ignored when focused inside `input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], .menu` — safe alongside Hold'em `F/C/K/R/B`/arrows, Bluff `2–A/P/B/Enter`, and chat `Enter/Escape`).
- **Audio input device selector:** Headset/USB mic picker via `navigator.mediaDevices.enumerateDevices()` on desktop.
- **Host voice moderation:** Optional `"voice:mute"` socket event calling `RoomServiceClient.mutePublishedTrack(room.voiceRoomId, targetId, trackSid, true)` (host-only, announced in chat with `showInChat: true`).
- **Connection quality dot:** Subtle weak-signal indicator from LiveKit's `ConnectionQualityChanged` event.

---

### Phase 6 — Verification, Security Audit & Rollout

#### Automated checks
- `npm run typecheck`
- `npm test` (including `server/voice.test.ts` and `server/rooms.test.ts` revocation tests)
- `npm run build`
- Secret scan on client bundle (e.g., confirm `LIVEKIT_API_SECRET` and no `ws://` non-local URLs appear in `dist/client/`).

#### Manual test matrix
- [ ] **No env vars:** voice buttons stay hidden; Hold'em, Bluff, Joker, and Lobby work unchanged.
- [ ] **2–4 real devices (desktop + phone):** join voice in lobby, talk, switch games (`Hold'em ↔ Bluff ↔ Joker`) — audio stays connected.
- [ ] **iOS Safari & Android Chrome:** audio plays immediately on tap; lock/unlock phone recovers cleanly.
- [ ] **Mic permission denied / no mic:** joins listen-only cleanly, hears others, sees toast, can upgrade after granting permission.
- [ ] **Deafen:** silences incoming audio and mutes mic; un-deafening restores incoming audio while leaving mic muted.
- [ ] **Local volume & local mute:** adjusting another player in Players tab affects only your own audio.
- [ ] **Kick & ban:** target is disconnected from LiveKit immediately and cannot rejoin with old token or new request.
- [ ] **Leave table & room delete:** OS mic indicator turns off immediately; LiveKit room is deleted.
- [ ] **Bots:** never show voice badges or appear in voice participant state.
- [ ] **Rate limit:** spamming `voice:token` returns a friendly error without hitting LiveKit repeatedly.
- [ ] **Responsive UI:** verified on `1440px` desktop, `375px` portrait mobile, and short landscape phones.

#### Rollout & Rollback
1. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in Render dashboard.
2. Deploy; verify `/healthz` and test one private table across desktop + mobile.
3. Monitor LiveKit Cloud usage/quotas during initial game nights.
4. **Instant kill switch:** Blank or remove `LIVEKIT_URL` in Render env vars and restart — voice disables cleanly with no code rollback needed.
