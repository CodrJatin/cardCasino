import { describe, expect, it } from "vitest";
import type { HoldemView } from "../../shared/holdem/types";
import { timing } from "../games/holdem/module";
import { call, createRoom, fastBots, joinRoom, useServer, waitFor, type TestClient } from "./harness";

useServer();

describe("holdem integration", () => {
  it("plays a full hand with 3 players, conserving chips and hiding hole cards", async () => {
    Object.assign(timing, { firstHand: 20, advance: 10, runout: 10 });
    const stack = 1000;
    const { c: a, res } = await createRoom("Ann", { startingStack: stack, bigBlind: 20, turnSeconds: 0 });
    const { c: b } = await joinRoom(res.code, "Ben");
    const { c: c } = await joinRoom(res.code, "Cy");
    const players = [a, b, c];
    await waitFor(() => a.t.players.length === 3);
    const ids = new Map(players.map((p) => [p, p.t.players.find((x) => x.name === nameOf(p))!.id]));
    function nameOf(p: TestClient) {
      return p === a ? "Ann" : p === b ? "Ben" : "Cy";
    }

    // Each bot checks or calls whenever it is to act.
    for (const p of players) {
      let lastKey = "";
      p.s.on("game:state", ({ view: raw }) => {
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

    expect((await call(a.s, "table:start", {})).ok).toBe(true);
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
    // No rebuys: a broke bot buying in again would add chips between our counts.
    const { c: host, res } = await createRoom("Ann", { startingStack: stack, bigBlind: 20, turnSeconds: 0, allowRebuy: false });
    fastBots(res.code);
    for (let i = 0; i < 3; i++) expect((await call(host.s, "table:addBot", {})).ok).toBe(true);
    await waitFor(() => host.t.players.length === 4);
    expect(host.t.players.filter((p) => p.bot).length).toBe(3);

    // The host folds or checks; bots decide themselves.
    host.s.on("game:state", ({ view: raw }) => {
      const v = raw as HoldemView;
      const legal = v.hand?.you?.legal;
      if (v.phase === "hand" && v.hand?.toActId === res.playerId && legal) host.s.emit("game:action", legal.canCheck ? { type: "check" } : { type: "fold" }, () => {});
    });

    expect((await call(host.s, "table:start", {})).ok).toBe(true);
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
