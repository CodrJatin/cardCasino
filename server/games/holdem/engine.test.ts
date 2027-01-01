import { describe, expect, it } from "vitest";
import type { Card } from "../../../shared/cards";
import { freshDeck } from "../../../shared/cards";
import {
  EngineError, advance, applyAction, forceFold, handView, legalActions, needsAdvance, showHand, startHand, stacksOf, timeoutAction,
  type HandState,
} from "./engine";

const c = (s: string) => s.split(" ") as Card[];

/** Players p<seat> sitting at the given seats with the given stacks. */
function mk(stacks: number[], seats?: number[]) {
  return stacks.map((stack, i) => ({ id: `p${seats ? seats[i] : i}`, seat: seats ? seats[i] : i, stack }));
}

/**
 * Build a deck: holes given per seat (in seat order of `seats`), dealt one at a time from left of the button,
 * then burn/flop/burn/turn/burn/river using unused cards as burns.
 */
function deckFor(seats: number[], buttonSeat: number, holes: string[], board: string): Card[] {
  const sorted = [...seats].sort((a, b) => a - b);
  const order = [...sorted.filter((s) => s > buttonSeat), ...sorted.filter((s) => s <= buttonSeat)];
  const holeBySeat = new Map(seats.map((s, i) => [s, c(holes[i])]));
  const b = c(board);
  const used = new Set<Card>([...holes.flatMap(c), ...b]);
  const spare = freshDeck().filter((x) => !used.has(x));
  const deck: Card[] = [];
  for (let r = 0; r < 2; r++) for (const s of order) deck.push(holeBySeat.get(s)![r]);
  deck.push(spare.pop()!, b[0], b[1], b[2], spare.pop()!, b[3], spare.pop()!, b[4]);
  return deck;
}

function total(s: HandState): number {
  if (s.street === "complete") return s.players.reduce((a, p) => a + p.stack, 0);
  const potSum = s.pots.reduce((a, p) => a + p.amount, 0);
  const committed = s.players.reduce((a, p) => a + p.committed, 0);
  expect(potSum).toBe(committed);
  return s.players.reduce((a, p) => a + p.stack + p.bet + p.committed, 0);
}

function runToEnd(s: HandState): number {
  let n = 0;
  while (needsAdvance(s)) {
    advance(s);
    n++;
  }
  return n;
}

