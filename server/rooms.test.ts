import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { io as ioClient, type Socket } from "socket.io-client";
import type { ChatMessage, ClientToServer, JoinResult, RoomView, ServerToClient } from "../shared/protocol";
import type { HoldemView } from "../shared/holdem/types";
import { createServer, type AppServer } from "./app";
import { timing } from "./games/holdem/module";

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
}

async function connect(): Promise<TestClient> {
  const s: Client = ioClient(url, { transports: ["websocket"], forceNew: true, reconnection: false });
  clients.push(s);
  const tc: TestClient = { s, room: null, game: null, games: [], chat: [], kicked: null };
  s.on("room:state", (r) => (tc.room = r));
  s.on("game:state", (v) => {
    tc.game = v as HoldemView;
    tc.games.push(v as HoldemView);
  });
  s.on("chat:message", (m) => tc.chat.push(m));
  s.on("room:kicked", (p) => (tc.kicked = p.reason));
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
    const { res } = await createRoom("Alice", { maxPlayers: 4 });
    const c = await connect();
    const peek = await call(c.s, "room:peek", { code: res.code });
    expect(peek).toMatchObject({ ok: true, gameId: "holdem", players: 1, maxPlayers: 4, status: "lobby" });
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
    const { res } = await createRoom("Alice", { maxPlayers: 2 });
    expect((await joinRoom(res.code, "Bob")).res.ok).toBe(true);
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
    const r1 = await call(host.s, "room:settings", { settings: { maxPlayers: 2 } });
    expect(r1.ok).toBe(false);
    const r2 = await call(host.s, "room:settings", { settings: { startingStack: 50, bigBlind: 1e9, turnSeconds: 5 }, tableName: " Friday  night " });
    expect(r2.ok).toBe(true);
    await waitFor(() => host.room!.tableName === "Friday night");
    expect(host.room!.settings).toMatchObject({ startingStack: 100, bigBlind: 10, smallBlind: 5, turnSeconds: 10, maxPlayers: 10 });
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

  it("rate limits chat", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.room!.players.length === 2);
    for (let i = 0; i < 8; i++) host.s.emit("chat:send", { text: `  hello ${i}  ` });
    host.s.emit("chat:send", { text: "x".repeat(500) });
    await new Promise((r) => setTimeout(r, 200));
    const said = bob.chat.filter((m) => m.kind === "chat");
    expect(said.map((m) => m.text)).toEqual(["hello 0", "hello 1", "hello 2", "hello 3", "hello 4"]);
    // The room snapshot keeps chat too.
    const { c: late } = await joinRoom(res.code, "Late");
    await waitFor(() => late.room !== null);
    expect(late.room!.chat.filter((m) => m.kind === "chat").length).toBe(5);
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
    Object.assign(timing, { firstHand: 20, advance: 10, runout: 10, nextHand: 60_000, nextHandUncontested: 60_000 });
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
});
