/**
 * No-limit Texas Hold'em hand engine — pure, synchronous, no timers or I/O.
 * One HandState = one hand. The module adapter (module.ts) owns the table
 * (stacks between hands, button movement, timers) and calls into this.
 *
 * Flow:
 *   const s = startHand({...});            // posts blinds, deals hole cards, street = "preflop"
 *   applyAction(s, playerId, action);       // repeat while s.toActId
 *   if (needsAdvance(s)) advance(s);        // adapter calls this after a short pause, once per step:
 *                                           // collect bets + deal flop/turn/river, or run showdown
 *   s.street === "complete"                 // hand over; s.result filled, stacks final
 */
import type { Card } from "../../../shared/cards";
import { freshDeck, shuffle } from "../../../shared/cards";
import { compareScores, evaluate } from "../../../shared/evaluator";
import type { HandResult, HandView, HoldemAction, HoldemActionType, LegalActions, LogEntry, PotView, Street, LastAction } from "../../../shared/holdem/types";

export class EngineError extends Error {}

export interface EnginePlayer {
  id: string;
  seat: number;
  /** Chips at the start of the hand (must be > 0). */
  stack: number;
}

export interface HandPlayer {
  id: string;
  seat: number;
  stack: number;
  bet: number;
  committed: number;
  folded: boolean;
  allIn: boolean;
  /** Has acted since the last full bet/raise (used for round completion + reopening rules). */
  acted: boolean;
  /** currentBet at the moment this player last acted (for incomplete-raise reopening rule). */
  betFacedWhenActed: number;
  lastAction: LastAction;
  hole: Card[];
  shown: boolean;
}

export interface HandState {
  handNo: number;
  smallBlind: number;
  bigBlind: number;
  street: Street;
  deck: Card[];
  board: Card[];
  burned: Card[];
  /** Ordered by seat ascending. Only players dealt into this hand. */
  players: HandPlayer[];
  buttonSeat: number;
  sbSeat: number;
  bbSeat: number;
  currentBet: number;
  /** Size of the last full bet/raise increment this street (>= bigBlind). */
  minRaise: number;
  /** Seat of the last full bet/raise this street (showdown order), or null. */
  lastAggressorSeat: number | null;
  toActId: string | null;
  /** Pots from completed streets. */
  pots: PotView[];
  result: HandResult | null;
  log: LogEntry[];
  /** Internal counter for log seq. */
  seq: number;
}

export interface StartHandOptions {
  /** 2..15 players with stack > 0, any seat numbers 0..14. */
  players: EnginePlayer[];
  /** Button seat of the previous hand, or null for the first hand (then the button goes to the lowest seat). */
  prevButtonSeat: number | null;
  handNo: number;
  smallBlind: number;
  bigBlind: number;
  rng?: () => number;
  /** Pre-ordered deck for tests (top of deck = index 0). */
  deck?: Card[];
}

/* ------------------------------------------------------------------ helpers */

type LogInput = LogEntry extends infer E ? (E extends LogEntry ? Omit<E, "seq" | "ts"> : never) : never;

function log(s: HandState, e: LogInput): void {
  s.seq += 1;
  s.log.push({ ...e, seq: s.seq, ts: Date.now() } as LogEntry);
}

/** Players in clockwise order starting with the first seat strictly after `seat`. */
function clockwiseAfter(s: HandState, seat: number): HandPlayer[] {
  return [...s.players.filter((p) => p.seat > seat), ...s.players.filter((p) => p.seat <= seat)];
}

const live = (s: HandState) => s.players.filter((p) => !p.folded);
const able = (s: HandState) => s.players.filter((p) => !p.folded && !p.allIn);
const isBetting = (s: HandState) => s.street === "preflop" || s.street === "flop" || s.street === "turn" || s.street === "river";

function find(s: HandState, id: string): HandPlayer | undefined {
  return s.players.find((p) => p.id === id);
}

/** Move chips from stack to the current-street bet. */
function put(p: HandPlayer, amount: number): void {
  const a = Math.min(amount, p.stack);
  p.stack -= a;
  p.bet += a;
  if (p.stack === 0) p.allIn = true;
}

