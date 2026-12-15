import { describe, expect, it } from "vitest";
import type { Card } from "../../../../shared/cards";
import { coachTip, findDraws, startingHandClass } from "./coach";
import type { CoachInput } from "./coach";

const c = (s: string) => s.split(" ") as Card[];
const inp = (hole: string, board: string, o: Partial<CoachInput> = {}): CoachInput => ({
  hole: c(hole),
  board: board ? c(board) : [],
  street: board.split(" ").filter(Boolean).length === 0 ? "preflop" : board.split(" ").length === 3 ? "flop" : board.split(" ").length === 4 ? "turn" : "river",
  toCall: 0,
  pot: 100,
  bigBlind: 10,
  playersInHand: 3,
  ...o,
});

describe("startingHandClass", () => {
  it("premium", () => {
    expect(startingHandClass(c("As Ad"))).toBe("premium");
    expect(startingHandClass(c("Qh Qc"))).toBe("premium");
    expect(startingHandClass(c("Ah Kd"))).toBe("premium");
    expect(startingHandClass(c("Ks As"))).toBe("premium");
  });
  it("strong", () => {
    expect(startingHandClass(c("Jh Jc"))).toBe("strong");
    expect(startingHandClass(c("Td Th"))).toBe("strong");
    expect(startingHandClass(c("Ah Qd"))).toBe("strong");
    expect(startingHandClass(c("Ah Js"))).toBe("playable"); // AJo
    expect(startingHandClass(c("Ah Jh"))).toBe("strong");
    expect(startingHandClass(c("Kh Qh"))).toBe("strong");
  });
  it("playable", () => {
    expect(startingHandClass(c("2h 2c"))).toBe("playable");
    expect(startingHandClass(c("9h 9c"))).toBe("playable");
    expect(startingHandClass(c("Ah 5h"))).toBe("playable");
    expect(startingHandClass(c("5h 4h"))).toBe("playable");
    expect(startingHandClass(c("Kh Jd"))).toBe("playable");
    expect(startingHandClass(c("Qh Jd"))).toBe("playable");
    expect(startingHandClass(c("Kh Qd"))).toBe("playable");
  });
  it("speculative", () => {
    expect(startingHandClass(c("Th 8h"))).toBe("speculative");
    expect(startingHandClass(c("Kh 6h"))).toBe("speculative");
  });
  it("weak", () => {
    expect(startingHandClass(c("7h 2d"))).toBe("weak");
    expect(startingHandClass(c("9h 3c"))).toBe("weak");
  });
});

describe("findDraws", () => {
  it("flush draw = 9 outs", () => {
    const d = findDraws(c("Ah 9h"), c("2h 7h Kc"));
    expect(d).toMatchObject({ flushDraw: true, openEnded: false, gutshot: false, outs: 9 });
  });
  it("open-ended = 8 outs", () => {
    const d = findDraws(c("8c 7d"), c("6h 5s Kc"));
    expect(d).toMatchObject({ flushDraw: false, openEnded: true, gutshot: false, outs: 8 });
  });
  it("gutshot = 4 outs", () => {
    const d = findDraws(c("8c 7d"), c("5h 4s Kc"));
    expect(d).toMatchObject({ openEnded: false, gutshot: true, outs: 4 });
  });
  it("wheel draw with ace is a gutshot", () => {
    const d = findDraws(c("As 2d"), c("3h 4c Kd"));
    expect(d).toMatchObject({ gutshot: true, openEnded: false, outs: 4 });
  });
  it("broadway draw with ace is one-ended (gutshot)", () => {
    const d = findDraws(c("As Kd"), c("Qh Jc 2d"));
    expect(d).toMatchObject({ gutshot: true, outs: 4 });
  });
  it("combo draw counts outs once (15)", () => {
    const d = findDraws(c("9h 8h"), c("7h 6h Kc"));
    expect(d.flushDraw).toBe(true);
    expect(d.openEnded).toBe(true);
    expect(d.outs).toBe(15);
  });
  it("needs a hole card: board-only flush draw is no draw", () => {
    expect(findDraws(c("Ac 2d"), c("5h 8h Kh Jh")).flushDraw).toBe(false);
  });
  it("made straight has no draws", () => {
    expect(findDraws(c("9c 8d"), c("7h 6s 5c")).outs).toBe(0);
  });
});

describe("coachTip preflop", () => {
  it("premium raises", () => {
    const t = coachTip(inp("As Ah", "", { toCall: 40 }));
    expect(t.tone).toBe("strong");
    expect(t.suggestion).toBe("raise");
  });
  it("playable calls small, folds to big raise", () => {
    expect(coachTip(inp("7h 7c", "", { toCall: 20 })).suggestion).toBe("call");
    expect(coachTip(inp("7h 7c", "", { toCall: 50 })).suggestion).toBe("fold");
  });
  it("speculative only if cheap", () => {
    expect(coachTip(inp("Th 8h", "", { toCall: 10 })).suggestion).toBe("call");
    expect(coachTip(inp("Th 8h", "", { toCall: 30 })).suggestion).toBe("fold");
  });
  it("weak folds, but checks when free", () => {
    expect(coachTip(inp("7h 2d", "", { toCall: 10 })).suggestion).toBe("fold");
    expect(coachTip(inp("7h 2d", "", { toCall: 0 })).suggestion).toBe("check");
  });
});

