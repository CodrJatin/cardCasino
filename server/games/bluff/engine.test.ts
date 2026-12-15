import { describe, expect, it } from "vitest";
import { rankOf, type Card } from "../../../shared/cards";
import * as e from "./engine";

/** Deterministic rng for reproducible fuzzing. */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

const total = (s: e.BluffState, burned: number) => Object.values(s.hands).reduce((n, h) => n + h.length, 0) + s.pile.reduce((n, p) => n + p.cards.length, 0) + burned;

describe("bluff engine", () => {
  it("deals every card", () => {
    const s = e.deal({ players: ["a", "b", "c"], gameNo: 1, decks: 1, rng: rng(1) });
    expect(Object.values(s.hands).map((h) => h.length).sort()).toEqual([17, 17, 18]);
    expect(s.turnId).toBe("a");
    expect(e.legal(s, "a").mustLead).toBe(true);
  });

  it("a caught lie gives the pile to the liar; a true claim gives it to the caller", () => {
    const s = e.deal({ players: ["a", "b"], gameNo: 1, decks: 1, rng: rng(2) });
    const a = s.hands.a;
    const card = a[0];
    const other = a.find((c) => rankOf(c) !== rankOf(card))!;
    // a lies: plays `other` claiming card's rank
    e.apply(s, "a", { type: "play", cards: [other], rank: rankOf(card) });
    const aBefore = s.hands.a.length;
    e.apply(s, "b", { type: "call" });
    expect(s.hands.a.length).toBe(aBefore + 1);
    expect(s.reveal?.truthful).toBe(false);
    expect(s.turnId).toBe("b"); // caller leads

    const b = s.hands.b[0];
    e.apply(s, "b", { type: "play", cards: [b], rank: rankOf(b) });
    const aCount = s.hands.a.length;
    e.apply(s, "a", { type: "call" });
    expect(s.reveal?.truthful).toBe(true);
    expect(s.hands.a.length).toBe(aCount + 1);
    expect(s.turnId).toBe("b");
  });

  it("everyone passing sets the pile aside and the last player leads", () => {
    const s = e.deal({ players: ["a", "b", "c"], gameNo: 1, decks: 1, rng: rng(3) });
    const c = s.hands.a[0];
    e.apply(s, "a", { type: "play", cards: [c], rank: rankOf(c) });
    e.apply(s, "b", { type: "pass" });
    e.apply(s, "c", { type: "pass" });
    expect(s.pile).toEqual([]);
    expect(s.claim).toBeNull();
    expect(s.turnId).toBe("a");
    expect(s.log.at(-1)?.kind).toBe("burn");
  });

  it("random play always ends, conserves cards and never shows other hands", () => {
    for (let g = 0; g < 200; g++) {
      const r = rng(g + 10);
      const n = 2 + (g % 7);
      const players = Array.from({ length: n }, (_, i) => `p${i}`);
      const decks = n > 6 ? 2 : 1;
      const s = e.deal({ players, gameNo: 1 + (g % 5), decks, rng: r });
      let burned = 0;
      let steps = 0;
      while (!s.winnerId && steps++ < 20000) {
        const id = s.turnId!;
        const L = e.legal(s, id);
        const hand = s.hands[id];
        const roll = r();
        if (g % 13 === 0 && roll < 0.01) {
          e.removePlayer(s, players.find((p) => s.order.includes(p) && p !== id) ?? id);
          continue;
        }
        if (L.canCall && roll < 0.25) e.apply(s, id, { type: "call" });
        else if (L.canPass && roll < 0.5) {
          const before = s.pile.reduce((a, p) => a + p.cards.length, 0);
          e.apply(s, id, { type: "pass" });
          if (s.log.at(-1)?.kind === "burn") burned += before;
        } else {
          const k = 1 + Math.floor(r() * Math.min(L.maxCards, hand.length));
          const cards = hand.slice(0, k) as Card[];
          e.apply(s, id, { type: "play", cards, rank: L.mustLead ? rankOf(cards[0]) : undefined });
        }
        if (!s.winnerId && g % 13 !== 0) expect(total(s, burned)).toBe(52 * decks);
        const v = e.view(s, players[0]);
        if (v.you) expect(v.you.hand).toEqual(s.hands[players[0]]);
        expect(JSON.stringify(v.players)).not.toMatch(/"hand"/);
      }
      expect(s.winnerId).not.toBeNull();
    }
  });
});