function roundClosed(s: HandState): boolean {
  if (live(s).length <= 1) return true;
  const a = able(s);
  if (a.length === 0) return true;
  if (a.length === 1 && a[0].bet >= s.currentBet) return true;
  return a.every((p) => p.acted && p.bet === s.currentBet);
}

function needsToAct(s: HandState, p: HandPlayer): boolean {
  return !p.folded && !p.allIn && (!p.acted || p.bet < s.currentBet);
}

/** Set toActId to the next player after `fromSeat`, or null when the round is closed. */
function updateTurn(s: HandState, fromSeat: number): void {
  if (roundClosed(s)) {
    s.toActId = null;
    return;
  }
  const next = clockwiseAfter(s, fromSeat).find((p) => needsToAct(s, p));
  s.toActId = next ? next.id : null;
}

/** Rebuild pots by levels from total committed chips. */
function buildPots(s: HandState): PotView[] {
  const levels = [...new Set(s.players.filter((p) => p.committed > 0).map((p) => p.committed))].sort((a, b) => a - b);
  const pots: PotView[] = [];
  let prev = 0;
  let carry = 0;
  for (const L of levels) {
    let amount = carry;
    for (const p of s.players) amount += Math.min(p.committed, L) - Math.min(p.committed, prev);
    prev = L;
    const eligible = s.players.filter((p) => !p.folded && p.committed >= L).map((p) => p.id);
    if (eligible.length === 0) {
      // Dead money above every live player's contribution (defensive): fold into the previous pot.
      if (pots.length) pots[pots.length - 1].amount += amount;
      else carry = amount;
      continue;
    }
    carry = 0;
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === eligible.length && last.eligible.every((id, i) => id === eligible[i])) {
      last.amount += amount;
    } else {
      pots.push({ amount, eligible });
    }
  }
  if (carry) {
    // Only dead money and no live player has put chips in (e.g. both blinds folded out of turn).
    if (pots.length) pots[pots.length - 1].amount += carry;
    else pots.push({ amount: carry, eligible: s.players.filter((p) => !p.folded).map((p) => p.id) });
  }
  return pots;
}

/** End of a betting round: return uncalled excess, collect bets into pots, reset street state. */
function endStreet(s: HandState): void {
  const byBet = [...s.players].sort((a, b) => b.bet - a.bet);
  if (byBet.length && byBet[0].bet > 0) {
    const second = byBet.length > 1 ? byBet[1].bet : 0;
    const excess = byBet[0].bet - second;
    if (excess > 0) {
      const top = byBet[0];
      top.bet -= excess;
      top.stack += excess;
      if (top.stack > 0) top.allIn = false;
      log(s, { kind: "return", playerId: top.id, amount: excess });
    }
  }
  for (const p of s.players) {
    p.committed += p.bet;
    p.bet = 0;
    p.acted = false;
    p.betFacedWhenActed = 0;
  }
  s.pots = buildPots(s);
  s.currentBet = 0;
  s.minRaise = s.bigBlind;
  s.lastAggressorSeat = null;
}

function dealStreet(s: HandState): void {
  const next: Record<string, "flop" | "turn" | "river"> = { preflop: "flop", flop: "turn", turn: "river" };
  const street = next[s.street];
  if (!street) throw new EngineError(`cannot deal after ${s.street}`);
  s.burned.push(s.deck.shift()!);
  const cards = s.deck.splice(0, street === "flop" ? 3 : 1);
  s.board.push(...cards);
  s.street = street;
  for (const p of s.players) p.lastAction = null;
  log(s, { kind: "street", street, cards });
}

/** Clockwise order starting with the first seat left of the button. */
const fromButton = (s: HandState) => clockwiseAfter(s, s.buttonSeat);

function awardUncontested(s: HandState): void {
  const winner = live(s)[0];
  const winners: HandResult["winners"] = [];
  s.pots.forEach((pot, i) => {
    winner.stack += pot.amount;
    winners.push({ id: winner.id, amount: pot.amount, potIndex: i, handName: null, best: null });
    log(s, { kind: "win", playerId: winner.id, amount: pot.amount, handName: null, potIndex: i });
  });
  s.result = { uncontested: true, winners, shown: {}, handNames: {}, pots: s.pots.map((p) => ({ amount: p.amount, eligible: [...p.eligible] })) };
  s.street = "complete";
  s.toActId = null;
}

