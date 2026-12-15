/**
 * Bluff rules engine: pure state, no timers or IO (module.ts adds those).
 * Rules: see shared/bluff/types.ts.
 */
import { RANKS, freshDeck, rankOf, type Card, type Rank } from "../../../shared/cards";
import { BLUFF_MAX_PLAY, type BluffAction, type BluffLog, type BluffView } from "../../../shared/bluff/types";
import { GameError } from "../types";

interface Play {
  playerId: string;
  cards: Card[];
  rank: Rank;
}

export interface BluffState {
  gameNo: number;
  decks: number;
  /** Player ids in seat order. */
  order: string[];
  hands: Record<string, Card[]>;
  /** Plays in the current round, oldest first. */
  pile: Play[];
  claim: Rank | null;
  turnId: string | null;
  /** The most recent play can still be called. */
  callable: boolean;
  passed: string[];
  /** Emptied their hand; wins unless the next player catches a lie. */
  pendingWin: string | null;
  winnerId: string | null;
  reveal: BluffView["reveal"];
  log: BluffLog[];
  seq: number;
}

type LogInput = BluffLog extends infer E ? (E extends BluffLog ? Omit<E, "seq" | "ts"> : never) : never;
function log(s: BluffState, e: LogInput): void {
  s.seq += 1;
  s.log.push({ ...e, seq: s.seq, ts: Date.now() } as BluffLog);
}

export function shuffled<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const sortHand = (cards: Card[]) => cards.sort((a, b) => RANKS.indexOf(rankOf(a)) - RANKS.indexOf(rankOf(b)) || a.localeCompare(b));

export function deal(o: { players: string[]; gameNo: number; decks: number; rng: () => number }): BluffState {
  if (o.players.length < 2) throw new GameError("Bluff needs at least two players.");
  let deck: Card[] = [];
  for (let d = 0; d < o.decks; d++) deck = deck.concat(freshDeck());
  deck = shuffled(deck, o.rng);
  const hands: Record<string, Card[]> = Object.fromEntries(o.players.map((id) => [id, []]));
  // Deal from the player after this game's dealer, round the table.
  const first = (o.gameNo - 1) % o.players.length;
  deck.forEach((c, i) => hands[o.players[(first + i) % o.players.length]].push(c));
  for (const id of o.players) sortHand(hands[id]);
  const s: BluffState = {
    gameNo: o.gameNo,
    decks: o.decks,
    order: o.players.slice(),
    hands,
    pile: [],
    claim: null,
    turnId: o.players[first],
    callable: false,
    passed: [],
    pendingWin: null,
    winnerId: null,
    reveal: null,
    log: [],
    seq: 0,
  };
  log(s, { kind: "deal", game: o.gameNo, decks: o.decks });
  return s;
}

const pileCount = (s: BluffState) => s.pile.reduce((n, p) => n + p.cards.length, 0);

/** Next player after `id` in seat order (skipping nobody: only the pending winner has no cards and the game ends then). */
function nextAfter(s: BluffState, id: string): string {
  const i = s.order.indexOf(id);
  return s.order[(i + 1) % s.order.length];
}

function win(s: BluffState, id: string): void {
  s.winnerId = id;
  s.turnId = null;
  s.callable = false;
  s.pendingWin = null;
  log(s, { kind: "win", playerId: id });
}

/** Someone acted without catching the pending winner in a lie: they win. */
function settlePendingWin(s: BluffState): boolean {
  if (s.pendingWin) {
    win(s, s.pendingWin);
    return true;
  }
  return false;
}

/**
 * Hand the turn to `next`, unless the turn has come back round to whoever played last
 * (everyone else passed): then the pile is set aside and they lead a new round.
 */
function moveTo(s: BluffState, next: string): void {
  const last = s.pile[s.pile.length - 1];
  const lastHere = !!last && s.order.includes(last.playerId);
  if (s.claim !== null && ((lastHere && next === last.playerId) || s.passed.length >= s.order.length)) {
    const leader = lastHere ? last.playerId : next;
    log(s, { kind: "burn", count: pileCount(s), leaderId: leader });
    newRound(s, leader);
    s.reveal = null;
  } else {
    s.turnId = next;
  }
}

/** Start a new round led by `leader` (with an empty pile). */
function newRound(s: BluffState, leader: string): void {
  s.pile = [];
  s.claim = null;
  s.callable = false;
  s.passed = [];
  s.turnId = leader;
}

export function legal(s: BluffState, id: string) {
  const myTurn = !s.winnerId && s.turnId === id;
  const mustLead = myTurn && s.claim === null;
  const last = s.pile[s.pile.length - 1];
  return {
    mustLead,
    canPlay: myTurn && (s.hands[id]?.length ?? 0) > 0,
    canPass: myTurn && !mustLead,
    canCall: myTurn && s.callable && !!last && last.playerId !== id,
    maxCards: BLUFF_MAX_PLAY,
  };
}

