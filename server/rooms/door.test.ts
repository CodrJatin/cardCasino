import { describe, expect, it } from "vitest";
import type { JoinResult } from "../../shared/protocol";
import { call, connect, createRoom, joinRoom, useServer, waitFor } from "./harness";

useServer();

describe("room locking and admit requests", () => {
  it("only host can lock/unlock and peek reports locked status", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.t.players.length === 2 && bob.t?.players.length === 2);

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
    await waitFor(() => host.t.players.length === 2 && bob.t?.players.length === 2);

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
    expect(host.t.players.length).toBe(2);

    // Non-host cannot admit or deny.
    expect(await call(bob.s, "room:admit", { requestId: req.id })).toEqual({ ok: false, error: "Only the host can do that." });
    expect(await call(bob.s, "room:deny", { requestId: req.id })).toEqual({ ok: false, error: "Only the host can do that." });

    // Host admits Cara.
    expect((await call(host.s, "room:admit", { requestId: req.id })).ok).toBe(true);
    await waitFor(() => cara.joinResults.length === 1 && host.t.players.length === 3);
    expect(cara.joinResults[0]).toMatchObject({ ok: true, code: res.code });
    expect((cara.joinResults[0] as { ok: true } & JoinResult).token).toBeTruthy();
    expect(host.room!.joinRequests).toEqual([]);
    await waitFor(() => cara.t?.players.length === 3);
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
    await waitFor(() => host.t.players.length === 3);

    expect((await call(host.s, "room:kick", { playerId: cres.playerId, ban: true })).ok).toBe(true);
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    // Bob disconnects and reclaims his existing seat even though room is locked.
    bob.s.disconnect();
    await waitFor(() => host.t.players.find((p) => p.id === bres.playerId)?.connected === false);
    const bob2 = await connect();
    const reclaim = await call(bob2.s, "room:join", { code: res.code, name: "Bob", token: bres.token });
    expect(reclaim).toMatchObject({ ok: true, playerId: bres.playerId, token: bres.token });
    expect(reclaim.pending).toBeUndefined();

    // Banned player cannot even queue an admit request.
    const cara2 = await connect();
    expect(await call(cara2.s, "room:join", { code: res.code, name: "Cara", device: "device-cara-ban" })).toEqual({
      ok: false,
      error: "The host has banned you from this room.",
    });
    expect(host.room!.joinRequests).toEqual([]);
  });

  it("removes pending request on cancel or disconnect and admits all up to room capacity", async () => {
    const { c: host, res } = await createRoom("Alice");
    // Fill to 18 people (the room holds 20), leaving exactly 2 places.
    for (let i = 2; i <= 18; i++) {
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
    await waitFor(() => host.room!.members.length === 20 && g1.joinResults.length === 1 && g2.joinResults.length === 1);
    expect(g1.joinResults[0]?.ok).toBe(true);
    expect(g2.joinResults[0]?.ok).toBe(true);
    // G5 remains waiting because the room is now full.
    expect(host.room!.joinRequests?.map((r) => r.name)).toEqual(["G5"]);
    expect(await call(host.s, "room:admit", { requestId: host.room!.joinRequests![0].id })).toEqual({
      ok: false,
      error: "This room is full.",
    });
  });

  it("transfers pending requests to the new host when host leaves", async () => {
    const { c: host, res } = await createRoom("Alice");
    const { c: bob } = await joinRoom(res.code, "Bob");
    await waitFor(() => host.t.players.length === 2 && bob.t?.players.length === 2);
    expect((await call(host.s, "room:lock", { locked: true })).ok).toBe(true);

    const cara = await connect();
    await call(cara.s, "room:join", { code: res.code, name: "Cara" });
    await waitFor(() => host.room!.joinRequests?.length === 1);

    host.s.emit("room:leave");
    await waitFor(() => bob.room?.hostId === bob.t?.players.find((p) => p.name === "Bob")?.id);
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
      error: "This room is no longer open.",
    });
  });
});
