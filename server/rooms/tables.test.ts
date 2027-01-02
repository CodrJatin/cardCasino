import { describe, expect, it } from "vitest";
import type { BluffView } from "../../shared/bluff/types";
import type { JokerView } from "../../shared/joker/types";
import { timing } from "../games/holdem/module";
import { turnTiming } from "../games/turnGame";
import { call, connect, createRoom, joinRoom, server, useServer, waitFor } from "./harness";

useServer();

const ok = async (p: Promise<any>) => expect(await p).toMatchObject({ ok: true });
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("several tables in one room", () => {
  it("lets anyone open a table, moves them there, and puts newcomers on the floor", async () => {
    const { c: ann, res } = await createRoom("Ann");
    const { c: bo, res: bres } = await joinRoom(res.code, "Bo");
    const made = await call(bo.s, "table:create", { gameId: "bluff" });
    expect(made.ok).toBe(true);
    await waitFor(() => ann.room!.tables.length === 2);
    expect(ann.table(made.tableId)).toMatchObject({ no: 2, tableName: "Table 2", gameId: "bluff", hostId: bres.playerId });
    expect(ann.t.players.map((p) => p.id)).toEqual([res.playerId]);
    expect(ann.member(bres.playerId)).toMatchObject({ playing: made.tableId, at: made.tableId });

    const { c: cy, res: cres } = await joinRoom(res.code, "Cy");
    await waitFor(() => cy.member(cres.playerId));
    expect(cy.member(cres.playerId)).toMatchObject({ playing: null, at: null });
  });

  it("limits tables, closes empty ones and keeps the last", async () => {
    const { c: ann } = await createRoom("Ann");
    const first = ann.t.id;
    // Moving on from a table nobody else is at closes it.
    const second = (await call(ann.s, "table:create", { gameId: "joker" })).tableId;
    await waitFor(() => ann.room!.tables.length === 1);
    expect(ann.table(first)).toBeUndefined();
    await ok(call(ann.s, "table:stand"));
    await waitFor(() => ann.t.players.length === 0);
    expect(ann.t.id).toBe(second);
    await ok(call(ann.s, "table:sit", { tableId: second }));
    await waitFor(() => ann.t.hostId === ann.room!.hostId);

    const room = server().rooms.rooms.get(ann.room!.code)!;
    for (let i = 0; i < 4; i++) {
      const { c } = await joinRoom(room.code, `P${i}`);
      await ok(call(c.s, "table:create", { gameId: "bluff" }));
    }
    const { c: late } = await joinRoom(room.code, "Late");
    expect(await call(late.s, "table:create", { gameId: "bluff" })).toMatchObject({ ok: false, error: expect.stringMatching(/5 tables/) });
  });

  it("splits room host and table host powers", async () => {
    const { c: ann, res } = await createRoom("Ann");
    const { c: bo } = await joinRoom(res.code, "Bo");
    const { c: cy, res: cres } = await joinRoom(res.code, "Cy");
    const t2 = (await call(bo.s, "table:create", { gameId: "joker" })).tableId;
    await ok(call(cy.s, "table:sit", { tableId: t2 }));
    const denied = { ok: false, error: "Only the host can do that." };
    // Cy only plays there; Bo hosts it; Ann hosts the room and may manage any table.
    expect(await call(cy.s, "table:addBot", {})).toEqual(denied);
    await ok(call(bo.s, "table:addBot", {}));
    await ok(call(ann.s, "table:addBot", { tableId: t2 }));
    // A table host has no say over the room or other tables.
    expect(await call(bo.s, "room:kick", { playerId: cres.playerId })).toEqual(denied);
    expect(await call(bo.s, "table:close", { tableId: ann.t.id })).toEqual(denied);
    // Taking someone off the table leaves them in the room.
    await ok(call(bo.s, "table:remove", { playerId: cres.playerId }));
    await waitFor(() => ann.member(cres.playerId)?.playing === null);
    await ok(call(ann.s, "table:close", { tableId: t2 }));
    await waitFor(() => bo.room!.tables.length === 1 && bo.room!.members.every((m) => m.at !== t2));
  });

  it("calls idle people over, at most every few seconds", async () => {
    const { c: ann, res } = await createRoom("Ann");
    expect((await call(ann.s, "table:call", { tableId: ann.t.id })).ok).toBe(false);
    const { c: bo } = await joinRoom(res.code, "Bo");
    await ok(call(bo.s, "table:stand"));
    await ok(call(ann.s, "table:call", { tableId: ann.t.id }));
    await waitFor(() => bo.nudges.length === 1);
    expect(bo.nudges[0]).toMatchObject({ kind: "call", tableId: ann.t.id, text: "Ann is calling everyone to Table 1." });
    expect((await call(ann.s, "table:call", { tableId: ann.t.id })).error).toMatch(/moment/);
  });
});

