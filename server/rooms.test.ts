import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { io as ioClient, type Socket } from "socket.io-client";
import type { ChatMessage, ClientToServer, JoinDecision, JoinResult, RoomView, ServerToClient } from "../shared/protocol";
import type { HoldemView } from "../shared/holdem/types";
import { createServer, type AppServer } from "./app";
import { timing } from "./games/holdem/module";
import { turnTiming } from "./games/turnGame";
import { createVoiceService, type VoiceService } from "./voice";
import type { BluffView } from "../shared/bluff/types";
import type { JokerView } from "../shared/joker/types";

type Client = Socket<ServerToClient, ClientToServer>;

let server: AppServer;
let url = "";
const clients: Client[] = [];

beforeAll(async () => {
  server = createServer({ clientDir: "__none__" });
  const port = await server.listen(0);
  url = `http://127.0.0.1:${port}`;
});

afterEach(() => {
  for (const c of clients.splice(0)) c.disconnect();
});

afterAll(async () => {
  await server.close();
});

/* ---------------- helpers ---------------- */

interface TestClient {
  s: Client;
  room: RoomView | null;
  game: HoldemView | null;
  games: HoldemView[];
  chat: ChatMessage[];
  kicked: string | null;
  joinResults: JoinDecision[];
}

async function connect(): Promise<TestClient> {
  const s: Client = ioClient(url, { transports: ["websocket"], forceNew: true, reconnection: false });
  clients.push(s);
  const tc: TestClient = { s, room: null, game: null, games: [], chat: [], kicked: null, joinResults: [] };
  s.on("room:state", (r) => (tc.room = r));
  s.on("game:state", (v) => {
    tc.game = v as HoldemView;
    tc.games.push(v as HoldemView);
  });
  s.on("chat:message", (m) => tc.chat.push(m));
  s.on("room:kicked", (p) => (tc.kicked = p.reason));
  s.on("room:joinResult", (r) => tc.joinResults.push(r));
  await new Promise<void>((resolve, reject) => {
    s.once("connect", () => resolve());
    s.once("connect_error", reject);
  });
  return tc;
}

/** Emit with an ack and resolve with the response. */
function call<T = any>(s: Client, event: string, ...args: unknown[]): Promise<T> {
  return new Promise((resolve) => (s.emit as any)(event, ...args, resolve));
}

async function waitFor(cond: () => boolean, ms = 3000, label = "condition"): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function createRoom(name = "Alice", settings: unknown = {}) {
  const c = await connect();
  const res = await call<{ ok: true } & JoinResult>(c.s, "room:create", { name, gameId: "holdem", settings });
  expect(res.ok).toBe(true);
  await waitFor(() => c.room?.code === res.code, 3000, "creator room state");
  return { c, res };
}

async function joinRoom(code: string, name: string, token?: string) {
  const c = await connect();
  const res = await call(c.s, "room:join", { code, name, token });
  return { c, res };
}

/* ---------------- room tests ---------------- */

