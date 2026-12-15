# Deckhouse

Private online card tables for friends. Create a table, share a 6-letter code or link, and play
**No-Limit Texas Hold'em** with up to 10 players. Built for beginners: the table names your hand,
shows how strong it is, explains every button, and gives pot odds and plain-English tips.
More games (Bluff, Joker Rummy) plug into the same structure.

Play-money only.

## Run locally

```bash
npm install
npm run dev          # Vite client on :5173 + API/Socket.IO server on :3011
```

Open http://localhost:5173, create a table, then fill it with bots to test alone:

```bash
npx tsx scripts/bots.ts <CODE> 4      # 4 bots that check/call/raise/fold
```

To test with real players on your own machine, open a second browser profile or a private window
(tabs in one profile share the same saved seat).

```bash
npm test             # engine, evaluator, coach and server/room tests (vitest)
npm run typecheck
npm run build && npm start   # production build served on PORT (default 3011)
```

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
  games.ts         game catalog (home page + create screen)
  cards.ts         card codes, deck, shuffle
  evaluator.ts     best-5-of-7 hand evaluator (showdown + beginner helper)
  holdem/types.ts  Hold'em settings, actions, per-player view
server/
  app.ts           express (static client + SPA fallback + /healthz) and Socket.IO
  rooms.ts         rooms, codes, seats, host, reconnect tokens, chat, kicks
  games/types.ts   GameModule / GameInstance interface every game implements
  games/registry.ts
  games/holdem/engine.ts   pure hand state machine (blinds, betting, side pots, showdown)
  games/holdem/module.ts   table around the engine: stacks, button, timers, pacing, rebuys
client/src/
  screens/         Home, Create, TableRoute (join/rejoin), Lobby
  games/registry.tsx       client side of each game (Table, SettingsForm, summary)
  games/holdem/    Table, ActionBar, coach (tips), Rail (log/chat/hands)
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

Rooms, invites, the lobby, chat, reconnection and hosting need no changes.

## Hold'em rules implemented

No-limit, 2–10 players, moving button, heads-up blind rules, BB option, min-raise = last full
raise, short all-in raises don't reopen betting, side pots, uncalled bets returned, odd chips
to the first winner left of the button, all-in runouts with cards turned face up. Everyone who
reaches showdown shows their cards (no mucking), so beginners can learn from every hand.
Players who join mid-hand are dealt in on the next hand; busted players can rebuy if the host allows it.