function showdown(s: HandState, finalAggressorSeat: number | null): void {
  s.street = "showdown";
  const players = live(s);
  const values = new Map(players.map((p) => [p.id, evaluate([...p.hole, ...s.board])]));
  const aggressor = finalAggressorSeat === null ? undefined : players.find((p) => p.seat === finalAggressorSeat);
  const order = aggressor
    ? [aggressor, ...clockwiseAfter(s, aggressor.seat).filter((p) => !p.folded && p !== aggressor)]
    : fromButton(s).filter((p) => !p.folded);
  const shown: Record<string, Card[]> = {};
  const handNames: Record<string, string> = {};
  for (const p of order) {
    p.shown = true;
    const v = values.get(p.id)!;
    shown[p.id] = [...p.hole];
    handNames[p.id] = v.name;
    log(s, { kind: "show", playerId: p.id, cards: [...p.hole], handName: v.name });
  }
  const winners: HandResult["winners"] = [];
  const clockwise = fromButton(s);
  s.pots.forEach((pot, i) => {
    const elig = clockwise.filter((p) => pot.eligible.includes(p.id) && !p.folded);
    let best: number[] | null = null;
    let tied: HandPlayer[] = [];
    for (const p of elig) {
      const sc = values.get(p.id)!.score;
      const c = best ? compareScores(sc, best) : 1;
      if (c > 0) {
        best = sc;
        tied = [p];
      } else if (c === 0) tied.push(p);
    }
    const share = Math.floor(pot.amount / tied.length);
    let odd = pot.amount - share * tied.length;
    for (const p of tied) {
      const amount = share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
      p.stack += amount;
      const v = values.get(p.id)!;
      const uncontestedPot = elig.length === 1;
      winners.push({ id: p.id, amount, potIndex: i, handName: uncontestedPot ? null : v.name, best: uncontestedPot ? null : [...v.best] });
      log(s, { kind: "win", playerId: p.id, amount, handName: uncontestedPot ? null : v.name, potIndex: i });
    }
  });
  s.result = { uncontested: false, winners, shown, handNames, pots: s.pots.map((p) => ({ amount: p.amount, eligible: [...p.eligible] })) };
  s.street = "complete";
  s.toActId = null;
}

/* ------------------------------------------------------------------ API */

export function startHand(o: StartHandOptions): HandState {
  if (o.players.length < 2 || o.players.length > 15) throw new EngineError("a hand needs 2..15 players");
  if (o.players.some((p) => !(p.stack > 0))) throw new EngineError("every player needs chips");
  if (new Set(o.players.map((p) => p.seat)).size !== o.players.length) throw new EngineError("duplicate seats");
  const sorted = [...o.players].sort((a, b) => a.seat - b.seat);

  let deck: Card[];
  if (o.deck) {
    const given = new Set(o.deck);
    deck = [...o.deck, ...shuffle(freshDeck().filter((c) => !given.has(c)), o.rng)];
  } else {
    deck = shuffle(freshDeck(), o.rng);
  }

  const players: HandPlayer[] = sorted.map((p) => ({
    id: p.id, seat: p.seat, stack: p.stack, bet: 0, committed: 0, folded: false, allIn: false,
    acted: false, betFacedWhenActed: 0, lastAction: null, hole: [], shown: false,
  }));

  const prev = o.prevButtonSeat;
  const button = prev === null ? players[0] : players.find((p) => p.seat > prev) ?? players[0];
  const s: HandState = {
    handNo: o.handNo, smallBlind: o.smallBlind, bigBlind: o.bigBlind, street: "preflop",
    deck, board: [], burned: [], players, buttonSeat: button.seat, sbSeat: 0, bbSeat: 0,
    currentBet: 0, minRaise: o.bigBlind, lastAggressorSeat: null, toActId: null,
    pots: [], result: null, log: [], seq: 0,
  };
  const sb = players.length === 2 ? button : clockwiseAfter(s, button.seat)[0];
  const bb = clockwiseAfter(s, sb.seat)[0];
  s.sbSeat = sb.seat;
  s.bbSeat = bb.seat;

  log(s, { kind: "hand-start", handNo: o.handNo, buttonSeat: button.seat });
  put(sb, o.smallBlind);
  sb.lastAction = { type: "post-sb", amount: sb.bet };
  log(s, { kind: "blind", playerId: sb.id, blind: "sb", amount: sb.bet });
  put(bb, o.bigBlind);
  bb.lastAction = { type: "post-bb", amount: bb.bet };
  log(s, { kind: "blind", playerId: bb.id, blind: "bb", amount: bb.bet });
  s.currentBet = o.bigBlind;

  const dealOrder = clockwiseAfter(s, button.seat);
  for (let r = 0; r < 2; r++) for (const p of dealOrder) p.hole.push(s.deck.shift()!);

  updateTurn(s, bb.seat);
  return s;
}