describe("rooms", () => {
  it("creates a room and joins by code", async () => {
    const { c: host, res } = await createRoom("Alice");
    expect(res.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(res.token).toBeTruthy();
    expect(host.room!.hostId).toBe(res.playerId);

    const { c: bob, res: bres } = await joinRoom(res.code.toLowerCase(), "Bob");
    expect(bres.ok).toBe(true);
    await waitFor(() => host.room!.players.length === 2 && bob.room?.players.length === 2);
    const seats = host.room!.players.map((p) => p.seat).sort();
    expect(seats).toEqual([0, 1]);
    expect(new Set(host.room!.players.map((p) => p.avatar)).size).toBe(2);
    // Tokens are never broadcast.
    expect(JSON.stringify(host.room)).not.toContain(res.token);
    expect(JSON.stringify(bob.room)).not.toContain(bres.token);
  });

  it("rejects unknown codes and bad payloads without crashing", async () => {
    const c = await connect();
    expect(await call(c.s, "room:join", { code: "ZZZZZZ", name: "x" })).toEqual({ ok: false, error: "No table with that code." });
    expect((await call(c.s, "room:join", null)).ok).toBe(false);
    expect((await call(c.s, "room:create", { gameId: "nope" })).ok).toBe(false);
    expect((await call(c.s, "room:start")).ok).toBe(false);
    c.s.emit("chat:send", 42 as any);
    (c.s.emit as any)("room:settings", "garbage"); // no ack function
    expect((await call(c.s, "room:peek", { code: 5 })).ok).toBe(false);
  });

  it("peeks at a room", async () => {
    const { res } = await createRoom("Alice");
    const c = await connect();
    const peek = await call(c.s, "room:peek", { code: res.code });
    expect(peek).toMatchObject({ ok: true, gameId: "holdem", players: 1, maxPlayers: 15, status: "lobby", locked: false });
    expect(peek.tableName).toBeTruthy();
  });

  it("sanitizes and dedupes names", async () => {
    const { c: host, res } = await createRoom("  Sam\u0007  ");
    await joinRoom(res.code, "sam");
    await joinRoom(res.code, "   ");
    await joinRoom(res.code, "A very long name that goes on");
    await waitFor(() => host.room!.players.length === 4);
    const names = host.room!.players.map((p) => p.name);
    expect(names[0]).toBe("Sam");
    expect(names[1]).toBe("sam 2");
    expect(names[2]).toBe("Player");
    expect(names[3].length).toBeLessThanOrEqual(16);
  });

  it("refuses a full table", async () => {
    const { res } = await createRoom("Alice");
    for (let i = 2; i <= 15; i++) {
      expect((await joinRoom(res.code, `P${i}`)).res.ok).toBe(true);
    }
    expect((await joinRoom(res.code, "Carl")).res).toEqual({ ok: false, error: "This table is full." });
  });

  it("reclaims the same seat with a token", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2);
    const seat = host.room!.players.find((p) => p.id === bres.playerId)!.seat;

    bob.s.disconnect();
    await waitFor(() => host.room!.players.find((p) => p.id === bres.playerId)?.connected === false);

    const { c: bob2, res: again } = await joinRoom(res.code, "Whatever", bres.token);
    expect(again).toMatchObject({ ok: true, playerId: bres.playerId, token: bres.token });
    await waitFor(() => host.room!.players.find((p) => p.id === bres.playerId)?.connected === true);
    const me = host.room!.players.find((p) => p.id === bres.playerId)!;
    expect(me.seat).toBe(seat);
    expect(me.name).toBe("Bob");
    expect(host.room!.players.length).toBe(2);
    await waitFor(() => bob2.room !== null);

    // A second tab reclaiming the seat boots the first one.
    const { res: third } = await joinRoom(res.code, "x", bres.token);
    expect(third.ok).toBe(true);
    await waitFor(() => !bob2.s.connected, 3000, "old socket disconnected");
    expect(host.room!.players.length).toBe(2);
  });

  it("only the host can start, and needs enough players", async () => {
    const { c: host, res } = await createRoom("Alice");
    expect((await call(host.s, "room:start")).ok).toBe(false); // alone
    const { c: bob } = await joinRoom(res.code, "Bob");
    expect(await call(bob.s, "room:start")).toEqual({ ok: false, error: "Only the host can do that." });
    expect((await call(bob.s, "room:settings", { settings: { bigBlind: 40 } })).ok).toBe(false);
  });

  it("validates settings changes", async () => {
    const { c: host, res } = await createRoom("Alice");
    await joinRoom(res.code, "Bob");
    await joinRoom(res.code, "Cat");
    const r2 = await call(host.s, "room:settings", { settings: { startingStack: 50, bigBlind: 1e9, turnSeconds: 5, maxPlayers: 2 }, tableName: " Friday  night " });
    expect(r2.ok).toBe(true);
    await waitFor(() => host.room!.tableName === "Friday night");
    expect(host.room!.settings).toMatchObject({ startingStack: 100, bigBlind: 10, smallBlind: 5, turnSeconds: 10, maxPlayers: 15 });
  });

  it("transfers host when the host leaves", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    const { c: cat } = await joinRoom(res.code, "Cat");
    await waitFor(() => cat.room?.players.length === 3);
    host.s.emit("room:leave");
    await waitFor(() => bob.room!.players.length === 2);
    expect(bob.room!.hostId).toBe(bres.playerId);
    expect(bob.room!.players.find((p) => p.id === bres.playerId)!.isHost).toBe(true);
    await waitFor(() => bob.chat.some((m) => m.kind === "system" && m.text === "Bob is now the host."));
  });

  it("rate limits chat and tells the sender", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2);
    const first = await call(host.s, "chat:send", { text: "  hello  " });
    expect(first.ok).toBe(true);
    // Too soon after the last message.
    expect(await call(host.s, "chat:send", { text: "again" })).toEqual({ ok: false, error: "Slow down a little." });
    host.s.emit("chat:send", { text: "no ack is fine too" });
    await new Promise((r) => setTimeout(r, 750));
    // Same text allowed up to 3 times; the 4th is refused.
    expect((await call(host.s, "chat:send", { text: "HELLO" })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 750));
    expect((await call(host.s, "chat:send", { text: "hello" })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 750));
    expect(await call(host.s, "chat:send", { text: "hello" })).toEqual({ ok: false, error: "You just said that." });
    expect((await call(host.s, "chat:send", { text: "x".repeat(500) })).ok).toBe(true);
    await waitFor(() => bob.chat.filter((m) => m.kind === "chat").length === 4);
    const said = bob.chat.filter((m) => m.kind === "chat");
    expect(said[0].text).toBe("hello");
    expect(said[1].text).toBe("HELLO");
    expect(said[2].text).toBe("hello");
    expect(said[3].text.length).toBe(200);
    // The room snapshot keeps chat too.
    const { c: late } = await joinRoom(res.code, "Late");
    await waitFor(() => late.room !== null);
    expect(late.room!.chat.filter((m) => m.kind === "chat").length).toBe(4);
  });

  it("lets the host kick a player", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2);
    expect((await call(host.s, "room:kick", { playerId: res.playerId })).ok).toBe(false); // self
    expect((await call(bob.s, "room:kick", { playerId: res.playerId })).ok).toBe(false); // not host
    expect((await call(host.s, "room:kick", { playerId: bres.playerId })).ok).toBe(true);
    await waitFor(() => bob.kicked !== null);
    await waitFor(() => host.room!.players.length === 1);
    // Kicked socket no longer controls a seat.
    expect((await call(bob.s, "room:rename", { name: "Zed" })).ok).toBe(false);
  });

  it("bans a player by seat token and browser id", async () => {
    const { c: host, res } = await createRoom("Alice");
    const bob = await connect();
    const bres = await call(bob.s, "room:join", { code: res.code, name: "Bob", device: "device-bob-1234" });
    expect(bres.ok).toBe(true);
    await waitFor(() => host.room!.players.length === 2);
    expect((await call(host.s, "room:kick", { playerId: bres.playerId, ban: true })).ok).toBe(true);
    await waitFor(() => bob.kicked === "The host banned you from this table.");
    await waitFor(() => host.room!.players.length === 1);
    const again = await connect();
    const banned = { ok: false, error: "The host has banned you from this table." };
    expect(await call(again.s, "room:join", { code: res.code, name: "Bob", token: bres.token })).toEqual(banned);
    expect(await call(again.s, "room:join", { code: res.code, name: "Robert", device: "device-bob-1234" })).toEqual(banned);
    // Someone else (another browser) can still join.
    expect((await call(again.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-5678" })).ok).toBe(true);
  });

  it("renames with dedupe", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    expect((await call(bob.s, "room:rename", { name: "alice" })).ok).toBe(true);
    await waitFor(() => host.room!.players.find((p) => p.id === bres.playerId)!.name === "alice 2");
  });

  it("deletes a room when the last player leaves", async () => {
    const { c: host, res } = await createRoom("Alice");
    host.s.emit("room:leave");
    await waitFor(() => !server.rooms.rooms.has(res.code));
  });
});