describe("watching", () => {
  it("never shows a watcher hidden cards, in any game", async () => {
    timing.firstHand = 10;
    turnTiming.dealing = 10;
    for (const gameId of ["holdem", "bluff", "joker"] as const) {
      const { c: ann, res } = await createRoom("Ann", { turnSeconds: 0 }, gameId);
      const { c: bo } = await joinRoom(res.code, "Bo");
      const { c: eve } = await joinRoom(res.code, "Eve");
      await ok(call(eve.s, "table:stand"));
      await ok(call(ann.s, "table:start", {}));
      await waitFor(() => ((eve.game as any)?.turnId ?? eve.game?.hand?.toActId) && ann.game && bo.game, 3000, `${gameId} running`);
      const seen = JSON.stringify(eve.games);
      const hands = [ann, bo].flatMap((c) => (gameId === "holdem" ? c.game!.hand!.you!.cards : (c.game as unknown as BluffView | JokerView).you!.hand) as string[]);
      if (gameId === "holdem") for (const card of hands) expect(seen).not.toContain(`"${card}"`);
      for (const v of eve.games as any[]) expect(v.hand ? v.hand.you : v.you ?? null).toBeNull();
      if (gameId !== "holdem") expect(seen).not.toContain('"hand":[');
    }
  });

  it("refuses every move and command from someone without a seat", async () => {
    timing.firstHand = 10;
    turnTiming.dealing = 10;
    for (const gameId of ["holdem", "bluff", "joker"] as const) {
      const { c: ann, res } = await createRoom("Ann", {}, gameId);
      await joinRoom(res.code, "Bo");
      const { c: eve } = await joinRoom(res.code, "Eve");
      await ok(call(eve.s, "table:stand"));
      await ok(call(ann.s, "table:start", {}));
      const no = { ok: false, error: "You're not sitting at a table." };
      for (const type of ["deal", "pause", "resume", "rebuy", "show", "sit-in", "adjust-chips"]) expect(await call(eve.s, "game:command", { type })).toEqual(no);
      expect(await call(eve.s, "game:action", { type: "fold" })).toEqual(no);
    }
  });

  it("sends each person only the table on their screen, and turn news from the others", async () => {
    timing.firstHand = 10;
    const { c: ann, res } = await createRoom("Ann", { turnSeconds: 0 });
    const { c: bo } = await joinRoom(res.code, "Bo");
    const { c: cy } = await joinRoom(res.code, "Cy");
    const t1 = ann.t.id;
    const t2 = (await call(cy.s, "table:create", { gameId: "bluff" })).tableId;
    await ok(call(ann.s, "table:start", {}));
    await waitFor(() => ann.game?.hand && bo.game?.hand);
    expect(cy.game).toBeNull();
    expect(cy.lives.some((l) => l.tableId === t1 && l.live?.turnId)).toBe(true);
    expect(JSON.stringify(cy.lives)).not.toMatch(/"hole"|"you"/);

    // Ann peeks at Table 2: her seat and turn stay hers.
    await ok(call(ann.s, "table:view", { tableId: t2 }));
    await waitFor(() => ann.member(res.playerId)?.at === t2);
    expect(ann.member(res.playerId)!.playing).toBe(t1);
    const before = ann.games.length;
    const actor = bo.game!.hand!.toActId === res.playerId ? ann : bo;
    await ok(call(actor.s, "game:action", { type: "call" }));
    await settle();
    expect(ann.games.length).toBe(before);
    await ok(call(ann.s, "table:view", { tableId: t1 }));
    await waitFor(() => ann.games.length > before && ann.gameTable === t1);
  });
});

