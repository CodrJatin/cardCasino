/**
 * Hold'em bot: a casual, human-ish player. It only reads its own HoldemView (its two cards,
 * the board, bets and stacks), so it can't know anyone else's hand.
 *
 * Each bot gets a personality (how many hands it plays, how often it bets, how often it bluffs)
 * and a bit of randomness on every decision, so bots differ and make ordinary mistakes.
 */
import { rankValue, suitOf, type Card } from "../../../shared/cards";
import { evaluate } from "../../../shared/evaluator";
import type { HoldemAction, HoldemView } from "../../../shared/holdem/types";
import type { BotBrain, BotDecision } from "../types";

interface Personality {
  /** 0 loose .. 1 tight: how picky it is about calling. */
  tight: number;
  /** 0 passive .. 1 aggressive: how often it bets/raises with a good hand. */
  aggro: number;
  /** Chance of betting with nothing. */
  bluff: number;
  /** Base think time in ms. */
  pace: number;
}

const rnd = Math.random;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);

function personality(mem: Record<string, any>): Personality {
  if (!mem.p) {
    mem.p = {
      tight: between(0.25, 0.75),
      aggro: between(0.2, 0.65),
      bluff: between(0.02, 0.1),
      pace: between(900, 2000),
    } satisfies Personality;
  }
  return mem.p;
}

/** Chen-formula style score for two hole cards, mapped to 0..1. */
export function preflopStrength(hole: Card[]): number {
  const [a, b] = hole.map(rankValue).sort((x, y) => y - x);
  const base = (v: number) => (v === 14 ? 10 : v === 13 ? 8 : v === 12 ? 7 : v === 11 ? 6 : v / 2);
  let score = base(a);
  if (a === b) score = Math.max(5, score * 2);
  if (suitOf(hole[0]) === suitOf(hole[1])) score += 2;
  const gap = a - b - 1;
  if (a !== b) score -= gap <= 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (a !== b && gap <= 1 && a < 12) score += 1;
  // Chen scores run from about -1 (72o) to 20 (AA).
  return clamp((score + 1) / 21, 0, 1) ** 0.85;
}

/** How good the made hand is (0..1), counting only what the hole cards add to the board. */
export function postflopStrength(hole: Card[], board: Card[]): { made: number; draw: number } {
  const full = evaluate([...hole, ...board]);
  const onBoard = evaluate(board);
  const holeRanks = hole.map(rankValue);
  const boardTop = Math.max(...board.map(rankValue));
  let made: number;
  if (full.category === 0) {
    made = holeRanks.every((r) => r > boardTop) ? 0.22 : 0.1;
  } else if (full.category === 1) {
    if (onBoard.category >= 1) made = 0.12; // the pair is on the board, everyone has it
    else {
      const pairRank = rankValue(full.key[0]);
      const pocket = holeRanks[0] === holeRanks[1];
      made = pairRank >= boardTop ? (pocket ? 0.66 : 0.58) : pairRank >= 10 ? 0.42 : 0.34;
    }
  } else if (full.category === 2) made = onBoard.category >= 1 ? 0.5 : 0.72;
  else if (full.category === 3) made = onBoard.category >= 3 ? 0.3 : 0.8;
  else if (full.category <= 5) made = onBoard.category === full.category ? 0.35 : full.category === 4 ? 0.84 : 0.88;
  else made = onBoard.category >= full.category ? 0.5 : 0.95;

  // Draws only matter with cards to come.
  let draw = 0;
  if (board.length < 5) {
    const all = [...hole, ...board];
    for (const s of ["s", "h", "d", "c"]) {
      const n = all.filter((c) => suitOf(c) === s).length;
      if (n === 4 && hole.some((c) => suitOf(c) === s)) draw = Math.max(draw, 0.18);
    }
    const vals = new Set(all.map(rankValue));
    if (vals.has(14)) vals.add(1);
    for (let lo = 1; lo <= 10; lo++) {
      const run = [lo, lo + 1, lo + 2, lo + 3].every((v) => vals.has(v));
      // Four in a row that uses a hole card (open-ended unless it runs into the end of the deck).
      if (run && holeRanks.some((r) => r >= lo && r <= lo + 3)) {
        draw = Math.max(draw, lo === 1 || lo === 11 ? 0.08 : 0.14);
      }
    }
  }
  return { made, draw };
}