/* ---------------- Hold'em integration ---------------- */

describe("holdem integration", () => {
  it("plays a full hand with 3 players, conserving chips and hiding hole cards", async () => {
    Object.assign(timing, { firstHand: 20, advance: 10, runout: 10 });
    const stack = 1000;
    const { c: a, res } = await createRoom("Ann", { startingStack: stack, bigBlind: 20, turnSeconds: 0 });
    const { c: b } = await joinRoom(res.code, "Ben");
    const { c: c } = await joinRoom(res.code, "Cy");
    const players = [a, b, c];
    await waitFor(() => a.room!.players.length === 3);
    const ids = new Map(players.map((p) => [p, p.room!.players.find((x) => x.name === nameOf(p))!.id]));
    function nameOf(p: TestClient) {
      return p === a ? "Ann" : p === b ? "Ben" : "Cy";
    }

    // Each bot checks or calls whenever it is to act.
    for (const p of players) {
      let lastKey = "";
      p.s.on("game:state", (raw) => {
        const v = raw as HoldemView;
        const me = ids.get(p)!;
        const legal = v.hand?.you?.legal;
        if (v.phase !== "hand" || v.hand?.toActId !== me || !legal) return;
        const key = `${v.hand.handNo}:${v.hand.log.length}`;
        if (key === lastKey) return;
        lastKey = key;
        p.s.emit("game:action", legal.canCheck ? { type: "check" } : { type: "call" }, () => {});
      });
    }

    expect((await call(a.s, "room:start")).ok).toBe(true);
    await waitFor(() => players.every((p) => p.game?.phase === "between"), 8000, "hand to complete");

    for (const p of players) {
      const v = p.game!;
      expect(v.hand!.street).toBe("complete");
      expect(v.hand!.result).not.toBeNull();
      const total = Object.values(v.stacks).reduce((s, n) => s + n, 0);
      expect(total).toBe(3 * stack);

      // Before showdown, only your own hole cards are ever visible.
      const me = ids.get(p)!;
      for (const view of p.games) {
        const h = view.hand;
        if (!h) continue;
        const reveal = h.street === "showdown" || h.street === "complete";
        for (const hp of h.players) {
          if (hp.id === me) continue;
          if (!reveal) expect(hp.cards).toBeNull();
        }
        if (h.you) expect(h.you.id).toBe(me);
      }
      expect(p.games.some((g) => g.hand?.players.find((x) => x.id === me)?.cards?.length === 2)).toBe(true);
    }
  }, 15000);

  it("waits for the host to deal, then bots play hands on their own", async () => {
    Object.assign(timing, { firstHand: 20, advance: 5, runout: 5 });
    const stack = 1000;
    const { c: host, res } = await createRoom("Ann", { startingStack: stack, bigBlind: 20, turnSeconds: 0 });
    const room = server.rooms.rooms.get(res.code)!;
    // Speed bots up for the test.
    const brain = room.module.bot!;
    const fast = { decide: (v: unknown, id: string, mem: Record<string, any>) => { const d = brain.decide(v, id, mem); return d && { ...d, thinkMs: 1 }; } };
    (room as any).module = { ...room.module, bot: fast };

    for (let i = 0; i < 3; i++) expect((await call(host.s, "room:addBot")).ok).toBe(true);
    await waitFor(() => host.room!.players.length === 4);
    expect(host.room!.players.filter((p) => p.bot).length).toBe(3);

    // The host folds or checks; bots decide themselves.
    host.s.on("game:state", (raw) => {
      const v = raw as HoldemView;
      const legal = v.hand?.you?.legal;
      if (v.phase === "hand" && v.hand?.toActId === res.playerId && legal) host.s.emit("game:action", legal.canCheck ? { type: "check" } : { type: "fold" }, () => {});
    });

    expect((await call(host.s, "room:start")).ok).toBe(true);
    for (let hand = 1; hand <= 4; hand++) {
      await waitFor(() => host.game?.phase === "between" && host.game.hand?.handNo === hand, 8000, `hand ${hand}`);
      const v = host.game!;
      expect(Object.values(v.stacks).reduce((s, n) => s + n, 0)).toBe(4 * stack);
      // No auto-deal: still between hands a moment later.
      await new Promise((r) => setTimeout(r, 60));
      expect(host.game!.phase).toBe("between");
      if (v.canDeal) expect((await call(host.s, "game:command", { type: "deal" })).ok).toBe(true);
      else break;
    }
    // A non-host can't deal while the host is here.
    const { c: guest } = await joinRoom(res.code, "Bo");
    await waitFor(() => guest.game !== null);
    if (host.game!.phase === "between") expect((await call(guest.s, "game:command", { type: "deal" })).ok).toBe(false);
  }, 30000);
});