/** Legal options for `playerId` right now, or null if it is not their turn. */
export function legalActions(s: HandState, playerId: string): LegalActions | null {
  if (!isBetting(s) || s.toActId !== playerId) return null;
  const p = find(s, playerId);
  if (!p) return null;
  const toCall = Math.max(0, s.currentBet - p.bet);
  const callAmount = Math.min(toCall, p.stack);
  const reopened = !p.acted || p.betFacedWhenActed === 0 || s.currentBet - p.betFacedWhenActed >= s.minRaise;
  const opponentCanAct = s.players.some((q) => q !== p && !q.folded && !q.allIn);
  const maxRaiseTo = p.bet + p.stack;
  const target = s.currentBet === 0 ? s.bigBlind : s.currentBet + s.minRaise;
  return {
    canFold: true,
    canCheck: toCall === 0,
    callAmount,
    canCall: toCall > 0,
    canRaise: p.stack > toCall && reopened && opponentCanAct,
    raiseKind: s.currentBet === 0 ? "bet" : "raise",
    minRaiseTo: Math.min(target, maxRaiseTo),
    maxRaiseTo,
  };
}

/** Mutates `s`. Throws EngineError for out-of-turn or illegal moves. Normalises check<->call when toCall is 0, and clamps all-in amounts. */
export function applyAction(s: HandState, playerId: string, action: HoldemAction): void {
  const legal = legalActions(s, playerId);
  if (!legal) throw new EngineError("not your turn");
  const p = find(s, playerId)!;
  let type: HoldemActionType = action.type;
  const toCall = s.currentBet - p.bet;
  if (type === "check" && toCall > 0) throw new EngineError("cannot check: there is a bet to call");
  if (type === "call" && toCall <= 0) type = "check";
  if (type === "bet" && s.currentBet > 0) type = "raise";
  if (type === "raise" && s.currentBet === 0) type = "bet";

  switch (type) {
    case "fold": {
      p.folded = true;
      p.lastAction = { type: "fold" };
      log(s, { kind: "action", playerId, action: "fold", allIn: false });
      break;
    }
    case "check": {
      p.lastAction = { type: "check" };
      log(s, { kind: "action", playerId, action: "check", allIn: false });
      break;
    }
    case "call": {
      const before = p.bet;
      put(p, toCall);
      const amount = p.bet - before;
      p.lastAction = p.allIn ? { type: "all-in", amount: p.bet } : { type: "call", amount: p.bet };
      log(s, { kind: "action", playerId, action: "call", amount, allIn: p.allIn });
      break;
    }
    case "bet":
    case "raise": {
      if (!legal.canRaise) throw new EngineError(`cannot ${type} now`);
      if (typeof action.amount !== "number" || !Number.isInteger(action.amount)) throw new EngineError("amount must be an integer");
      const to = Math.min(action.amount, legal.maxRaiseTo);
      if (to < legal.minRaiseTo && to !== legal.maxRaiseTo) throw new EngineError(`minimum is ${legal.minRaiseTo}`);
      if (to <= s.currentBet) throw new EngineError("amount must exceed the current bet");
      const increment = to - s.currentBet;
      put(p, to - p.bet);
      if (increment >= s.minRaise) {
        s.minRaise = increment;
        s.lastAggressorSeat = p.seat;
        for (const q of s.players) if (q !== p) q.acted = false;
      }
      s.currentBet = to;
      p.lastAction = p.allIn ? { type: "all-in", amount: to } : { type, amount: to };
      log(s, { kind: "action", playerId, action: type, amount: to, allIn: p.allIn });
      break;
    }
    default:
      throw new EngineError(`unknown action ${String(type)}`);
  }
  p.acted = true;
  p.betFacedWhenActed = s.currentBet;
  updateTurn(s, p.seat);
}

