import { describe, expect, it } from "vitest";
import type { Card } from "./cards";
import { compareScores, evaluate } from "./evaluator";

const h = (s: string) => s.split(" ") as Card[];
const cmp = (a: string, b: string) => compareScores(evaluate(h(a)).score, evaluate(h(b)).score);

describe("evaluate categories", () => {
  it("royal flush", () => {
    const v = evaluate(h("As Ks Qs Js Ts 2d 3c"));
    expect(v.category).toBe(9);
    expect(v.name).toBe("Royal Flush");
    expect(v.key).toHaveLength(5);
  });
  it("straight flush and steel wheel", () => {
    const v = evaluate(h("9h 8h 7h 6h 5h Ah Kd"));
    expect(v.category).toBe(8);
    expect(v.name).toBe("Straight Flush");
    expect(v.score).toEqual([8, 9]);
    const w = evaluate(h("Ad 2d 3d 4d 5d Kc Kh"));
    expect(w.category).toBe(8);
    expect(w.score).toEqual([8, 5]);
    expect(w.detail).toBe("Five high.");
    expect(w.best[4]).toBe("Ad");
  });
  it("four of a kind with kicker", () => {
    const v = evaluate(h("Kc Kd Kh Ks 7c 2d 3d"));
    expect(v.name).toBe("Four Kings");
    expect(v.score).toEqual([7, 13, 7]);
    expect(v.detail).toBe("Seven kicker.");
    expect(v.key).toHaveLength(4);
    expect(cmp("Kc Kd Kh Ks 7c", "Kc Kd Kh Ks 6c")).toBeGreaterThan(0);
  });
  it("full house", () => {
    const v = evaluate(h("Kc Kd Kh 5s 5c 2d 9d"));
    expect(v.name).toBe("Full House");
    expect(v.detail).toBe("Kings full of Fives.");
    expect(v.key).toHaveLength(5);
    // two trips: best full house uses higher trips
    expect(evaluate(h("6c 6d 6h 5s 5c 5d 2h")).detail).toBe("Sixes full of Fives.");
  });
  it("flush beats straight; flush kickers", () => {
    const f = evaluate(h("Ah Jh 9h 6h 3h 2c Kd"));
    expect(f.name).toBe("Flush");
    expect(f.detail).toBe("Ace high.");
    expect(cmp("Ah Jh 9h 6h 3h", "Td 9c 8s 7h 6d")).toBeGreaterThan(0);
    expect(cmp("Ah Jh 9h 6h 4h", "As Js 9s 6s 3s")).toBeGreaterThan(0);
  });
  it("straight and wheel", () => {
    const s = evaluate(h("Td 9c 8s 7h 6d 2c 2d"));
    expect(s.name).toBe("Straight");
    expect(s.detail).toBe("Ten high.");
    const w = evaluate(h("Ad 2c 3s 4h 5d Kc Qd"));
    expect(w.category).toBe(4);
    expect(w.score).toEqual([4, 5]);
    expect(cmp("2c 3s 4h 5d 6d", "Ad 2c 3s 4h 5d")).toBeGreaterThan(0);
    expect(evaluate(h("Qc Kd Ah 2s 3c")).category).toBe(0); // no wrap
  });
  it("three of a kind with kickers", () => {
    const v = evaluate(h("Jc Jd Jh Ks 9c 2d 3d"));
    expect(v.name).toBe("Three Jacks");
    expect(v.detail).toBe("Kickers: King, Nine.");
    expect(v.key).toHaveLength(3);
  });
  it("two pair with kicker, best two of three pairs", () => {
    const v = evaluate(h("Ac Ad 7h 7s Kc 2d 2h"));
    expect(v.name).toBe("Two Pair");
    expect(v.detail).toBe("Aces and Sevens. King kicker.");
    expect(v.score).toEqual([2, 14, 7, 13]);
    expect(v.key).toHaveLength(4);
  });
  it("one pair with kickers", () => {
    const v = evaluate(h("Ac Ad Kh 9s 4c 3d 2h"));
    expect(v.name).toBe("Pair of Aces");
    expect(v.detail).toBe("Kickers: King, Nine, Four.");
    expect(v.score).toEqual([1, 14, 13, 9, 4]);
    expect(cmp("Ac Ad Kh 9s 4c", "Ah As Kc 9d 3c")).toBeGreaterThan(0);
    expect(evaluate(h("6c 6d Kh 9s 4c")).name).toBe("Pair of Sixes");
    expect(evaluate(h("2c 2d Kh 9s 4c")).name).toBe("Pair of Twos");
  });
  it("high card", () => {
    const v = evaluate(h("Ac Jd 8h 5s 2c"));
    expect(v.name).toBe("Ace high");
    expect(v.key).toEqual(["Ac"]);
    expect(v.score).toEqual([0, 14, 11, 8, 5, 2]);
  });
  it("category ordering", () => {
    const hands = [
      "Ac Jd 8h 5s 2c", "Ac Ad 8h 5s 2c", "Ac Ad 8h 8s 2c", "Ac Ad Ah 5s 2c", "Td 9c 8s 7h 6d",
      "Ah Jh 9h 6h 3h", "Kc Kd Kh 5s 5c", "Kc Kd Kh Ks 7c", "9h 8h 7h 6h 5h", "As Ks Qs Js Ts",
    ];
    for (let i = 1; i < hands.length; i++) expect(cmp(hands[i], hands[i - 1])).toBeGreaterThan(0);
  });
  it("suits never break ties; board plays splits", () => {
    expect(cmp("Ac Kd Qh Js 9c", "Ad Kh Qs Jc 9d")).toBe(0);
    const board = "Ts Js Qd Kc Ah";
    expect(cmp(`2c 3d ${board}`, `4h 5s ${board}`)).toBe(0);
  });
  it("seven-card kicker picks best remaining", () => {
    // A-K vs A-Q on an ace-high board
    expect(cmp("Ac Kd As 8h 6c 4d 2s", "Ah Qd As 8h 6c 4d 2s")).toBeGreaterThan(0);
    // both play the board's kickers -> tie
    expect(cmp("Ac 3d As Kh Qc Jd 2s", "Ah 4d As Kh Qc Jd 2s")).toBe(0);
  });
});

describe("evaluate with fewer than 5 cards", () => {
  it("pocket pair", () => {
    const v = evaluate(h("Qc Qd"));
    expect(v.name).toBe("Pair of Queens");
    expect(v.category).toBe(1);
    expect(v.detail).toBe("A pocket pair — a strong start.");
  });
  it("high card suited / offsuit", () => {
    expect(evaluate(h("Ah Kh"))).toMatchObject({ name: "Ace high", detail: "Suited — flushes are possible.", category: 0 });
    expect(evaluate(h("Ah Kd")).detail).toBe("No pair yet. Wait for the flop.");
  });
  it("3-4 cards detect made hands by rank", () => {
    expect(evaluate(h("Qc Qd Qh")).name).toBe("Three Queens");
    expect(evaluate(h("Qc Qd 5h 5c")).name).toBe("Two Pair");
    expect(evaluate(h("Qc Qd Qh Qs")).name).toBe("Four Queens");
    expect(evaluate(h("Qc Qd 5h")).name).toBe("Pair of Queens");
    expect(evaluate(h("2h 3h 4h 5h")).category).toBe(0);
  });
});