describe("kept chips", () => {
  const start = async (settings: object = {}) => {
    timing.firstHand = 60_000; // stay before the first hand
    const { c: ann, res } = await createRoom("Ann", { startingStack: 1000, allowRebuy: false, autoDealSeconds: 0, ...settings }, "holdem", "device-ann-0001");
    const { c: bo, res: bres } = await joinRoom(res.code, "Bo", undefined, "device-bob-0001");
    await joinRoom(res.code, "Cy");
    await ok(call(ann.s, "table:start", {}));
    await waitFor(() => ann.game && bo.game);
    const set = (amount: number, target: string) => ok(call(ann.s, "game:command", { type: "adjust-chips", target, mode: "set", amount }));
    return { ann, bo, id: bres.playerId as string, code: res.code, t1: ann.t.id, set };
  };

  it("a busted player can play elsewhere but comes back busted, not with fresh chips", async () => {
    const { ann, bo, id, t1, set } = await start();
    await set(0, id);
    await ok(call(bo.s, "table:create", { gameId: "bluff" }));
    await waitFor(() => ann.table(t1)!.kept.includes(id) && ann.room!.tables.length === 2);
    await ok(call(bo.s, "table:sit", { tableId: t1 }));
    await waitFor(() => ann.game!.status[id] === "busted");
    expect(ann.game!.stacks[id]).toBe(0);
  });

  it("resetting everyone refills kept seats and asks their owners back", async () => {
    const { bo, id, t1, set } = await start();
    await set(0, id);
    await ok(call(bo.s, "table:create", { gameId: "joker" }));
    await set(5000, "all");
    await waitFor(() => bo.nudges.length === 1);
    expect(bo.nudges[0]).toMatchObject({ kind: "chips", tableId: t1 });
    await ok(call(bo.s, "table:sit", { tableId: t1 }));
    await waitFor(() => bo.game?.stacks?.[id] === 5000);
  });

  it("leaving the room and coming back in the same browser doesn't reset a stack either", async () => {
    const { ann, bo, id, code, set } = await start();
    await set(300, id);
    bo.s.emit("room:leave");
    await waitFor(() => !ann.member(id));
    await ok(call(ann.s, "room:lock", { locked: true })); // left on their own: no need to knock
    const again = await connect();
    const back = await call(again.s, "room:join", { code, name: "Bo", device: "device-bob-0001" });
    expect(back).toMatchObject({ ok: true, playerId: id });
    await waitFor(() => ann.game!.stacks[id] === 300);
  });

  it("keeps what's behind when someone leaves mid-hand, and never creates chips", async () => {
    const { ann, bo, id, t1 } = await start({ turnSeconds: 0 });
    timing.advance = 5;
    await ok(call(ann.s, "table:end", {}));
    timing.firstHand = 10;
    await ok(call(ann.s, "table:start", {}));
    await waitFor(() => ann.game?.hand?.street === "preflop");
    const staked = ann.game!.hand!.players.find((p) => p.id === id)!.committed;
    await ok(call(bo.s, "table:stand"));
    await ok(call(bo.s, "table:sit", { tableId: t1 }));
    await waitFor(() => ann.game!.stacks[id] !== undefined);
    expect(ann.game!.hand!.players.find((p) => p.id === id)!.folded).toBe(true);
    expect(ann.game!.stacks[id]).toBe(1000 - staked);
  });
});
