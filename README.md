# cardCasino

Private online card tables for friends. Pick a game, share a 6-letter code or link, and play
with up to 10 people:

- **Texas Hold'em** (no-limit), with hand names and a hand-rankings sheet for beginners.
- **Bluff**: play cards face down and claim a rank; anyone can call a lie.
- **Joker** (Old Maid): pair off your cards; whoever is left holding the joker loses.

The host can fill empty seats with bots. Bots only see their own cards and play like casual
humans (they misread, bluff, tank and sometimes call badly). After each hand or round the host
deals the next one, so nobody gets rushed. Between hands or rounds the host can switch the
table to another game from the gear menu; everyone stays seated.

Play-money only.

## Run locally

```bash
npm install
npm run dev          # Vite client on :5173 + API/Socket.IO server on :3011
```

Open http://localhost:5173, create a table and use **Add a bot** in the waiting room to play
alone. There is also an external test script that joins as separate socket clients (Hold'em only):

```bash
npx tsx scripts/bots.ts <CODE> 4
```

The full deck is on show at http://localhost:5173/dev/cards (all faces, sizes and states).

To test with real players on your own machine, open a second browser profile or a private window
(tabs in one profile share the same saved seat).

```bash
npm test             # engines, evaluator, bots and room tests (vitest)
npm run typecheck
npm run build && npm start   # production build served on PORT (default 3011)
```

To test voice chat locally with a `.env` file (the server does not auto-load `.env`):

```bash
npm run build && node --env-file=.env dist/server/index.js
```

Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` (optional: `VOICE_TOKEN_TTL_SECONDS`, default `300`, clamped to `60..900`). If any are missing or invalid, voice controls stay disabled and the rest of the app runs normally.

## Deploy to Render

1. Push this folder to a GitHub/GitLab repo.
2. In Render: **New → Blueprint**, pick the repo. `render.yaml` creates one web service:
   - build: `npm ci --include=dev && npm run build`
   - start: `npm start` (Render sets `PORT`)
   - health check: `/healthz`
3. Share `https://<your-service>.onrender.com`. Invite links look like `/t/K7Q2XP`.

Notes:
- Tables are kept in memory. A deploy or restart ends all open tables, so keep the service at
  **one instance**.
- On the free plan the service sleeps after ~15 minutes without traffic; the first visit after
  that takes up to a minute to wake up. A paid instance avoids both the sleep and the cold start.

## How it fits together

```
shared/            contracts used by both sides
  protocol.ts      socket events, RoomView, chat
  games.ts         game catalog (home page)
  cards.ts         card codes (+ jokers XR/XB), deck, shuffle
  evaluator.ts     best-5-of-7 hand evaluator (showdown + beginner helper)
  holdem/ bluff/ joker/   settings, actions and per-player view types for each game
server/
  app.ts           express (static client + SPA fallback + /healthz) and Socket.IO
  rooms.ts         rooms, codes, seats, host, reconnect tokens, chat, kicks, bot driver
  games/types.ts   GameModule / GameInstance / BotBrain interfaces
  games/registry.ts
  games/turnGame.ts        shared base for turn-by-turn games (dealing, turn clock, host deal)
  games/holdem/engine.ts   pure hand state machine (blinds, betting, side pots, showdown)
  games/holdem/module.ts   table around the engine: stacks, button, timers, rebuys
  games/<game>/bot.ts      the bot for that game; it only ever gets viewFor(botId)
  games/bluff/, games/joker/   engine.ts (pure) + module.ts + bot.ts
client/src/
  screens/         Home (quick start), TableRoute (join/rejoin), Lobby, DeckPreview
  components/      TableShell (top bar, menu, feed drawer), Feed (moves + chat), SeatPod,
                   NextRound (host deal), ConfirmDialog, Card + deck/ (the card artwork)
  games/registry.tsx       client side of each game (Table, SettingsForm, summary, bots)
  games/<game>/    Table + SettingsForm for each game
scripts/bots.ts    test bots
mock/              the approved static mock-up
docs/holdem-rules.md  rules reference used for the engine
```

The server is authoritative: it shuffles with `crypto`, validates every action, and sends each
player a personalised view, so no browser ever receives another player's hole cards before showdown.

### Adding a game (e.g. Bluff)

1. Add its settings/view/action types under `shared/<game>/`.
2. Server: implement `GameModule` in `server/games/<game>/` and register it in `server/games/registry.ts`.
3. Client: add a `Table` and `SettingsForm` under `client/src/games/<game>/` and register them in
   `client/src/games/registry.tsx`.
4. Flip `available: true` in `shared/games.ts`.

Rooms, invites, the lobby, chat, reconnection and hosting need no changes. Turn-by-turn games
can extend `TurnGame`; add a `bot` to the module to allow bots at that game. Build the table UI on
`TableShell` so leaving, the feed and host controls work the same everywhere.

## Hold'em rules implemented

No-limit, 2–10 players, moving button, heads-up blind rules, BB option, min-raise = last full
raise, short all-in raises don't reopen betting, side pots, uncalled bets returned, odd chips
to the first winner left of the button, all-in runouts with cards turned face up. Everyone who
reaches showdown shows their cards (no mucking), so beginners can learn from every hand.
Players who join mid-hand are dealt in on the next hand; busted players can rebuy if the host allows it.
The first hand starts when the host presses Start; every hand after that waits for the host to
press **Deal next hand** (anyone can deal if the host has disconnected).