/** Remove `cards` from `hand` (multiset); throws if any is missing. */
function takeFrom(hand: Card[], cards: Card[]): void {
  const copy = hand.slice();
  for (const c of cards) {
    const i = copy.indexOf(c);
    if (i < 0) throw new GameError("You don't have those cards.");
    copy.splice(i, 1);
  }
  hand.splice(0, hand.length, ...copy);
}

export function apply(s: BluffState, id: string, a: BluffAction): void {
  if (s.winnerId) throw new GameError("The game is over.");
  if (s.turnId !== id) throw new GameError("It's not your turn.");
  const L = legal(s, id);
  const hand = s.hands[id];

  if (a.type === "play") {
    if (!L.canPlay) throw new GameError("You can't play now.");
    const n = a.cards.length;
    if (n < 1 || n > L.maxCards) throw new GameError(`Play between 1 and ${L.maxCards} cards.`);
    let rank = s.claim;
    if (L.mustLead) {
      if (!a.rank || !RANKS.includes(a.rank)) throw new GameError("Say which rank you're playing.");
      rank = a.rank;
    }
    takeFrom(hand, a.cards);
    // A new play means nobody caught the pending winner.
    if (settlePendingWin(s)) {
      hand.push(...a.cards);
      sortHand(hand);
      return;
    }
    s.reveal = null;
    s.claim = rank;
    s.pile.push({ playerId: id, cards: a.cards.slice(), rank: rank! });
    s.callable = true;
    s.passed = [];
    log(s, { kind: L.mustLead ? "lead" : "play", playerId: id, rank: rank!, count: n });
    if (hand.length === 0) s.pendingWin = id;
    s.turnId = nextAfter(s, id);
    return;
  }

  if (a.type === "pass") {
    if (!L.canPass) throw new GameError("You have to play a card to start the round.");
    log(s, { kind: "pass", playerId: id });
    if (settlePendingWin(s)) return;
    s.passed.push(id);
    moveTo(s, nextAfter(s, id));
    return;
  }

  if (a.type === "call") {
    if (!L.canCall) throw new GameError("There's nothing to call.");
    const last = s.pile[s.pile.length - 1];
    const truthful = last.cards.every((c) => rankOf(c) === last.rank);
    log(s, { kind: "call", playerId: id, targetId: last.playerId });
    log(s, { kind: "reveal", playerId: last.playerId, cards: last.cards.slice(), rank: last.rank, truthful });
    const loser = truthful ? id : last.playerId;
    const all = s.pile.flatMap((p) => p.cards);
    s.hands[loser].push(...all);
    sortHand(s.hands[loser]);
    log(s, { kind: "pickup", playerId: loser, count: all.length });
    s.reveal = { callerId: id, playerId: last.playerId, cards: last.cards.slice(), rank: last.rank, truthful, pickedUpBy: loser };
    const pending = s.pendingWin;
    s.pendingWin = null;
    // Truthful last cards: that player wins outright.
    if (truthful && pending === last.playerId) return win(s, last.playerId);
    newRound(s, truthful ? last.playerId : id);
    return;
  }
  throw new GameError("Invalid action.");
}

/** What a timed-out player does: lead their lowest card honestly, otherwise pass. */
export function timeoutAction(s: BluffState, id: string): BluffAction {
  const L = legal(s, id);
  if (L.mustLead) {
    const c = s.hands[id][0];
    return { type: "play", cards: [c], rank: rankOf(c) };
  }
  return { type: "pass" };
}

/** A player left mid-game: their cards leave the game and play continues without them. */
export function removePlayer(s: BluffState, id: string): void {
  const i = s.order.indexOf(id);
  if (i < 0 || s.winnerId) return;
  const wasTurn = s.turnId === id;
  const next = nextAfter(s, id);
  s.order.splice(i, 1);
  delete s.hands[id];
  s.passed = s.passed.filter((p) => p !== id);
  if (s.pendingWin === id) s.pendingWin = null;
  if (s.order.length < 2) {
    if (s.order.length === 1) win(s, s.order[0]);
    return;
  }
  // Their plays stay in the pile but can no longer be called.
  const last = s.pile[s.pile.length - 1];
  if (last?.playerId === id) s.callable = false;
  if (wasTurn) moveTo(s, next);
}

export function view(s: BluffState, viewer: string) {
  const last = s.pile[s.pile.length - 1];
  return {
    players: s.order.map((id) => ({ id, count: s.hands[id].length })),
    turnId: s.turnId,
    claim: s.claim,
    pileCount: pileCount(s),
    pilePlays: s.pile.map((p) => ({ playerId: p.playerId, count: p.cards.length })),
    lastPlay: s.callable && last ? { playerId: last.playerId, count: last.cards.length, rank: last.rank } : null,
    reveal: s.reveal,
    passed: s.passed.slice(),
    winnerId: s.winnerId,
    log: s.log,
    you: s.hands[viewer] ? { id: viewer, hand: s.hands[viewer].slice(), ...legal(s, viewer) } : null,
  };
}
