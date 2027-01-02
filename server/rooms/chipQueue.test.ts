import { describe, expect, it } from "vitest";
import type { ChipChange } from "../../shared/holdem/types";
import { timing } from "../games/holdem/module";
import { call, createRoom, joinRoom, useServer, waitFor, type TestClient } from "./harness";

useServer();

/** Three seated players in the middle of hand 1, auto-deal off. */
async function midHand() {
  Object.assign(timing, { firstHand: 20, advance: 10, runout: 10 });
  const { c: ann, res } = await createRoom("Ann", { startingStack: 1000, bigBlind: 20, turnSeconds: 0, autoDealSeconds: 0 });
  const { c: ben, res: bres } = await joinRoom(res.code, "Ben");
  const { c: cy, res: cres } = await joinRoom(res.code, "Cy");
  await waitFor(() => ann.t.players.length === 3);
  expect((await call(ann.s, "table:start", {})).ok).toBe(true);
  const all = [ann, ben, cy];
  await waitFor(() => all.every((p) => p.game?.phase === "hand"));
  const ids = { ann: res.playerId, ben: bres.playerId, cy: cres.playerId };
  const byId = new Map<string, TestClient>([[ids.ann, ann], [ids.ben, ben], [ids.cy, cy]]);
  /** Everyone folds to the last player. */
  const finish = async () => {
    for (let i = 0; i < 2; i++) {
      const actor = byId.get(ann.game!.hand!.toActId!)!;
      const seen = ann.game!.hand!.log.length;
      expect((await call(actor.s, "game:action", { type: "fold" })).ok).toBe(true);
      await waitFor(() => ann.game!.hand!.log.length > seen);
    }
    await waitFor(() => all.every((p) => !p.game || p.game.phase === "between"));
  };
  const save = (c: ChipChange) => call(ann.s, "game:command", { type: "adjust-chips", ...c });
  return { ann, ben, cy, ids, finish, save };
}

describe("chip changes during a hand", () => {
  it("waits for the hand to end, then applies everyone's change before personal ones", async () => {
    const { ann, ben, ids, finish, save } = await midHand();
    const during = { ...ann.game!.stacks };
    expect((await save({ target: ids.ben, mode: "set", amount: 5000 })).ok).toBe(true);
    expect((await save({ target: "all", mode: "add", amount: 300 })).ok).toBe(true);
    await waitFor(() => ann.game!.chipQueue.length === 2);
    expect(ann.game!.chipQueue.map((c) => c.target)).toEqual(["all", ids.ben]);
    expect(ann.game!.stacks).toEqual(during);
    expect(ann.chat.some((m) => m.text.includes("chips"))).toBe(false);
    expect(ben.games.every((g) => g.chipQueue.length === 0)).toBe(true);

    await finish();
    expect(ann.game!.stacks[ids.ben]).toBe(5000);
    // Ann and Cy share what's left of 3 x 1000 plus or minus the blinds Ben won or lost, and 300 each.
    for (const id of [ids.ann, ids.cy]) expect(Math.abs(ann.game!.stacks[id] - 1300)).toBeLessThanOrEqual(30);
    expect(ann.game!.chipQueue).toEqual([]);
    expect(ann.chat.filter((m) => m.text.includes("chips")).map((m) => m.text)).toEqual(["Ann gave 300 chips to everyone.", "Ann set Ben's chips to 5,000."]);
  });

  it("replaces a saved change for the same person, and lets the host cancel", async () => {
    const { ann, ids, finish, save } = await midHand();
    await save({ target: ids.ben, mode: "add", amount: 500 });
    await save({ target: ids.ben, mode: "add", amount: 700 });
    await save({ target: ids.cy, mode: "deduct", amount: 100 });
    await waitFor(() => ann.game!.chipQueue.length === 2);
    expect(ann.game!.chipQueue[0]).toEqual({ target: ids.ben, mode: "add", amount: 700 });
    expect((await call(ann.s, "game:command", { type: "cancel-chips", target: ids.ben })).ok).toBe(true);
    await waitFor(() => ann.game!.chipQueue.length === 1);
    expect((await call(ann.s, "game:command", { type: "cancel-chips" })).ok).toBe(true);
    await waitFor(() => ann.game!.chipQueue.length === 0);
    await finish();
    expect(Object.values(ann.game!.stacks).reduce((a, b) => a + b, 0)).toBe(3000);
  });

  it("checks the sender and the change when saving, not only when applying", async () => {
    const { ann, ben, ids, save } = await midHand();
    expect((await call(ben.s, "game:command", { type: "adjust-chips", target: "all", mode: "add", amount: 500 })).ok).toBe(false);
    expect((await call(ben.s, "game:command", { type: "cancel-chips" })).ok).toBe(false);
    expect((await save({ target: "nobody", mode: "add", amount: 500 })).ok).toBe(false);
    expect((await save({ target: ids.ben, mode: "add", amount: 0 })).ok).toBe(false);
    expect((await save({ target: ids.ben, mode: "set", amount: 2_000_000 })).ok).toBe(false);
    expect(ann.game!.chipQueue).toEqual([]);
  });

  it("drops a saved change when that player leaves the room", async () => {
    const { ann, cy, ids, save } = await midHand();
    await save({ target: ids.cy, mode: "add", amount: 500 });
    await waitFor(() => ann.game!.chipQueue.length === 1);
    cy.s.emit("room:leave");
    await waitFor(() => ann.game!.chipQueue.length === 0);
  });
});