/* ---------------- Bluff & Joker with bots ---------------- */

function fastBots(code: string) {
  const room = server.rooms.rooms.get(code)!;
  const brain = room.module.bot!;
  (room as any).module = {
    ...room.module,
    bot: { decide: (v: unknown, id: string, mem: Record<string, any>) => { const d = brain.decide(v, id, mem); return d && { ...d, thinkMs: 1 }; } },
  };
}

describe("turn games with bots", () => {
  it("plays Bluff to a winner, then the host deals again", async () => {
    turnTiming.dealing = 10;
    const { c: host, res } = await createRoom("Ann", { turnSeconds: 0 });
    await call(host.s, "room:settings", { settings: { turnSeconds: 0, maxPlayers: 6 } });
    // createRoom makes a Hold'em table; make a Bluff one directly instead.
    host.s.emit("room:leave");
    const made = await call<any>(host.s, "room:create", { name: "Ann", gameId: "bluff", settings: { turnSeconds: 0 } });
    expect(made.ok).toBe(true);
    fastBots(made.code);
    for (let i = 0; i < 3; i++) expect((await call(host.s, "room:addBot")).ok).toBe(true);
    host.s.on("game:state", (raw) => {
      const v = raw as BluffView;
      if (v.phase !== "playing" || v.turnId !== made.playerId || !v.you) return;
      const a = v.you.mustLead ? { type: "play", cards: [v.you.hand[0]], rank: v.you.hand[0][0] } : { type: "pass" };
      host.s.emit("game:action", a, () => {});
    });
    expect((await call(host.s, "room:start")).ok).toBe(true);
    await waitFor(() => (host.game as any)?.phase === "over", 20000, "bluff game over");
    const v = host.game as unknown as BluffView;
    expect(v.winnerId).not.toBeNull();
    expect(v.canDeal).toBe(true);
    // Settings changed between games apply to the next deal.
    expect((await call(host.s, "room:settings", { settings: { decks: 2, turnSeconds: 0, maxPlayers: 8 } })).ok).toBe(true);
    expect((await call(host.s, "game:command", { type: "deal" })).ok).toBe(true);
    await waitFor(() => (host.game as any)?.gameNo === 2);
    expect((host.game as unknown as BluffView).decks).toBe(2);
    void res;
  }, 30000);

  it("plays Joker until someone is left with the joker", async () => {
    turnTiming.dealing = 10;
    const { c: host } = await createRoom("Ann");
    host.s.emit("room:leave");
    const made = await call<any>(host.s, "room:create", { name: "Ann", gameId: "joker", settings: { turnSeconds: 0 } });
    expect(made.ok).toBe(true);
    fastBots(made.code);
    for (let i = 0; i < 4; i++) expect((await call(host.s, "room:addBot")).ok).toBe(true);
    host.s.on("game:state", (raw) => {
      const v = raw as JokerView;
      if (v.phase === "playing" && v.you?.canDraw) host.s.emit("game:action", { type: "draw", index: 0 }, () => {});
    });
    expect((await call(host.s, "room:start")).ok).toBe(true);
    await waitFor(() => (host.game as any)?.phase === "over", 20000, "joker game over");
    const v = host.game as unknown as JokerView;
    expect(v.players.filter((p) => p.count > 0).length).toBeLessThanOrEqual(1);
    // Hidden cards never leak: the host only ever sees its own hand.
    expect(JSON.stringify(v.players)).not.toMatch(/hand/);
  }, 30000);

  it("lets the host switch games between rounds, but not mid-round", async () => {
    turnTiming.dealing = 10;
    const { c: host } = await createRoom("Ann");
    host.s.emit("room:leave");
    const made = await call<any>(host.s, "room:create", { name: "Ann", gameId: "joker", settings: { turnSeconds: 0 } });
    fastBots(made.code);
    for (let i = 0; i < 2; i++) expect((await call(host.s, "room:addBot")).ok).toBe(true);
    // In the lobby a switch just changes the game.
    expect((await call(host.s, "room:switchGame", { gameId: "bluff" })).ok).toBe(true);
    await waitFor(() => host.room?.gameId === "bluff");
    expect((await call(host.s, "room:switchGame", { gameId: "joker" })).ok).toBe(true);
    await waitFor(() => host.room?.gameId === "joker");
    fastBots(made.code); // the switch brought back the real (human-paced) module
    host.s.on("game:state", (raw) => {
      const v = raw as JokerView;
      if (v.game === "joker" && v.phase === "playing" && v.you?.canDraw) host.s.emit("game:action", { type: "draw", index: 0 }, () => {});
    });
    expect((await call(host.s, "room:start")).ok).toBe(true);
    await waitFor(() => (host.game as any)?.phase === "playing");
    const refused = await call<any>(host.s, "room:switchGame", { gameId: "holdem" });
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/round/);
    await waitFor(() => (host.game as any)?.phase === "over", 20000, "joker game over");
    expect((await call(host.s, "room:switchGame", { gameId: "holdem" })).ok).toBe(true);
    await waitFor(() => host.room?.gameId === "holdem" && (host.game as any)?.game === "holdem");
    expect(host.room?.status).toBe("playing");
    expect(host.room?.players.length).toBe(3);
  }, 30000);

  it("announces settings changes in chat and skips unchanged saves", async () => {
    const { c: host, res } = await createRoom("Alice", { bigBlind: 20, smallBlind: 10, autoDealSeconds: 10 });
    expect((await call(host.s, "room:settings", { settings: { bigBlind: 50, smallBlind: 25, autoDealSeconds: 5 } })).ok).toBe(true);
    await waitFor(() => host.chat.some((m) => m.kind === "system" && m.showInChat && m.text.includes("Blinds 10/20 → 25/50")));
    const msg = host.chat.find((m) => m.showInChat)!;
    expect(msg.text).toContain("Next hand Auto (10s) → Auto (5s)");
    const before = host.chat.filter((m) => m.showInChat).length;
    expect((await call(host.s, "room:settings", { settings: { bigBlind: 50, smallBlind: 25, autoDealSeconds: 5 } })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(host.chat.filter((m) => m.showInChat).length).toBe(before);
    void res;
  });

  it("lets the host dynamically adjust chips for everyone and per player between hands", async () => {
    const prevFirstHand = timing.firstHand;
    timing.firstHand = 10_000;
    try {
      const { c: host, res } = await createRoom("Alice", { startingStack: 1000, autoDealSeconds: 0 });
      const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
      expect((await call(host.s, "room:start")).ok).toBe(true);
      await waitFor(() => host.game !== null && bob.game !== null);

      // Non-host cannot adjust chips.
      expect((await call(bob.s, "game:command", { type: "adjust-chips", target: "all", mode: "add", amount: 500 })).ok).toBe(false);

      // Add 2,000 to everyone.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: "all", mode: "add", amount: 2000 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[res.playerId] === 3000 && host.game!.stacks[bres.playerId] === 3000);
      await waitFor(() => host.chat.some((m) => m.showInChat && m.text === "Alice gave 2,000 chips to everyone."));

      // Deduct 500 from Bob.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: bres.playerId, mode: "deduct", amount: 500 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[bres.playerId] === 2500);

      // Over-deduct Bob -> clamped to 0 and marked busted.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: bres.playerId, mode: "deduct", amount: 9000 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[bres.playerId] === 0 && host.game!.status[bres.playerId] === "busted");

      // Set Bob back to 1,500 -> restored from busted.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: bres.playerId, mode: "set", amount: 1500 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[bres.playerId] === 1500 && host.game!.status[bres.playerId] === "waiting");
    } finally {
      timing.firstHand = prevFirstHand;
    }
  });
});

/* ---------------- voice token socket contract ---------------- */

describe("voice:token", () => {
  it("reports voiceEnabled false and rejects requests when voice is disabled", async () => {
    const { c: host } = await createRoom("Alice");
    expect(host.room!.voiceEnabled).toBe(false);
    expect(await call(host.s, "voice:token")).toEqual({ ok: false, error: "Voice chat isn't enabled on this server." });
  });

  it("issues scoped JWTs, handles omitted payloads, ignores spoofed fields, and rate limits", async () => {
    const voice = createVoiceService({
      url: "wss://example.livekit.cloud",
      hostUrl: "https://example.livekit.cloud",
      apiKey: "test-key",
      apiSecret: "test-secret-that-is-at-least-32-chars",
      ttlSeconds: 300,
    });
    const voiceServer = createServer({ clientDir: "__none__", voice });
    const port = await voiceServer.listen(0);
    const voiceUrl = `http://127.0.0.1:${port}`;
    const localClients: Client[] = [];

    const connectVoice = async () => {
      const s: Client = ioClient(voiceUrl, { transports: ["websocket"], forceNew: true, reconnection: false });
      localClients.push(s);
      let room: RoomView | null = null;
      s.on("room:state", (r) => (room = r));
      await new Promise<void>((resolve, reject) => {
        s.once("connect", () => resolve());
        s.once("connect_error", reject);
      });
      return { s, getRoom: () => room };
    };

    try {
      const unseated = await connectVoice();
      expect(await call(unseated.s, "voice:token")).toEqual({ ok: false, error: "You're not at a table." });

      const host = await connectVoice();
      const created = await call<{ ok: true } & JoinResult>(host.s, "room:create", {
        name: "Alice",
        gameId: "holdem",
        settings: {},
      });
      expect(created.ok).toBe(true);
      await waitFor(() => host.getRoom()?.code === created.code);
      expect(host.getRoom()!.voiceEnabled).toBe(true);

      const room = voiceServer.rooms.rooms.get(created.code)!;

      // Omitted payload (ack as first arg) works and ignores any client-supplied identity.
      const res1 = await call(host.s, "voice:token");
      expect(res1.ok).toBe(true);
      expect(res1.url).toBe("wss://example.livekit.cloud");
      expect(res1.expiresIn).toBe(300);
      const p1 = JSON.parse(Buffer.from(res1.token.split(".")[1], "base64url").toString("utf8"));
      expect(p1.sub).toBe(created.playerId);
      expect(p1.name).toBe("Alice");
      expect(p1.video.room).toBe(room.voiceRoomId);
      expect(p1.video.room).not.toBe(created.code);
      expect(p1.video.canPublish).toBe(true);
      expect(p1.video.canPublishSources).toEqual(["microphone"]);

      // Immediate second request from same seat is rate limited.
      expect(await call(host.s, "voice:token", { listenOnly: true })).toEqual({
        ok: false,
        error: "Please wait a moment before rejoining voice.",
      });

      // Another seated player can request listen-only with spoofed fields ignored.
      const bob = await connectVoice();
      const bJoined = await call<{ ok: true } & JoinResult>(bob.s, "room:join", { code: created.code, name: "Bob" });
      expect(bJoined.ok).toBe(true);
      const res2 = await call(bob.s, "voice:token", {
        listenOnly: true,
        roomCode: "ZZZZZZ",
        playerId: created.playerId,
        name: "Alice",
      });
      expect(res2.ok).toBe(true);
      const p2 = JSON.parse(Buffer.from(res2.token.split(".")[1], "base64url").toString("utf8"));
      expect(p2.sub).toBe(bJoined.playerId);
      expect(p2.name).toBe("Bob");
      expect(p2.video.room).toBe(room.voiceRoomId);
      expect(p2.video.canPublish).toBe(false);
      expect(p2.video.canPublishSources).toEqual([]);
    } finally {
      for (const s of localClients) s.disconnect();
      await voiceServer.close();
    }
  });

  it("revokes participants on leave, kick, ban, timeout, and closes room on delete without breaking room actions", async () => {
    const kickParticipant = vi.fn<VoiceService["kickParticipant"]>(async () => {});
    const closeRoom = vi.fn<VoiceService["closeRoom"]>(async () => {});
    const mockVoice: VoiceService = {
      enabled: true,
      issueToken: async ({ voiceRoomId, playerId }) => ({
        url: "wss://example.livekit.cloud",
        token: `${voiceRoomId}:${playerId}`,
        expiresIn: 300,
      }),
      muteParticipant: async () => true,
      kickParticipant,
      closeRoom,
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const revServer = createServer({ clientDir: "__none__", voice: mockVoice, roomTiming: { lobbyGraceMs: 40 } });
    const port = await revServer.listen(0);
    const revUrl = `http://127.0.0.1:${port}`;
    const localClients: Client[] = [];

    const connectRev = async () => {
      const s: Client = ioClient(revUrl, { transports: ["websocket"], forceNew: true, reconnection: false });
      localClients.push(s);
      let room: RoomView | null = null;
      s.on("room:state", (r) => (room = r));
      await new Promise<void>((resolve, reject) => {
        s.once("connect", () => resolve());
        s.once("connect_error", reject);
      });
      return { s, getRoom: () => room };
    };

    try {
      const host = await connectRev();
      const created = await call<{ ok: true } & JoinResult>(host.s, "room:create", {
        name: "Alice",
        gameId: "holdem",
        settings: {},
      });
      expect(created.ok).toBe(true);
      await waitFor(() => host.getRoom()?.code === created.code);
      const voiceRoomId = revServer.rooms.rooms.get(created.code)!.voiceRoomId;

      // Add and kick a bot -> kickParticipant must NOT be called for bots.
      expect((await call(host.s, "room:addBot")).ok).toBe(true);
      await waitFor(() => host.getRoom()!.players.length === 2);
      const botId = host.getRoom()!.players.find((p) => p.bot)!.id;
      expect((await call(host.s, "room:kick", { playerId: botId })).ok).toBe(true);
      await waitFor(() => host.getRoom()!.players.length === 1);
      expect(kickParticipant).not.toHaveBeenCalled();

      // Leave -> kickParticipant called.
      const bob = await connectRev();
      const bJoined = await call<{ ok: true } & JoinResult>(bob.s, "room:join", { code: created.code, name: "Bob" });
      await waitFor(() => host.getRoom()!.players.length === 2);
      bob.s.emit("room:leave");
      await waitFor(() => host.getRoom()!.players.length === 1);
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, bJoined.playerId);

      // Kick -> kickParticipant called even if revocation rejects.
      kickParticipant.mockRejectedValueOnce(new Error("livekit down"));
      const cara = await connectRev();
      const cJoined = await call<{ ok: true } & JoinResult>(cara.s, "room:join", { code: created.code, name: "Cara" });
      await waitFor(() => host.getRoom()!.players.length === 2);
      expect((await call(host.s, "room:kick", { playerId: cJoined.playerId })).ok).toBe(true);
      await waitFor(() => host.getRoom()!.players.length === 1);
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, cJoined.playerId);
      expect((await call(cara.s, "voice:token")).ok).toBe(false);

      // Ban -> kickParticipant called, and banned player cannot rejoin or mint tokens.
      const dan = await connectRev();
      const dJoined = await call<{ ok: true } & JoinResult>(dan.s, "room:join", {
        code: created.code,
        name: "Dan",
        device: "device-dan-9876",
      });
      await waitFor(() => host.getRoom()!.players.length === 2);
      expect((await call(host.s, "room:kick", { playerId: dJoined.playerId, ban: true })).ok).toBe(true);
      await waitFor(() => host.getRoom()!.players.length === 1);
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, dJoined.playerId);
      expect((await call(dan.s, "room:join", { code: created.code, name: "Dan", token: dJoined.token })).ok).toBe(false);
      expect((await call(dan.s, "voice:token")).ok).toBe(false);

      // Disconnect timeout -> kickParticipant called.
      const eve = await connectRev();
      const eJoined = await call<{ ok: true } & JoinResult>(eve.s, "room:join", { code: created.code, name: "Eve" });
      await waitFor(() => host.getRoom()!.players.length === 2);
      eve.s.disconnect();
      await waitFor(() => host.getRoom()!.players.length === 1, 2000, "timeout removal");
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, eJoined.playerId);

      // Last human player leaves -> room deleted and closeRoom called even if closeRoom rejects.
      closeRoom.mockRejectedValueOnce(new Error("livekit down"));
      host.s.emit("room:leave");
      await waitFor(() => !revServer.rooms.rooms.has(created.code));
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, created.playerId);
      expect(closeRoom).toHaveBeenCalledWith(voiceRoomId);
    } finally {
      for (const s of localClients) s.disconnect();
      await revServer.close();
      warn.mockRestore();
    }
  });

  it("allows only the host to mute another player in voice and announces it in chat", async () => {
    const muteParticipant = vi.fn<VoiceService["muteParticipant"]>(async () => true);
    const mockVoice: VoiceService = {
      enabled: true,
      issueToken: async ({ voiceRoomId, playerId }) => ({
        url: "wss://example.livekit.cloud",
        token: `${voiceRoomId}:${playerId}`,
        expiresIn: 300,
      }),
      muteParticipant,
      kickParticipant: async () => {},
      closeRoom: async () => {},
    };
    const modServer = createServer({ clientDir: "__none__", voice: mockVoice });
    const port = await modServer.listen(0);
    const modUrl = `http://127.0.0.1:${port}`;
    const localClients: Client[] = [];

    const connectMod = async () => {
      const s: Client = ioClient(modUrl, { transports: ["websocket"], forceNew: true, reconnection: false });
      localClients.push(s);
      const chat: ChatMessage[] = [];
      let room: RoomView | null = null;
      s.on("room:state", (r) => (room = r));
      s.on("chat:message", (m) => chat.push(m));
      await new Promise<void>((resolve, reject) => {
        s.once("connect", () => resolve());
        s.once("connect_error", reject);
      });
      return { s, chat, getRoom: () => room };
    };

    try {
      const host = await connectMod();
      const created = await call<{ ok: true } & JoinResult>(host.s, "room:create", {
        name: "Alice",
        gameId: "holdem",
        settings: {},
      });
      await waitFor(() => host.getRoom()?.code === created.code);
      const voiceRoomId = modServer.rooms.rooms.get(created.code)!.voiceRoomId;

      const bob = await connectMod();
      const bJoined = await call<{ ok: true } & JoinResult>(bob.s, "room:join", { code: created.code, name: "Bob" });
      await waitFor(() => host.getRoom()!.players.length === 2);

      // Non-host rejected.
      expect(await call(bob.s, "voice:mute", { playerId: created.playerId })).toEqual({
        ok: false,
        error: "Only the host can do that.",
      });
      // Host cannot mute self.
      expect(await call(host.s, "voice:mute", { playerId: created.playerId })).toEqual({
        ok: false,
        error: "Use the mute button to mute yourself.",
      });
      // Host mutes Bob -> calls LiveKit service and announces in chat.
      expect((await call(host.s, "voice:mute", { playerId: bJoined.playerId })).ok).toBe(true);
      expect(muteParticipant).toHaveBeenCalledWith(voiceRoomId, bJoined.playerId);
      await waitFor(() => host.chat.some((m) => m.showInChat && m.text === "Alice muted Bob in voice."));

      // Already muted / offline -> friendly error.
      muteParticipant.mockResolvedValueOnce(false);
      expect(await call(host.s, "voice:mute", { playerId: bJoined.playerId })).toEqual({
        ok: false,
        error: "Bob isn't unmuted in voice.",
      });
    } finally {
      for (const s of localClients) s.disconnect();
      await modServer.close();
    }
  });
});

