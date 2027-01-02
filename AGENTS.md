# AGENTS.md

Instructions for AI coding agents working in this repo.

## Git rules (strict)

- **Never** add `Co-Authored-By:` trailers to commits.
- **Never** add "Generated with …", "🤖", "Made by AI" or any AI/tool attribution to commit
  messages, PR titles/descriptions, code comments or docs.
- Write commit messages as a normal developer would: short imperative subject (≤ 72 chars),
  blank line, body explaining what and why.
- Don't commit, push or open PRs unless asked. Never commit `node_modules`, `dist`, `.env*`
  or `.claude/settings.local.json`.

## Project

cardCasino: private multiplayer card tables (Texas Hold'em, Bluff, Joker/Old Maid), joined by
6-letter code or link, optional bots, built for beginners. A **room** (up to 20 people, one chat,
one voice channel) holds up to 5 **tables**; you play at one and can watch any. Hosted on Render
as one Node web service. Product facts are in `PRODUCT.md`, the visual system in `DESIGN.md`.

- `shared/` – contracts used by client and server (protocol, game catalog, cards, evaluator).
- `server/` – Express + Socket.IO. `rooms/` handles rooms (`room.ts`: people, door, chat,
  voice), tables (`table.ts`: seats, settings, bots, the running game) and socket entry points
  (`manager.ts`); `games/<id>/` holds each game (`engine.ts` pure logic, `module.ts` timers/stacks,
  `bot.ts` bot brain). `games/turnGame.ts` is the base for turn-by-turn games.
- `client/` – React 18 + Vite. `screens/` for app screens, `games/<id>/` for each game's table UI.
  `components/RoomShell.tsx` frames every in-room screen; `lib/moves.ts` is how people change tables.
- `mock/` – the first static mock-up; origin of the visual style, not shipped.

## Commands

```bash
npm run dev        # Vite on :5173, API on :3011 (proxied); API_PORT=3012 moves the API
npm test           # vitest
npm run typecheck  # tsc --noEmit
npm run build      # client -> dist/client, server -> dist/server/index.js
npx tsx scripts/bots.ts <CODE> 4 --tables   # fill a room with test people
```

Run `npm run typecheck` and `npm test` before calling work done.

## Conventions

- Server is authoritative: validate every action server-side; never send other players'
  hole cards (use `viewFor` per player).
- Game logic stays pure and tested (`engine.ts` + `*.test.ts`); keep IO/timers in `module.ts`.
- New game: types in `shared/<game>/`, `GameModule` in `server/games/<game>/` + registry,
  `Table` and `SettingsForm` in `client/src/games/<game>/` + `CLIENT_GAMES`, then set
  `available: true` in `shared/games.ts`. Build tables on `TableShell` (top bar, chat and people,
  watch bar, menu) and use `NextRound` so the host confirms each new hand/round.
- Two kinds of host: the **room host** locks, admits, removes and bans people and can manage any
  table; a **table host** runs their own table. Check the right one server-side.
- Watchers get `viewFor` like anyone else, with no hand of their own. Tables must render with
  `view.you` empty.
- Hold'em chips are kept when someone leaves their seat; never reset them silently.
- Bots get only `viewFor(botId)`; never read engine state in a bot. Keep them human: random
  slips, think time, no perfect play.
- Cards: use `Card`/`MiniCard` from `client/src/components/Card.tsx`; the art lives in
  `components/deck/`. Check changes at `/dev/cards`.
- Beginner help is hand names and the hand-rankings sheet only; no tips, odds or stats panels.
- Every log entry carries `ts` so the feed can merge game events and chat in one timeline. The
  chat tab only shows chat plus winner announcements (`FeedItem` with `tone: "big"`); move-by-move
  logs and room notices stay out (room notices show as toasts).
- UI: follow the existing design system in `DESIGN.md` (ink surfaces, gold `#e0b062`,
  Fraunces + Manrope, one deep felt per game). No flat bright palettes. Keep beginner helpers in plain language. Check desktop and
  375px mobile.
- Rooms live in memory: keep Render at one instance.