describe("coachTip postflop made hands", () => {
  it("overpair", () => {
    const t = coachTip(inp("Qh Qd", "9c 5s 2d"));
    expect(t.headline).toBe("Overpair");
    expect(t.tone).toBe("good");
  });
  it("top pair good kicker", () => {
    const t = coachTip(inp("Ah 9d", "9c 5s 2d"));
    expect(t.headline).toBe("Top pair, good kicker");
  });
  it("top pair weak kicker", () => {
    expect(coachTip(inp("9h 3d", "9c 5s 2d")).headline).toBe("Top pair, weak kicker");
  });
  it("middle and bottom pair", () => {
    expect(coachTip(inp("5h Ad", "Kc 5s 2d")).headline).toBe("Middle pair");
    expect(coachTip(inp("2h Ad", "Kc 5s 2d")).headline).toBe("Bottom pair");
  });
  it("pocket pair below the board", () => {
    expect(coachTip(inp("4h 4d", "Kc 9s 7d")).headline).toBe("Pocket pair below board");
  });
  it("board plays a pair", () => {
    const t = coachTip(inp("Ah 3d", "Kc Ks 7d"));
    expect(t.headline).toBe("The board plays");
    expect(t.body).toContain("everyone shares this pair");
    expect(["weak", "neutral"]).toContain(t.tone);
  });
  it("board plays two pair", () => {
    const t = coachTip(inp("Ah 3d", "Kc Ks 7d 7h"));
    expect(t.body).toContain("two pair");
  });
  it("set is strong, straight raises", () => {
    expect(coachTip(inp("8h 8d", "8c Ks 2d")).tone).toBe("strong");
    const t = coachTip(inp("9c 8d", "7h 6s 5c"));
    expect(t.tone).toBe("strong");
    expect(t.suggestion).toBe("raise");
  });
  it("paired board warns about full house when hero has a flush", () => {
    const t = coachTip(inp("Ah 2h", "Kh 9h 9c 5h"));
    expect(t.body).toContain("full house is possible");
  });
  it("flush warning when hero has no flush", () => {
    const t = coachTip(inp("Ac Ad", "Kh 9h 2h"));
    expect(t.body).toContain("flush");
  });
  it("body stays within two sentences", () => {
    const t = coachTip(inp("Ac Ad", "Kh 9h 2h"));
    expect(t.body.split(/[.!?] /).length).toBeLessThanOrEqual(2);
  });
  it("headlines are at most 6 words", () => {
    for (const [h, b] of [["Ah 9d", "9c 5s 2d"], ["9c 8d", "7h 6s 5c"], ["Ah Kh", "Qh Jh 2c"], ["As 2d", "3h 4c Kd"]]) {
      expect(coachTip(inp(h, b)).headline.split(" ").length).toBeLessThanOrEqual(6);
    }
  });
});

describe("coachTip draws and pot odds", () => {
  it("pot odds math", () => {
    const t = coachTip(inp("Ah 9h", "2h 7h Kc", { toCall: 50, pot: 150 }));
    expect(t.potOddsPct).toBe(25);
    expect(coachTip(inp("Ah 9h", "2h 7h Kc", { toCall: 0 })).potOddsPct).toBeUndefined();
  });
  it("flop flush draw: 9 outs, 36%, call is reasonable at 25%", () => {
    const t = coachTip(inp("Ah 9h", "2h 7h Kc", { toCall: 50, pot: 150 }));
    expect(t.outs).toBe(9);
    expect(t.equityPct).toBe(36);
    expect(t.suggestion).toBe("call");
    expect(t.body).toContain("calling is reasonable");
  });
  it("turn uses rule of 2 and can say folding is fine", () => {
    const t = coachTip(inp("8c 7d", "5h 4s Kc 2d", { toCall: 100, pot: 100 }));
    expect(t.outs).toBe(4);
    expect(t.equityPct).toBe(8);
    expect(t.suggestion).toBe("fold");
    expect(t.body).toContain("folding is fine");
  });
  it("free card with a draw suggests check", () => {
    expect(coachTip(inp("8c 7d", "6h 5s Kc", { toCall: 0 })).suggestion).toBe("check");
  });
  it("combo draw equity capped at 100 and outs <= 15", () => {
    const t = coachTip(inp("9h 8h", "7h 6h Kc", { toCall: 20, pot: 100 }));
    expect(t.outs).toBe(15);
    expect(t.equityPct).toBe(60);
  });
  it("river missed draw", () => {
    const t = coachTip(inp("Ah 9h", "2h 7h Kc 3d 4s", { toCall: 30 }));
    expect(t.headline).toBe("Your draw missed");
    expect(t.tone).toBe("weak");
    expect(t.suggestion).toBe("fold");
  });
});
