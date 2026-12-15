import { describe, expect, it } from "vitest";
import { layoutHand, splitRows } from "./layout";
import { asClaim, countOf } from "./format";

const hand = (n: number) => Array.from({ length: n }, (_, i) => "23456789TJQKA"[Math.floor(i / 4) % 13]);

describe("bluff hand layout", () => {
  it("keeps a small hand on one row, centred", () => {
    const l = layoutHand(hand(5), 800, 76);
    expect(l.rows).toBe(1);
    expect(l.scroll).toBe(false);
    expect(l.slots[0].x).toBeGreaterThan(0);
  });

  it("splits 26 cards into tiers on a 375px phone without overflowing", () => {
    const l = layoutHand(hand(26), 351, 54);
    expect(l.rows).toBe(2);
    expect(l.scroll).toBe(false);
    for (const s of l.slots) expect(s.x + 54).toBeLessThanOrEqual(351);
  });

  it("scrolls only as a last resort", () => {
    const l = layoutHand(hand(60), 351, 54);
    expect(l.rows).toBe(3);
    expect(l.scroll).toBe(true);
  });

  it("breaks rows on rank changes when close", () => {
    const r = ["2", "2", "3", "3", "3", "4", "4", "5"];
    const rows = splitRows(r, 2);
    expect(rows).toEqual([[0, 5], [5, 8]]);
  });

  it("words claims", () => {
    expect(countOf(1, "K")).toBe("1 King");
    expect(asClaim(3, "6")).toBe("as Sixes");
    expect(asClaim(1, "A")).toBe("as an Ace");
  });
});