/** Round a chip amount to something a person would type (multiples of the big blind). */
function roundBet(amount: number, bb: number, min: number, max: number): number {
  const step = amount > bb * 20 ? bb * 5 : bb;
  return clamp(Math.round(amount / step) * step, min, max);
}

export const holdemBot: BotBrain = {
  decide(raw, meId, mem): BotDecision | null {
    const view = raw as HoldemView;
    const me = personality(mem);

    // Out of chips: take the rebuy after a moment, like a person reading the result.
    if (view.status[meId] === "busted" && view.settings.allowRebuy) {
      return { move: { kind: "command", payload: { type: "rebuy" } }, thinkMs: between(2500, 5000), key: `rebuy-${view.hand?.handNo ?? 0}` };
    }
    if (view.status[meId] === "sitting-out") {
      return { move: { kind: "command", payload: { type: "sit-in" } }, thinkMs: between(1500, 3000), key: `sit-in-${view.hand?.handNo ?? 0}` };
    }

    const hand = view.hand;
    const legal = hand?.you?.legal;
    const hole = hand?.you?.cards;
    if (view.phase !== "hand" || !hand || hand.toActId !== meId || !legal || !hole) return null;

    const key = `${hand.handNo}-${hand.log.length}`;
    const bb = view.settings.bigBlind;
    const pot = hand.potTotal + hand.players.reduce((a, p) => a + p.bet, 0);
    const toCall = legal.callAmount;
    const opponents = hand.players.filter((p) => p.id !== meId && !p.folded).length;

    let strength: number;
    let draw = 0;
    if (hand.board.length === 0) {
      // Many opponents: need a better hand.
      strength = preflopStrength(hole) - Math.max(0, opponents - 2) * 0.03;
    } else {
      const s = postflopStrength(hole, hand.board);
      strength = s.made;
      draw = s.draw;
    }
    // Everyone reads their hand a little differently each time.
    strength = clamp(strength + between(-0.06, 0.06), 0, 1);

    const act = (a: HoldemAction, extraThink = 0): BotDecision => {
      const hard = toCall > 0 ? Math.min(1, toCall / Math.max(bb, pot)) : 0;
      let think = me.pace * between(0.7, 1.4) + hard * 2200 + extraThink;
      if (rnd() < 0.08) think += between(1500, 3500); // occasionally tanks
      if (view.settings.turnSeconds > 0) think = Math.min(think, view.settings.turnSeconds * 1000 * 0.6);
      return { move: { kind: "action", payload: a }, thinkMs: think, key };
    };

    const raiseTo = (fraction: number): HoldemAction => {
      const target = hand.currentBet + (pot + toCall) * fraction;
      const amount = roundBet(target, bb, legal.minRaiseTo, legal.maxRaiseTo);
      return { type: legal.raiseKind, amount };
    };

    const premium = strength > 0.8;
    const good = strength > 0.55 + me.tight * 0.1;

    // Nothing to call: check, bet for value, or the occasional bluff.
    if (legal.canCheck) {
      if (legal.canRaise && good && rnd() < me.aggro + (premium ? 0.25 : 0)) return act(raiseTo(between(0.45, 0.8)));
      if (legal.canRaise && draw > 0.1 && rnd() < me.aggro * 0.4) return act(raiseTo(between(0.35, 0.6)));
      if (legal.canRaise && rnd() < me.bluff && opponents <= 2) return act(raiseTo(between(0.4, 0.7)), 600);
      return act({ type: "check" });
    }

    // Facing a bet.
    const potOdds = toCall / (pot + toCall);
    const allInCall = toCall >= (hand.players.find((p) => p.id === meId)?.stack ?? 0);
    const needed = potOdds + me.tight * 0.12 + (allInCall ? 0.12 : 0);
    const equity = strength + draw;

    if (premium && legal.canRaise && rnd() < 0.35 + me.aggro * 0.6) return act(raiseTo(between(0.6, 1)), 400);
    if (equity >= needed || (toCall <= bb && strength > 0.2)) {
      if (good && legal.canRaise && rnd() < me.aggro * 0.35) return act(raiseTo(between(0.5, 0.9)), 300);
      return act({ type: "call" });
    }
    // People call a bit too much, especially small bets.
    if (potOdds < 0.25 && rnd() < 0.12 * (1 - me.tight)) return act({ type: "call" }, 500);
    return act({ type: "fold" });
  },
};

