import { describe, expect, it } from "vitest";
import type { HandResult } from "../../../../shared/holdem/types";
import { potLabel, summarizeResult } from "./results";

describe("potLabel", () => {
  it("labels single and multiple pots clearly", () => {
    expect(potLabel(0, 1)).toBe("Pot");
    expect(potLabel(0, 2)).toBe("Main");
    expect(potLabel(1, 2)).toBe("Side 1");
    expect(potLabel(2, 3)).toBe("Side 2");
  });
});

describe("summarizeResult", () => {
  it("recognizes a single winner", () => {
    const r: HandResult = {
      uncontested: false,
      pots: [{ amount: 100, eligible: ["a", "b"] }],
      winners: [{ id: "a", amount: 100, potIndex: 0, handName: "Two Pair", best: null }],
      shown: {},
      handNames: { a: "Two Pair", b: "King high" },
    };
    const s = summarizeResult(r);
    expect(s.swept).toBe(true);
    expect(s.split).toBe(false);
    expect(s.sidePotSplit).toBe(false);
    expect(s.splitPotIndices.size).toBe(0);
  });

  it("recognizes a true split pot", () => {
    const r: HandResult = {
      uncontested: false,
      pots: [{ amount: 100, eligible: ["a", "b"] }],
      winners: [
        { id: "a", amount: 50, potIndex: 0, handName: "Flush", best: null },
        { id: "b", amount: 50, potIndex: 0, handName: "Flush", best: null },
      ],
      shown: {},
      handNames: { a: "Flush", b: "Flush" },
    };
    const s = summarizeResult(r);
    expect(s.swept).toBe(false);
    expect(s.split).toBe(true);
    expect(s.sidePotSplit).toBe(false);
    expect([...s.splitPotIndices]).toEqual([0]);
  });

  it("does not mark separate main and side pot winners as a split", () => {
    const r: HandResult = {
      uncontested: false,
      pots: [
        { amount: 150, eligible: ["a", "b"] },
        { amount: 200, eligible: ["b"] },
      ],
      winners: [
        { id: "a", amount: 150, potIndex: 0, handName: "Two Pair", best: null },
        { id: "b", amount: 200, potIndex: 1, handName: null, best: null },
      ],
      shown: {},
      handNames: { a: "Two Pair", b: "King high" },
    };
    const s = summarizeResult(r);
    expect(s.swept).toBe(false);
    expect(s.split).toBe(false);
    expect(s.sidePotSplit).toBe(true);
    expect(s.splitPotIndices.size).toBe(0);
    expect(s.pots.map((p) => ({ label: p.label, uncontested: p.uncontested, split: p.split }))).toEqual([
      { label: "Main", uncontested: false, split: false },
      { label: "Side 1", uncontested: true, split: false },
    ]);
  });

  it("tracks a tie inside the main pot alongside a separate side pot winner", () => {
    const r: HandResult = {
      uncontested: false,
      pots: [
        { amount: 200, eligible: ["a", "b", "c"] },
        { amount: 300, eligible: ["b", "c"] },
      ],
      winners: [
        { id: "a", amount: 100, potIndex: 0, handName: "Two Pair", best: null },
        { id: "c", amount: 100, potIndex: 0, handName: "Two Pair", best: null },
        { id: "b", amount: 300, potIndex: 1, handName: "King high", best: null },
      ],
      shown: {},
      handNames: { a: "Two Pair", b: "King high", c: "Two Pair" },
    };
    const s = summarizeResult(r);
    expect(s.sidePotSplit).toBe(true);
    expect(s.split).toBe(false);
    expect([...s.splitPotIndices]).toEqual([0]);
    expect(s.pots[0].split).toBe(true);
    expect(s.pots[1].split).toBe(false);
  });

  it("treats sweeping both main and side pots as a sweep", () => {
    const r: HandResult = {
      uncontested: false,
      pots: [
        { amount: 150, eligible: ["a", "b", "c"] },
        { amount: 200, eligible: ["a", "b"] },
      ],
      winners: [
        { id: "a", amount: 150, potIndex: 0, handName: "Straight", best: null },
        { id: "a", amount: 200, potIndex: 1, handName: "Straight", best: null },
      ],
      shown: {},
      handNames: { a: "Straight", b: "Pair of Aces", c: "King high" },
    };
    const s = summarizeResult(r);
    expect(s.swept).toBe(true);
    expect(s.split).toBe(false);
    expect(s.sidePotSplit).toBe(false);
    expect(s.totals).toEqual([["a", 350]]);
  });
});