/** Fold a player out of turn (they left the table). If it was their turn, behaves like a normal fold. No-op if already folded / not in hand. */
export function forceFold(s: HandState, playerId: string): void {
  const p = find(s, playerId);
  if (!p || p.folded || s.street === "complete" || s.street === "showdown") return;
  if (s.toActId === playerId) {
    applyAction(s, playerId, { type: "fold" });
    return;
  }
  p.folded = true;
  p.lastAction = { type: "fold" };
  log(s, { kind: "action", playerId, action: "fold", allIn: false });
  if (s.toActId !== null && roundClosed(s)) s.toActId = null;
}

/** True when the betting round is closed (or only one player remains, or all-in runout) and the hand is not complete. */
export function needsAdvance(s: HandState): boolean {
  return isBetting(s) && s.toActId === null;
}

/** Performs exactly one step: collect bets into pots and deal the next street (setting toActId, or leaving it null for an all-in runout), or settle the hand (showdown/uncontested) and set street = "complete". */
/** Once the hand is over, a player may turn their hole cards face up for everyone (folded or not). */
export function showHand(s: HandState, playerId: string): void {
  if (s.street !== "complete") throw new EngineError("You can show your cards once the hand is over.");
  const p = s.players.find((x) => x.id === playerId);
  if (!p) throw new EngineError("You weren't dealt into this hand.");
  if (p.shown) return;
  p.shown = true;
  const handName = evaluate([...p.hole, ...s.board]).name;
  log(s, { kind: "show", playerId, cards: [...p.hole], handName });
  if (s.result) {
    s.result.shown[playerId] = [...p.hole];
    s.result.handNames[playerId] = handName;
  }
}

export function advance(s: HandState): void {
  if (!needsAdvance(s)) return;
  const finalAggressor = s.lastAggressorSeat;
  const wasStreet = s.street;
  endStreet(s);
  if (live(s).length === 1) {
    awardUncontested(s);
    return;
  }
  if (wasStreet === "river") {
    showdown(s, finalAggressor);
    return;
  }
  const runout = able(s).length <= 1;
  if (runout) {
    for (const p of live(s)) p.shown = true;
    dealStreet(s);
    s.toActId = null;
    return;
  }
  dealStreet(s);
  const first = fromButton(s).find((p) => !p.folded && !p.allIn)!;
  s.toActId = roundClosed(s) ? null : first.id;
}

/** The move to make when the actor times out: check if legal, else fold. */
export function timeoutAction(s: HandState, playerId: string): HoldemAction {
  const legal = legalActions(s, playerId);
  return legal?.canCheck ? { type: "check" } : { type: "fold" };
}

/** Final stacks by player id (valid once street === "complete"; live stacks otherwise). */
export function stacksOf(s: HandState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of s.players) out[p.id] = p.stack;
  return out;
}

/** Viewer-specific projection. Hides deck, burns and other players' hole cards unless shown. `viewerId` may be a spectator id not in the hand. */
export function handView(s: HandState, viewerId: string): HandView {
  const me = find(s, viewerId);
  return {
    handNo: s.handNo,
    street: s.street,
    board: [...s.board],
    potTotal: s.pots.reduce((a, p) => a + p.amount, 0),
    pots: s.pots.map((p) => ({ amount: p.amount, eligible: [...p.eligible] })),
    currentBet: s.currentBet,
    toActId: s.toActId,
    buttonSeat: s.buttonSeat,
    sbSeat: s.sbSeat,
    bbSeat: s.bbSeat,
    players: s.players.map((p) => ({
      id: p.id, seat: p.seat, stack: p.stack, bet: p.bet, committed: p.committed + p.bet,
      folded: p.folded, allIn: p.allIn,
      lastAction: p.lastAction ? { ...p.lastAction } : null,
      cards: p.id === viewerId || p.shown ? [...p.hole] : null,
    })),
    result: s.result ? JSON.parse(JSON.stringify(s.result)) : null,
    log: s.log.map((e) => ({ ...e })),
    you: me ? { id: me.id, cards: [...me.hole], legal: legalActions(s, me.id) } : null,
  };
}

export type { HoldemActionType };