describe("room locking and admit requests", () => {
  it("only host can lock/unlock and peek reports locked status", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2 && bob.room?.players.length === 2);

    expect(await call(bob.s, "room:lock", { locked: true })).toEqual({ ok: false, error: "Only the host can do that." });
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);
    await waitFor(() => host.room!.locked === true && bob.room!.locked === true);

    const peek = await call(bob.s, "room:peek", { code: res.code });
    expect(peek).toMatchObject({ ok: true, locked: true });

    expect((await call(host.s, "room:lock", { locked: false })).ok).toBe(true);
    await waitFor(() => host.room!.locked === false && bob.room!.locked === false);
    expect((await call(bob.s, "room:peek", { code: res.code })).locked).toBe(false);
  });

  it("queues new guests when locked and admits them only when host approves", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2 && bob.room?.players.length === 2);

    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);
    await waitFor(() => host.room!.locked === true);

    const cara = await connect();
    const cres = await call(cara.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-1" });
    expect(cres).toMatchObject({ ok: true, pending: true, code: res.code });

    await waitFor(() => host.room!.joinRequests?.length === 1);
    const req = host.room!.joinRequests![0];
    expect(req.name).toBe("Cara");
    // Non-hosts do not receive pending admit requests.
    expect(bob.room!.joinRequests).toBeUndefined();
    expect(host.room!.players.length).toBe(2);

    // Non-host cannot admit or deny.
    expect(await call(bob.s, "room:admit", { requestId: req.id })).toEqual({ ok: false, error: "Only the host can do that." });
    expect(await call(bob.s, "room:deny", { requestId: req.id })).toEqual({ ok: false, error: "Only the host can do that." });

    // Host admits Cara.
    expect((await call(host.s, "room:admit", { requestId: req.id })).ok).toBe(true);
    await waitFor(() => cara.joinResults.length === 1 && host.room!.players.length === 3);
    expect(cara.joinResults[0]).toMatchObject({ ok: true, code: res.code });
    expect((cara.joinResults[0] as { ok: true } & JoinResult).token).toBeTruthy();
    expect(host.room!.joinRequests).toEqual([]);
    await waitFor(() => cara.room?.players.length === 3);
  });

  it("denies guests with a brief cooldown and clears cooldown when room opens", async () => {
    const { c: host, res } = await createRoom("Alice");
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    const cara = await connect();
    expect((await call(cara.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-2" })).pending).toBe(true);
    await waitFor(() => host.room!.joinRequests?.length === 1);

    const reqId = host.room!.joinRequests![0].id;
    expect((await call(host.s, "room:deny", { requestId: reqId })).ok).toBe(true);
    await waitFor(() => cara.joinResults.length === 1 && host.room!.joinRequests?.length === 0);
    expect(cara.joinResults[0]).toEqual({ ok: false, code: res.code, error: "The host declined your request to join." });

    // Immediate re-request from same device is rate limited.
    expect(await call(cara.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-2" })).toMatchObject({ ok: false });

    // Opening the room clears cooldown and allows immediate join.
    expect((await call(host.s, "room:lock", { locked: false })).ok).toBe(true);
    const rejoined = await call(cara.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-2" });
    expect(rejoined).toMatchObject({ ok: true, code: res.code });
    expect(rejoined.pending).toBeUndefined();
  });

  it("lets seated players reclaim their token while locked, and blocks banned players", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    const cara = await connect();
    const cres = await call(cara.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-ban" });
    expect(cres.ok).toBe(true);
    await waitFor(() => host.room!.players.length === 3);

    expect((await call(host.s, "room:kick", { playerId: cres.playerId, ban: true })).ok).toBe(true);
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    // Bob disconnects and reclaims his existing seat even though room is locked.
    bob.s.disconnect();
    await waitFor(() => host.room!.players.find((p) => p.id === bres.playerId)?.connected === false);
    const bob2 = await connect();
    const reclaim = await call(bob2.s, "room:join", { code: res.code, name: "Bob", token: bres.token });
    expect(reclaim).toMatchObject({ ok: true, playerId: bres.playerId, token: bres.token });
    expect(reclaim.pending).toBeUndefined();

    // Banned player cannot even queue an admit request.
    const cara2 = await connect();
    expect(await call(cara2.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-ban" })).toEqual({
      ok: false,
      error: "The host has banned you from this table.",
    });
    expect(host.room!.joinRequests).toEqual([]);
  });

  it("removes pending request on cancel or disconnect and admits all up to table capacity", async () => {
    const { c: host, res } = await createRoom("Alice");
    // Fill to 13 players (maxPlayers is 15), leaving exactly 2 seats open.
    for (let i = 2; i <= 13; i++) {
      expect((await joinRoom(res.code, `P${i}`)).res.ok).toBe(true);
    }
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    const g1 = await connect();
    const g2 = await connect();
    const g3 = await connect();
    const g4 = await connect();
    await call(g1.s, "room:join", { code: res.code, name: "G1" });
    await call(g2.s, "room:join", { code: res.code, name: "G2" });
    await call(g3.s, "room:join", { code: res.code, name: "G3" });
    await call(g4.s, "room:join", { code: res.code, name: "G4" });
    await waitFor(() => host.room!.joinRequests?.length === 4);

    // Cancel and disconnect remove requests from host queue.
    g4.s.emit("room:cancelJoin");
    await waitFor(() => host.room!.joinRequests?.length === 3);
    g3.s.disconnect();
    await waitFor(() => host.room!.joinRequests?.length === 2);

    // Re-add a 3rd request so only 2 of 3 fit in the remaining 2 seats.
    const g5 = await connect();
    await call(g5.s, "room:join", { code: res.code, name: "G5" });
    await waitFor(() => host.room!.joinRequests?.length === 3);

    expect((await call(host.s, "room:admit", { all: true })).ok).toBe(true);
    await waitFor(() => host.room!.players.length === 15 && g1.joinResults.length === 1 && g2.joinResults.length === 1);
    expect(g1.joinResults[0]?.ok).toBe(true);
    expect(g2.joinResults[0]?.ok).toBe(true);
    // G5 remains waiting because the table is now full.
    expect(host.room!.joinRequests?.map((r) => r.name)).toEqual(["G5"]);
    expect(await call(host.s, "room:admit", { requestId: host.room!.joinRequests![0].id })).toEqual({
      ok: false,
      error: "This table is full.",
    });
  });

  it("transfers pending requests to the new host when host leaves", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2 && bob.room?.players.length === 2);
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    const cara = await connect();
    await call(cara.s, "room:join", { code: res.code, name: "Cara" });
    await waitFor(() => host.room!.joinRequests?.length === 1);

    host.s.emit("room:leave");
    await waitFor(() => bob.room?.hostId === bob.room?.players.find((p) => p.name === "Bob")?.id);
    await waitFor(() => bob.room?.joinRequests?.length === 1 && bob.room.joinRequests[0].name === "Cara");

    expect((await call(bob.s, "room:admit", { requestId: bob.room!.joinRequests![0].id })).ok).toBe(true);
    await waitFor(() => cara.joinResults[0]?.ok === true);
  });

  it("notifies waiting guests when the room closes", async () => {
    const { c: host, res } = await createRoom("Alice");
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    const cara = await connect();
    await call(cara.s, "room:join", { code: res.code, name: "Cara" });
    await waitFor(() => host.room!.joinRequests?.length === 1);

    host.s.emit("room:leave");
    await waitFor(() => cara.joinResults.length === 1);
    expect(cara.joinResults[0]).toEqual({
      ok: false,
      code: res.code,
      error: "This table is no longer available.",
    });
  });
});
