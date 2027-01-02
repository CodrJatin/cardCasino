import type { HoldemAction, LegalActions } from "../../../../shared/holdem/types";
import { fmt } from "./format";

export type PreMove =
  | { kind: "check-fold" }
  | { kind: "check" }
  | { kind: "fold" }
  | { kind: "call"; amount: number }
  | { kind: "call-any" };

export interface PreMoveOption {
  key: string;
  move: PreMove;
  label: string;
  sub?: string;
  tone: "fold" | "call" | "any";
  active: boolean;
}

/**
 * Keeps an armed pre-move consistent when other players act before your turn.
 * Cancels immediately if the price rises above a locked `call` or if someone
 * bets while you only queued `check`.
 */
export function reconcilePreMove(
  pre: PreMove | null,
  toCall: number,
  myStack: number,
): { next: PreMove | null; notice: string | null } {
  if (!pre || myStack <= 0) return { next: null, notice: null };
  const callNow = Math.min(Math.max(0, toCall), Math.max(0, myStack));

  switch (pre.kind) {
    case "check":
      if (callNow > 0) return { next: null, notice: "Someone bet, so your pre-move was cleared" };
      return { next: pre, notice: null };
    case "check-fold":
      if (callNow > 0) return { next: { kind: "fold" }, notice: null };
      return { next: pre, notice: null };
    case "fold":
      if (callNow === 0) return { next: { kind: "check-fold" }, notice: null };
      return { next: pre, notice: null };
    case "call":
      if (callNow === 0) return { next: { kind: "check" }, notice: null };
      if (callNow > pre.amount) return { next: null, notice: "Bet raised, so your pre-move was cleared" };
      return { next: pre, notice: null };
    case "call-any":
      if (callNow >= myStack) return { next: { kind: "call", amount: myStack }, notice: null };
      return { next: pre, notice: null };
  }
}

/**
 * Resolves an armed pre-move once it becomes your turn. Returns either the
 * exact legal action to send or a plain-language reason to cancel and let the
 * player decide.
 */
export function resolvePreMove(
  pre: PreMove,
  legal: LegalActions,
): { action: HoldemAction } | { cancel: string } {
  switch (pre.kind) {
    case "check-fold":
      return { action: { type: legal.canCheck ? "check" : "fold" } };
    case "check":
      if (legal.canCheck) return { action: { type: "check" } };
      return { cancel: "Someone bet. Your turn" };
    case "fold":
      if (legal.canCheck) return { cancel: "Checking is free. Your turn" };
      return { action: { type: "fold" } };
    case "call":
      if (legal.canCheck) return { cancel: "Checking is free. Your turn" };
      if (!legal.canCall) return { cancel: "Action changed. Your turn" };
      if (legal.callAmount > pre.amount) return { cancel: "Bet raised. Your turn" };
      return { action: { type: "call" } };
    case "call-any":
      if (legal.canCheck) return { action: { type: "check" } };
      if (legal.canCall) return { action: { type: "call" } };
      return { cancel: "Action changed. Your turn" };
  }
}

/** Buttons shown while waiting for your turn (not folded, not all-in). */
export function preMoveOptions(toCall: number, myStack: number, active: PreMove | null): PreMoveOption[] {
  const callNow = Math.min(Math.max(0, toCall), Math.max(0, myStack));
  if (callNow === 0) {
    return [
      { key: "check-fold", move: { kind: "check-fold" }, label: "Check / Fold", tone: "fold", active: active?.kind === "check-fold" },
      { key: "check", move: { kind: "check" }, label: "Check", tone: "call", active: active?.kind === "check" },
      { key: "call-any", move: { kind: "call-any" }, label: "Call any", sub: "Any bet", tone: "any", active: active?.kind === "call-any" },
    ];
  }
  const allIn = callNow >= myStack;
  const opts: PreMoveOption[] = [
    { key: "fold", move: { kind: "fold" }, label: "Fold", tone: "fold", active: active?.kind === "fold" },
    {
      key: "call",
      move: { kind: "call", amount: callNow },
      label: allIn ? `All-in ${fmt(callNow)}` : `Call ${fmt(callNow)}`,
      tone: allIn ? "any" : "call",
      active: active?.kind === "call" && active.amount === callNow,
    },
  ];
  if (!allIn) {
    opts.push({
      key: "call-any",
      move: { kind: "call-any" },
      label: "Call any",
      sub: "Any bet",
      tone: "any",
      active: active?.kind === "call-any",
    });
  }
  return opts;
}

export const samePreMove = (a: PreMove | null, b: PreMove | null): boolean => {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "call" && b.kind === "call") return a.amount === b.amount;
  return true;
};
