import { describe, expect, it } from "vitest";
import { call, connect, createRoom, joinRoom, server, useServer, waitFor } from "./harness";

useServer();

describe("rooms", () => {
  it("creates a room and joins by code", async () => {
    const { c: host, res } = await createRoom("Alice");
    expect(res.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(res.token).toBeTruthy();
    expect(host.room!.hostId).toBe(res.playerId);

    const { c: bob, res: bres } = await joinRoom(res.code.toLowerCase(), "Bob");
    expect(bres.ok).toBe(true);
    await waitFor(() => host.t.players.length === 2 && bob.t?.players.length === 2);
    const seats = host.t.players.map((p) => p.seat).sort();
    expect(seats).toEqual([0, 1]);
    expect(new Set(host.t.players.map((p) => p.avatar)).size).toBe(2);
    // Tokens are never broadcast.
    expect(JSON.stringify(host.room)).not.toContain(res.token);
    expect(JSON.stringify(bob.room)).not.toContain(bres.token);
  });

  it("rejects unknown codes and bad payloads without crashing", async () => {
    const c = await connect();
    expect(await call(c.s, "room:join", { code: "ZZZZZZ", name: "x" })).toEqual({ ok: false, error: "No room with that code." });
    expect((await call(c.s, "room:join", null)).ok).toBe(false);
    expect((await call(c.s, "room:create", { gameId: "nope" })).ok).toBe(false);
    expect((await call(c.s, "table:start", {})).ok).toBe(false);
    c.s.emit("chat:send", 42 as any);
    (c.s.emit as any)("table:settings", "garbage"); // no ack function
    expect((await call(c.s, "room:peek", { code: 5 })).ok).toBe(false);
  });

  it("peeks at a room", async () => {
    const { res } = await createRoom("Alice");
    const c = await connect();
    const peek = await call(c.s, "room:peek", { code: res.code });
    expect(peek).toMatchObject({ ok: true, people: 1, maxPeople: 20, locked: false, tables: [{ no: 1, gameId: "holdem", players: 1, maxPlayers: 15, status: "lobby" }] });
    expect(peek.roomName).toBe("Alice's room");
  });

  it("sanitizes and dedupes names", async () => {
    const { c: host, res } = await createRoom("  Sam\u0007  ");
    await joinRoom(res.code, "sam");
    await joinRoom(res.code, "   ");
    await joinRoom(res.code, "A very long name that goes on");
    await waitFor(() => host.t.players.length === 4);
    const names = host.t.players.map((p) => p.name);
    expect(names[0]).toBe("Sam");
    expect(names[1]).toBe("sam 2");
    expect(names[2]).toBe("Player");
    expect(names[3].length).toBeLessThanOrEqual(16);
  });

  it("puts people on the floor when the only table is full, and refuses a full room", async () => {
    const { res } = await createRoom("Alice");
    for (let i = 2; i <= 15; i++) {
      expect((await joinRoom(res.code, `P${i}`)).res.ok).toBe(true);
    }
    const { c: carl, res: cres } = await joinRoom(res.code, "Carl");
    expect(cres.ok).toBe(true);
    await waitFor(() => carl.member(cres.playerId));
    expect(carl.member(cres.playerId)).toMatchObject({ playing: null, at: null });
    expect(await call(carl.s, "table:sit", { tableId: carl.t.id })).toEqual({ ok: false, error: "This table is full." });
    for (let i = 17; i <= 20; i++) expect((await joinRoom(res.code, `P${i}`)).res.ok).toBe(true);
    expect((await joinRoom(res.code, "Zoe")).res).toEqual({ ok: false, error: "This room is full." });
  });

  it("reclaims the same seat with a token", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.t.players.length === 2);
    const seat = host.t.players.find((p) => p.id === bres.playerId)!.seat;

    bob.s.disconnect();
    await waitFor(() => host.t.players.find((p) => p.id === bres.playerId)?.connected === false);

    const { c: bob2, res: again } = await joinRoom(res.code, "Whatever", bres.token);
    expect(again).toMatchObject({ ok: true, playerId: bres.playerId, token: bres.token });
    await waitFor(() => host.t.players.find((p) => p.id === bres.playerId)?.connected === true);
    const me = host.t.players.find((p) => p.id === bres.playerId)!;
    expect(me.seat).toBe(seat);
    expect(me.name).toBe("Bob");
    expect(host.t.players.length).toBe(2);
    await waitFor(() => bob2.room !== null);

    // A second tab reclaiming the seat boots the first one.
    const { res: third } = await joinRoom(res.code, "x", bres.token);
    expect(third.ok).toBe(true);
    await waitFor(() => !bob2.s.connected, 3000, "old socket disconnected");
    expect(host.t.players.length).toBe(2);
  });

  it("only the host can start, and needs enough players", async () => {
    const { c: host, res } = await createRoom("Alice");
    expect((await call(host.s, "table:start", {})).ok).toBe(false); // alone
    const { c: bob } = await joinRoom(res.code, "Bob");
    expect(await call(bob.s, "table:start", {})).toEqual({ ok: false, error: "Only the host can do that." });
    expect((await call(bob.s, "table:settings", { settings: { bigBlind: 40 } })).ok).toBe(false);
  });

  it("validates settings changes", async () => {
    const { c: host, res } = await createRoom("Alice");
    await joinRoom(res.code, "Bob");
    await joinRoom(res.code, "Cat");
    const r2 = await call(host.s, "table:settings", { settings: { startingStack: 50, bigBlind: 1e9, turnSeconds: 5, maxPlayers: 2 }, tableName: " Friday  night " });
    expect(r2.ok).toBe(true);
    await waitFor(() => host.t.tableName === "Friday night");
    expect(host.t.settings).toMatchObject({ startingStack: 100, bigBlind: 10, smallBlind: 5, turnSeconds: 10, maxPlayers: 15 });
  });

  it("transfers host when the host leaves", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    const { c: cat } = await joinRoom(res.code, "Cat");
    await waitFor(() => cat.t?.players.length === 3);
    host.s.emit("room:leave");
    await waitFor(() => bob.t.players.length === 2);
    expect(bob.room!.hostId).toBe(bres.playerId);
    expect(bob.t.players.find((p) => p.id === bres.playerId)!.isHost).toBe(true);
    await waitFor(() => bob.chat.some((m) => m.kind === "system" && m.text === "Bob is now the host."));
  });

  it("rate limits chat and tells the sender", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.t.players.length === 2);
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
    await waitFor(() => host.t.players.length === 2);
    expect((await call(host.s, "room:kick", { playerId: res.playerId })).ok).toBe(false); // self
    expect((await call(bob.s, "room:kick", { playerId: res.playerId })).ok).toBe(false); // not host
    expect((await call(host.s, "room:kick", { playerId: bres.playerId })).ok).toBe(true);
    await waitFor(() => bob.kicked !== null);
    await waitFor(() => host.t.players.length === 1);
    // Kicked socket no longer controls a seat.
    expect((await call(bob.s, "room:rename", { name: "Zed" })).ok).toBe(false);
  });

  it("bans a player by seat token and browser id", async () => {
    const { c: host, res } = await createRoom("Alice");
    const bob = await connect();
    const bres = await call(bob.s, "room:join", { code: res.code, name: "Bob", device: "device-bob-1234" });
    expect(bres.ok).toBe(true);
    await waitFor(() => host.t.players.length === 2);
    expect((await call(host.s, "room:kick", { playerId: bres.playerId, ban: true })).ok).toBe(true);
    await waitFor(() => bob.kicked === "The host banned you from this room.");
    await waitFor(() => host.t.players.length === 1);
    const again = await connect();
    const banned = { ok: false, error: "The host has banned you from this room." };
    expect(await call(again.s, "room:join", { code: res.code, name: "Bob", token: bres.token })).toEqual(banned);
    expect(await call(again.s, "room:join", { code: res.code, name: "Robert", device: "device-bob-1234" })).toEqual(banned);
    // Someone else (another browser) can still join.
    expect((await call(again.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-5678" })).ok).toBe(true);
  });

  it("renames with dedupe", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
    expect((await call(bob.s, "room:rename", { name: "alice" })).ok).toBe(true);
    await waitFor(() => host.t.players.find((p) => p.id === bres.playerId)!.name === "alice 2");
  });

  it("deletes a room when the last player leaves", async () => {
    const { c: host, res } = await createRoom("Alice");
    host.s.emit("room:leave");
    await waitFor(() => !server().rooms.rooms.has(res.code));
  });
});