describe("button and blinds", () => {
  it("first hand: button at lowest seat; then moves clockwise with wrap", () => {
    const players = mk([100, 100, 100], [0, 2, 5]);
    expect(startHand({ players, prevButtonSeat: null, handNo: 1, smallBlind: 1, bigBlind: 2 }).buttonSeat).toBe(0);
    const s = startHand({ players, prevButtonSeat: 2, handNo: 2, smallBlind: 1, bigBlind: 2 });
    expect([s.buttonSeat, s.sbSeat, s.bbSeat]).toEqual([5, 0, 2]);
    expect(startHand({ players, prevButtonSeat: 5, handNo: 3, smallBlind: 1, bigBlind: 2 }).buttonSeat).toBe(0);
    expect(startHand({ players, prevButtonSeat: 3, handNo: 3, smallBlind: 1, bigBlind: 2 }).buttonSeat).toBe(5);
  });

  it("short big blind is all-in; currentBet stays at the full big blind", () => {
    const s = startHand({ players: mk([100, 100, 5]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    const bb = s.players[2];
    expect(bb.allIn).toBe(true);
    expect(bb.bet).toBe(5);
    expect(s.currentBet).toBe(20);
    expect(s.toActId).toBe("p0");
    const l = legalActions(s, "p0")!;
    expect(l.callAmount).toBe(20);
    expect(l.minRaiseTo).toBe(40);
  });
});

describe("heads-up", () => {
  it("button posts SB, acts first preflop, BB acts first postflop", () => {
    const s = startHand({ players: mk([1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    expect(s.buttonSeat).toBe(0);
    expect(s.sbSeat).toBe(0);
    expect(s.bbSeat).toBe(1);
    expect(s.players[0].bet).toBe(10);
    expect(s.toActId).toBe("p0");
    applyAction(s, "p0", { type: "call" });
    expect(s.toActId).toBe("p1");
    const l = legalActions(s, "p1")!;
    expect(l.canCheck).toBe(true);
    expect(l.canRaise).toBe(true);
    applyAction(s, "p1", { type: "check" });
    expect(s.toActId).toBeNull();
    expect(needsAdvance(s)).toBe(true);
    advance(s);
    expect(s.street).toBe("flop");
    expect(s.board).toHaveLength(3);
    expect(s.burned).toHaveLength(1);
    expect(s.toActId).toBe("p1");
    expect(s.pots).toEqual([{ amount: 40, eligible: ["p0", "p1"] }]);
    for (const st of ["turn", "river"]) {
      applyAction(s, "p1", { type: "check" });
      applyAction(s, "p0", { type: "check" });
      advance(s);
      expect(s.street).toBe(st);
      expect(s.toActId).toBe("p1");
    }
    applyAction(s, "p1", { type: "check" });
    applyAction(s, "p0", { type: "check" });
    advance(s);
    expect(s.street).toBe("complete");
    expect(s.burned).toHaveLength(3);
    expect(total(s)).toBe(2000);
    expect(s.result!.uncontested).toBe(false);
  });

  it("action normalisation and errors", () => {
    const s = startHand({ players: mk([1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    expect(() => applyAction(s, "p1", { type: "check" })).toThrow(EngineError);
    expect(() => applyAction(s, "p0", { type: "check" })).toThrow(EngineError);
    expect(() => applyAction(s, "p0", { type: "raise", amount: 30 })).toThrow(EngineError);
    expect(legalActions(s, "p1")).toBeNull();
    applyAction(s, "p0", { type: "bet", amount: 60 }); // bet treated as raise
    expect(s.currentBet).toBe(60);
    applyAction(s, "p1", { type: "call" });
    advance(s);
    applyAction(s, "p1", { type: "call" }); // call with nothing to call = check
    expect(s.players[1].lastAction).toEqual({ type: "check" });
    applyAction(s, "p0", { type: "raise", amount: 5000 }); // raise with no bet = bet, clamped to all-in
    expect(s.players[0].allIn).toBe(true);
    expect(s.currentBet).toBe(940);
  });
});

describe("3+ players", () => {
  it("preflop order starts UTG and BB gets the option when limped", () => {
    const s = startHand({ players: mk([1000, 1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    expect([s.buttonSeat, s.sbSeat, s.bbSeat]).toEqual([0, 1, 2]);
    expect(s.toActId).toBe("p3");
    applyAction(s, "p3", { type: "call" });
    expect(s.toActId).toBe("p0");
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "call" });
    expect(s.toActId).toBe("p2");
    const l = legalActions(s, "p2")!;
    expect(l.canCheck).toBe(true);
    expect(l.canRaise).toBe(true);
    expect(l.minRaiseTo).toBe(40);
    applyAction(s, "p2", { type: "raise", amount: 60 });
    expect(s.toActId).toBe("p3");
    applyAction(s, "p3", { type: "call" });
    applyAction(s, "p0", { type: "fold" });
    applyAction(s, "p1", { type: "call" });
    expect(needsAdvance(s)).toBe(true);
    advance(s);
    expect(s.toActId).toBe("p1"); // first live player left of the button
  });

  it("enforces the minimum raise", () => {
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    applyAction(s, "p0", { type: "raise", amount: 60 }); // increment 40
    const l = legalActions(s, "p1")!;
    expect(l.minRaiseTo).toBe(100);
    expect(l.maxRaiseTo).toBe(1000);
    expect(l.callAmount).toBe(50);
    expect(() => applyAction(s, "p1", { type: "raise", amount: 80 })).toThrow(EngineError);
    applyAction(s, "p1", { type: "raise", amount: 100 });
    expect(s.minRaise).toBe(40);
    expect(legalActions(s, "p2")!.minRaiseTo).toBe(140);
  });

  it("an incomplete all-in raise does not reopen betting for players who already acted", () => {
    // seat0 = C (short), seat1 = A, seat2 = B
    const s = startHand({ players: mk([270, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "call" });
    applyAction(s, "p2", { type: "check" });
    advance(s);
    expect(s.toActId).toBe("p1");
    applyAction(s, "p1", { type: "bet", amount: 100 });
    applyAction(s, "p2", { type: "raise", amount: 200 });
    const lc = legalActions(s, "p0")!;
    expect(lc.minRaiseTo).toBe(250); // capped at all-in
    applyAction(s, "p0", { type: "raise", amount: 250 }); // all-in, increment 50 < 100
    expect(s.currentBet).toBe(250);
    expect(s.minRaise).toBe(100);
    expect(s.lastAggressorSeat).toBe(2);
    // A faced 100 when acting; now 250: +150 >= 100 -> may re-raise
    expect(legalActions(s, "p1")!.canRaise).toBe(true);
    applyAction(s, "p1", { type: "call" });
    // B faced 200; now 250: +50 < 100 -> call/fold only
    const lb = legalActions(s, "p2")!;
    expect(lb.canRaise).toBe(false);
    expect(lb.canCall).toBe(true);
    expect(() => applyAction(s, "p2", { type: "raise", amount: 400 })).toThrow(EngineError);
    applyAction(s, "p2", { type: "call" });
    expect(needsAdvance(s)).toBe(true);
    expect(total(s)).toBe(2270);
  });

  it("short all-in opening bet after a check still allows the checker to raise", () => {
    // seat0 = BTN (1000), seat1 = SB (1000), seat2 = BB (30 total -> 10 left after calling preflop)
    const s = startHand({ players: mk([1000, 1000, 30]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "call" });
    applyAction(s, "p2", { type: "check" });
    advance(s);
    expect(s.street).toBe("flop");
    expect(s.toActId).toBe("p1");
    applyAction(s, "p1", { type: "check" });
    applyAction(s, "p2", { type: "bet", amount: 10 }); // short opening all-in (< BB 20)
    expect(s.currentBet).toBe(10);
    expect(s.minRaise).toBe(20);
    applyAction(s, "p0", { type: "call" });
    // SB checked (never faced a bet), so SB may still raise to 30
    const lsb = legalActions(s, "p1")!;
    expect(lsb.canRaise).toBe(true);
    expect(lsb.minRaiseTo).toBe(30);
    applyAction(s, "p1", { type: "raise", amount: 30 });
    expect(s.currentBet).toBe(30);
  });

  it("single-eligible side pot awards without a hand name while main pot shows down", () => {
    // seat0 (BTN, 500) -> King high, seat1 (SB, 50) -> Two Pair, seat2 (BB, 500) folds on turn
    const seats = [0, 1, 2];
    const deck = deckFor(seats, 0, ["Kd Qh", "2c 7d", "9s 8c"], "2h 7s 3c Jc 4d");
    const s = startHand({ players: mk([500, 50, 500]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20, deck });
    applyAction(s, "p0", { type: "raise", amount: 100 });
    applyAction(s, "p1", { type: "call" }); // all-in for 50
    applyAction(s, "p2", { type: "call" }); // calls 100
    advance(s); // flop
    applyAction(s, "p2", { type: "bet", amount: 50 });
    applyAction(s, "p0", { type: "call" });
    advance(s); // turn
    applyAction(s, "p2", { type: "check" });
    applyAction(s, "p0", { type: "bet", amount: 50 });
    applyAction(s, "p2", { type: "fold" }); // uncalled 50 returned; side pot 100 (eligible: p0 only)
    advance(s); // river (all-in runout)
    advance(s); // showdown
    expect(s.street).toBe("complete");
    expect(s.result!.pots).toEqual([
      { amount: 150, eligible: ["p0", "p1"] },
      { amount: 200, eligible: ["p0"] },
    ]);
    expect(s.result!.winners).toEqual([
      expect.objectContaining({ id: "p1", potIndex: 0, amount: 150, handName: "Two Pair" }),
      expect.objectContaining({ id: "p0", potIndex: 1, amount: 200, handName: null, best: null }),
    ]);
    expect(total(s)).toBe(1050);
  });

  it("side pots with three all-in sizes conserve chips", () => {
    // seat0 C=200, seat1 A=50 (SB), seat2 B=120 (BB), seat3 D=500 (UTG)
    const seats = [0, 1, 2, 3];
    const deck = deckFor(seats, 0, ["Qc Qd", "Ac Ad", "Kc Kd", "5h 4h"], "2c 7d 9h Js 8c");
    const s = startHand({ players: mk([200, 50, 120, 500]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20, deck });
    expect(s.players[1].hole).toEqual(["Ac", "Ad"]);
    applyAction(s, "p3", { type: "raise", amount: 500 });
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "call" });
    applyAction(s, "p2", { type: "call" });
    expect(s.toActId).toBeNull();
    expect(total(s)).toBe(870);
    expect(runToEnd(s)).toBe(4);
    expect(s.result!.pots).toEqual([
      { amount: 200, eligible: ["p0", "p1", "p2", "p3"] },
      { amount: 210, eligible: ["p0", "p2", "p3"] },
      { amount: 160, eligible: ["p0", "p3"] },
    ]);
    expect(s.log.some((e) => e.kind === "return" && e.playerId === "p3" && e.amount === 300)).toBe(true);
    expect(stacksOf(s)).toEqual({ p0: 160, p1: 200, p2: 210, p3: 300 });
    expect(total(s)).toBe(870);
  });

  it("everyone folds: uncontested win, uncalled bet returned, no cards shown", () => {
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    applyAction(s, "p0", { type: "raise", amount: 100 });
    applyAction(s, "p1", { type: "fold" });
    applyAction(s, "p2", { type: "fold" });
    expect(s.toActId).toBeNull();
    expect(needsAdvance(s)).toBe(true);
    advance(s);
    expect(s.street).toBe("complete");
    expect(s.log.find((e) => e.kind === "return")).toMatchObject({ playerId: "p0", amount: 80 });
    expect(s.result!.uncontested).toBe(true);
    expect(s.result!.winners).toEqual([{ id: "p0", amount: 50, potIndex: 0, handName: null, best: null }]);
    expect(s.result!.shown).toEqual({});
    expect(s.log.some((e) => e.kind === "show")).toBe(false);
    expect(stacksOf(s)).toEqual({ p0: 1030, p1: 990, p2: 980 });
    expect(handView(s, "zz").players.every((p) => p.cards === null)).toBe(true);
  });

  it("players can show their cards once the hand is over", () => {
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    applyAction(s, "p0", { type: "raise", amount: 100 });
    expect(() => showHand(s, "p0")).toThrow(EngineError); // not while the hand is running
    applyAction(s, "p1", { type: "fold" });
    applyAction(s, "p2", { type: "fold" });
    advance(s);
    expect(() => showHand(s, "zz")).toThrow(EngineError);
    showHand(s, "p0");
    showHand(s, "p1"); // folded players may show too
    showHand(s, "p0"); // twice is a no-op
    const shows = s.log.filter((e) => e.kind === "show");
    expect(shows.map((e) => e.kind === "show" && e.playerId)).toEqual(["p0", "p1"]);
    const p0 = s.players.find((p) => p.id === "p0")!;
    expect(handView(s, "p2").players.find((p) => p.id === "p0")!.cards).toEqual(p0.hole);
    expect(handView(s, "p2").players.find((p) => p.id === "p2")!.cards).toEqual(s.players.find((p) => p.id === "p2")!.hole);
    expect(s.result!.shown.p0).toEqual(p0.hole);
    expect(s.result!.uncontested).toBe(true);
  });

  it("odd chip goes to the first tied winner left of the button", () => {
    const seats = [0, 1, 2];
    const deck = deckFor(seats, 0, ["2c 3d", "4h 5s", "2d 3c"], "As Ks Qs Js Ts");
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 5, bigBlind: 10, deck });
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "fold" });
    applyAction(s, "p2", { type: "check" });
    advance(s);
    for (let i = 0; i < 3; i++) {
      applyAction(s, "p2", { type: "check" });
      applyAction(s, "p0", { type: "check" });
      advance(s);
    }
    expect(s.street).toBe("complete");
    expect(s.result!.pots).toEqual([{ amount: 25, eligible: ["p0", "p2"] }]);
    const wins = s.result!.winners;
    expect(wins.find((w) => w.id === "p2")!.amount).toBe(13);
    expect(wins.find((w) => w.id === "p0")!.amount).toBe(12);
    expect(wins[0].handName).toBe("Royal Flush");
    // checked river: first live player left of the button shows first
    const shows = s.log.filter((e) => e.kind === "show").map((e) => (e as { playerId: string }).playerId);
    expect(shows).toEqual(["p2", "p0"]);
    expect(total(s)).toBe(3000);
  });

  it("last aggressor on the river shows first", () => {
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 5, bigBlind: 10 });
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "call" });
    applyAction(s, "p2", { type: "check" });
    for (let i = 0; i < 2; i++) {
      advance(s);
      for (const id of ["p1", "p2", "p0"]) applyAction(s, id, { type: "check" });
    }
    advance(s);
    applyAction(s, "p1", { type: "check" });
    applyAction(s, "p2", { type: "bet", amount: 10 });
    applyAction(s, "p0", { type: "call" });
    applyAction(s, "p1", { type: "call" });
    advance(s);
    const shows = s.log.filter((e) => e.kind === "show").map((e) => (e as { playerId: string }).playerId);
    expect(shows).toEqual(["p2", "p0", "p1"]);
  });
});

describe("all-in runout and views", () => {
  it("all-in preflop needs 4 advances and reveals cards on the first", () => {
    const deck = deckFor([0, 1], 0, ["Ac Ad", "Kc Kd"], "2c 7d 9h Js 3s");
    const s = startHand({ players: mk([500, 300]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20, deck });
    applyAction(s, "p0", { type: "raise", amount: 500 });
    applyAction(s, "p1", { type: "call" });
    expect(handView(s, "spectator").players.every((p) => p.cards === null)).toBe(true);
    advance(s);
    expect(s.street).toBe("flop");
    expect(s.toActId).toBeNull();
    expect(needsAdvance(s)).toBe(true);
    const v = handView(s, "spectator");
    expect(v.players.map((p) => p.cards)).toEqual([["Ac", "Ad"], ["Kc", "Kd"]]);
    expect(s.log.some((e) => e.kind === "return" && e.amount === 200)).toBe(true);
    advance(s);
    expect(s.street).toBe("turn");
    advance(s);
    expect(s.street).toBe("river");
    expect(s.board).toEqual(c("2c 7d 9h Js 3s"));
    advance(s);
    expect(s.street).toBe("complete");
    expect(needsAdvance(s)).toBe(false);
    expect(stacksOf(s)).toEqual({ p0: 800, p1: 0 });
    expect(s.result!.winners[0]).toMatchObject({ id: "p0", amount: 600, handName: "Pair of Aces" });
  });

  it("handView hides other hole cards and the deck", () => {
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    const v = handView(s, "p1");
    expect(v.players[1].cards).toEqual(s.players[1].hole);
    expect(v.players[0].cards).toBeNull();
    expect(v.players[2].cards).toBeNull();
    expect(v.you).toMatchObject({ id: "p1", cards: s.players[1].hole, legal: null });
    expect(handView(s, "p0").you!.legal).not.toBeNull();
    expect(handView(s, "nobody").you).toBeNull();
    const json = JSON.stringify(handView(s, "nobody"));
    for (const p of s.players) for (const card of p.hole) expect(json).not.toContain(`"${card}"`);
    expect(json).not.toContain("deck");
    const seqs = v.log.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
  });
});

describe("forceFold and timeouts", () => {
  it("folds a player out of turn without changing the actor", () => {
    const s = startHand({ players: mk([1000, 1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    expect(s.toActId).toBe("p0");
    forceFold(s, "p1");
    expect(s.players[1].folded).toBe(true);
    expect(s.toActId).toBe("p0");
    forceFold(s, "p1"); // no-op
    forceFold(s, "ghost"); // no-op
    applyAction(s, "p0", { type: "call" });
    expect(s.toActId).toBe("p2");
    forceFold(s, "p2"); // on turn: normal fold
    expect(s.toActId).toBeNull();
    advance(s);
    expect(s.street).toBe("complete");
    expect(s.result!.uncontested).toBe(true);
    expect(stacksOf(s)).toEqual({ p0: 1030, p1: 990, p2: 980 });
  });

  it("out-of-turn fold leaving one player closes the hand", () => {
    const s = startHand({ players: mk([1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    forceFold(s, "p1");
    expect(s.toActId).toBeNull();
    expect(needsAdvance(s)).toBe(true);
    advance(s);
    // BB's unmatched 10 is returned; button wins the 20 pot
    expect(stacksOf(s)).toEqual({ p0: 1010, p1: 990 });
  });

  it("timeoutAction checks when free, else folds", () => {
    const s = startHand({ players: mk([1000, 1000]), prevButtonSeat: null, handNo: 1, smallBlind: 10, bigBlind: 20 });
    expect(timeoutAction(s, "p0")).toEqual({ type: "fold" });
    applyAction(s, "p0", { type: "call" });
    expect(timeoutAction(s, "p1")).toEqual({ type: "check" });
  });
});

describe("fuzz", () => {
  it("random legal play never throws, conserves chips and terminates", () => {
    let seed = 12345;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x80000000;
    };
    const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
    let prevButton: number | null = null;
    for (let hand = 0; hand < 300; hand++) {
      const n = 2 + Math.floor(rng() * 9);
      const seats = [...Array(10).keys()].sort(() => rng() - 0.5).slice(0, n);
      const players = seats.map((seat) => ({ id: `s${seat}`, seat, stack: 1 + Math.floor(rng() * (rng() < 0.3 ? 40 : 800)) }));
      const start = players.reduce((a, p) => a + p.stack, 0);
      const s = startHand({ players, prevButtonSeat: prevButton, handNo: hand, smallBlind: 5, bigBlind: 10, rng });
      prevButton = s.buttonSeat;
      let steps = 0;
      while (s.street !== "complete") {
        expect(++steps).toBeLessThan(500);
        expect(total(s)).toBe(start);
        if (s.toActId) {
          const id = s.toActId;
          if (rng() < 0.05) {
            forceFold(s, pick(s.players).id);
            continue;
          }
          const l = legalActions(s, id)!;
          const opts: (() => void)[] = [() => applyAction(s, id, { type: "fold" })];
          if (l.canCheck) opts.push(() => applyAction(s, id, { type: "check" }), () => applyAction(s, id, { type: "check" }));
          if (l.canCall) opts.push(() => applyAction(s, id, { type: "call" }), () => applyAction(s, id, { type: "call" }));
          if (l.canRaise) {
            const amt = rng() < 0.2 ? l.maxRaiseTo : l.minRaiseTo + Math.floor(rng() * (l.maxRaiseTo - l.minRaiseTo + 1));
            opts.push(() => applyAction(s, id, { type: l.raiseKind, amount: amt }));
          }
          pick(opts)();
        } else {
          expect(needsAdvance(s)).toBe(true);
          advance(s);
        }
      }
      expect(total(s)).toBe(start);
      expect(s.board.length === 5 || s.result!.uncontested).toBe(true);
      const won = s.result!.winners.reduce((a, w) => a + w.amount, 0);
      expect(won).toBe(s.result!.pots.reduce((a, p) => a + p.amount, 0));
      for (const p of s.players) expect(p.stack).toBeGreaterThanOrEqual(0);
    }
  });
});
