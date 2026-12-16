import { describe, expect, it } from "vitest";
import { isJoker, rankOf, type Card } from "../../../shared/cards";
import * as e from "./engine";

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

describe("joker engine", () => {
  it("throws away opening pairs and leaves no pairs in any hand", () => {
    const s = e.deal({ players: ["a", "b", "c", "d"], gameNo: 1, rng: rng(5) });
    for (const h of Object.values(s.hands)) {
      const ranks = h.filter((c) => !isJoker(c)).map((c) => rankOf(c as Card));
      expect(new Set(ranks).size).toBe(ranks.length);
    }
    const held = Object.values(s.hands).reduce((n, h) => n + h.length, 0);
    expect(held + s.discards.length * 2).toBe(53);
  });

  it("random games always end with the joker holder losing", () => {
    for (let g = 0; g < 300; g++) {
      const r = rng(g + 1);
      const n = 2 + (g % 8);
      const players = Array.from({ length: n }, (_, i) => `p${i}`);
      const s = e.deal({ players, gameNo: 1 + (g % 4), rng: r });
      let steps = 0;
      while (s.turnId && steps++ < 5000) {
        if (g % 17 === 0 && r() < 0.01) {
          e.removePlayer(s, s.order[Math.floor(r() * s.order.length)]);
          continue;
        }
        const id = s.turnId;
        if (r() < 0.1) e.apply(s, id, { type: "shuffle" }, r, steps * 2000);
        e.apply(s, id, e.timeoutAction(s, id, r), r);
        const held = Object.values(s.hands).reduce((a, h) => a + h.length, 0);
        if (g % 17 !== 0) expect(held + s.discards.length * 2).toBe(53);
        // Only the two players involved learn which card moved.
        const d = s.lastDraw!;
        const outsider = s.order.find((p) => p !== d.playerId && p !== d.fromId);
        if (outsider && !d.paired) expect(e.view(s, outsider).lastDraw!.card).toBeNull();
      }
      expect(s.turnId).toBeNull();
      if (s.loserId) expect(s.hands[s.loserId].some(isJoker)).toBe(true);
      expect(s.safe.length).toBe(s.order.length - (s.loserId ? 1 : 0));
    }
  });

  it("rate-limits shuffles: a cooldown, and a cap between draws", () => {
    const s = e.deal({ players: ["a", "b", "c"], gameNo: 1, rng: rng(9) });
    const r = rng(3);
    const id = s.order.find((p) => s.hands[p].length > 1 && p !== s.turnId)!;
    const shuffle = (now: number) => e.apply(s, id, { type: "shuffle" }, r, now);
    shuffle(0);
    expect(() => shuffle(1000)).toThrow("You just shuffled.");
    shuffle(1600);
    shuffle(3200);
    expect(() => shuffle(10_000)).toThrow(/enough shuffling/);
    expect(s.log.filter((x) => x.kind === "shuffle")).toHaveLength(3);
    // Any draw resets the count.
    const t = s.turnId!;
    e.apply(s, t, e.timeoutAction(s, t, r), r, 10_000);
    if (s.turnId && s.hands[id].length > 1) {
      shuffle(10_500);
      expect(() => shuffle(11_000)).toThrow("You just shuffled.");
    }
  });
});
