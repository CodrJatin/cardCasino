import { describe, expect, it } from "vitest";
import type { LegalActions } from "../../../../shared/holdem/types";
import { preMoveOptions, reconcilePreMove, resolvePreMove, type PreMove } from "./preMove";

const freeCheck: LegalActions = {
  canFold: true,
  canCheck: true,
  callAmount: 0,
  canCall: false,
  canRaise: true,
  raiseKind: "bet",
  minRaiseTo: 20,
  maxRaiseTo: 1000,
};

const facing = (callAmount: number, canCall = true): LegalActions => ({
  canFold: true,
  canCheck: false,
  callAmount,
  canCall,
  canRaise: true,
  raiseKind: "raise",
  minRaiseTo: callAmount * 2,
  maxRaiseTo: 1000,
});

describe("reconcilePreMove", () => {
  it("clears check when someone bets", () => {
    expect(reconcilePreMove({ kind: "check" }, 40, 1000)).toEqual({
      next: null,
      notice: "Someone bet, so your pre-move was cleared",
    });
  });

  it("keeps check-fold armed as fold when someone bets", () => {
    expect(reconcilePreMove({ kind: "check-fold" }, 40, 1000)).toEqual({
      next: { kind: "fold" },
      notice: null,
    });
  });

  it("clears a locked call when the bet increases", () => {
    expect(reconcilePreMove({ kind: "call", amount: 40 }, 120, 1000)).toEqual({
      next: null,
      notice: "Bet raised, so your pre-move was cleared",
    });
  });

  it("keeps a locked call when the price stays the same or is capped at stack", () => {
    const call40: PreMove = { kind: "call", amount: 40 };
    expect(reconcilePreMove(call40, 40, 1000)).toEqual({ next: call40, notice: null });
    const allIn50: PreMove = { kind: "call", amount: 50 };
    expect(reconcilePreMove(allIn50, 200, 50)).toEqual({ next: allIn50, notice: null });
    expect(reconcilePreMove(allIn50, 500, 50)).toEqual({ next: allIn50, notice: null });
  });

  it("converts call-any to locked all-in when facing stack-or-more", () => {
    expect(reconcilePreMove({ kind: "call-any" }, 200, 100)).toEqual({
      next: { kind: "call", amount: 100 },
      notice: null,
    });
    expect(reconcilePreMove({ kind: "call-any" }, 50, 100)).toEqual({
      next: { kind: "call-any" },
      notice: null,
    });
  });

  it("keeps fold armed when facing bigger raises, and clears everything when all-in", () => {
    expect(reconcilePreMove({ kind: "fold" }, 300, 1000)).toEqual({
      next: { kind: "fold" },
      notice: null,
    });
    expect(reconcilePreMove({ kind: "call-any" }, 100, 0)).toEqual({ next: null, notice: null });
  });

  it("handles impossible free-check transitions safely", () => {
    expect(reconcilePreMove({ kind: "fold" }, 0, 1000)).toEqual({
      next: { kind: "check-fold" },
      notice: null,
    });
    expect(reconcilePreMove({ kind: "call", amount: 40 }, 0, 1000)).toEqual({
      next: { kind: "check" },
      notice: null,
    });
  });
});

describe("resolvePreMove", () => {
  it("resolves check-fold to check when free and fold when facing a bet", () => {
    expect(resolvePreMove({ kind: "check-fold" }, freeCheck)).toEqual({ action: { type: "check" } });
    expect(resolvePreMove({ kind: "check-fold" }, facing(40))).toEqual({ action: { type: "fold" } });
  });

  it("resolves check or cancels if a bet occurred", () => {
    expect(resolvePreMove({ kind: "check" }, freeCheck)).toEqual({ action: { type: "check" } });
    expect(resolvePreMove({ kind: "check" }, facing(20))).toEqual({ cancel: "Someone bet. Your turn" });
  });

  it("never folds a free check when fold is queued", () => {
    expect(resolvePreMove({ kind: "fold" }, freeCheck)).toEqual({ cancel: "Checking is free. Your turn" });
    expect(resolvePreMove({ kind: "fold" }, facing(60))).toEqual({ action: { type: "fold" } });
  });

  it("calls exact or smaller amount and cancels on a raise", () => {
    expect(resolvePreMove({ kind: "call", amount: 40 }, facing(40))).toEqual({ action: { type: "call" } });
    expect(resolvePreMove({ kind: "call", amount: 40 }, facing(20))).toEqual({ action: { type: "call" } });
    expect(resolvePreMove({ kind: "call", amount: 40 }, facing(80))).toEqual({ cancel: "Bet raised. Your turn" });
    expect(resolvePreMove({ kind: "call", amount: 40 }, freeCheck)).toEqual({ cancel: "Checking is free. Your turn" });
    expect(resolvePreMove({ kind: "call", amount: 40 }, facing(40, false))).toEqual({ cancel: "Action changed. Your turn" });
  });

  it("resolves call-any to check when free or call when facing a bet", () => {
    expect(resolvePreMove({ kind: "call-any" }, freeCheck)).toEqual({ action: { type: "check" } });
    expect(resolvePreMove({ kind: "call-any" }, facing(500))).toEqual({ action: { type: "call" } });
    expect(resolvePreMove({ kind: "call-any" }, facing(500, false))).toEqual({ cancel: "Action changed. Your turn" });
  });
});

describe("preMoveOptions", () => {
  it("shows check-fold / check / call-any when no bet is faced", () => {
    const opts = preMoveOptions(0, 1000, { kind: "check" });
    expect(opts.map((o) => o.label)).toEqual(["Check / Fold", "Check", "Call any"]);
    expect(opts.map((o) => o.active)).toEqual([false, true, false]);
  });

  it("shows fold / call X / call-any when facing a non-all-in bet", () => {
    const opts = preMoveOptions(60, 1000, { kind: "call", amount: 60 });
    expect(opts.map((o) => o.label)).toEqual(["Fold", "Call 60", "Call any"]);
    expect(opts.map((o) => o.active)).toEqual([false, true, false]);
  });

  it("collapses to fold / all-in when facing stack-or-more", () => {
    const opts = preMoveOptions(200, 75, { kind: "call", amount: 75 });
    expect(opts.map((o) => o.label)).toEqual(["Fold", "All-in 75"]);
    expect(opts.map((o) => o.active)).toEqual([false, true]);
  });
});
