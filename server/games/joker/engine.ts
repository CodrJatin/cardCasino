/**
 * Joker (Old Maid) rules engine: pure state, no timers. Rules: see shared/joker/types.ts.
 */
import { freshDeck, isJoker, rankOf, type AnyCard, type Card } from "../../../shared/cards";
import type { JokerAction, JokerLog } from "../../../shared/joker/types";
import { GameError } from "../types";

export interface JokerState {
  gameNo: number;
  /** Player ids in seat order. */
  order: string[];
  hands: Record<string, AnyCard[]>;
  /** Finishing order (safe players), first = first out. */
  safe: string[];
  turnId: string | null;
  discards: [Card, Card][];
  lastDraw: { seq: number; playerId: string; fromId: string; index: number; card: AnyCard; paired: [Card, Card] | null } | null;
  loserId: string | null;
  log: JokerLog[];
  seq: number;
  /** Shuffle rate limit per player: when they last shuffled, and how many times since the last draw. */
  shuffles: Record<string, { at: number; n: number }>;
}

/** At most one shuffle per player per this many ms... */
export const SHUFFLE_COOLDOWN_MS = 1500;
/** ...and at most this many shuffles per player between two draws. */
export const MAX_SHUFFLES_PER_DRAW = 3;

type LogInput = JokerLog extends infer E ? (E extends JokerLog ? Omit<E, "seq" | "ts"> : never) : never;
function log(s: JokerState, e: LogInput): void {
  s.seq += 1;
  s.log.push({ ...e, seq: s.seq, ts: Date.now() } as JokerLog);
}

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pull every pair (same rank) out of a hand. Returns the pairs; the hand keeps singles in order. */
function removePairs(hand: AnyCard[]): [Card, Card][] {
  const pairs: [Card, Card][] = [];
  const keep: AnyCard[] = [];
  for (const c of hand) {
    if (isJoker(c)) {
      keep.push(c);
      continue;
    }
    const i = keep.findIndex((k) => !isJoker(k) && rankOf(k as Card) === rankOf(c));
    if (i >= 0) pairs.push([keep.splice(i, 1)[0] as Card, c]);
    else keep.push(c);
  }
  hand.splice(0, hand.length, ...keep);
  return pairs;
}

const active = (s: JokerState) => s.order.filter((id) => s.hands[id].length > 0);

/** Next player after `id` (clockwise) who still has cards, excluding `id`. */
function nextWithCards(s: JokerState, id: string): string | null {
  const n = s.order.length;
  const start = s.order.indexOf(id);
  for (let k = 1; k < n; k++) {
    const p = s.order[(start + k) % n];
    if (s.hands[p].length > 0) return p;
  }
  return null;
}

/** Who `id` draws from: the next player who still has cards. */
export const targetOf = (s: JokerState, id: string) => nextWithCards(s, id);

function markSafe(s: JokerState, id: string): void {
  if (s.hands[id].length === 0 && !s.safe.includes(id)) {
    s.safe.push(id);
    log(s, { kind: "safe", playerId: id, place: s.safe.length });
  }
}

/** End the game if only one player has cards left (they hold the joker). */
function checkOver(s: JokerState): boolean {
  const left = active(s);
  if (left.length <= 1) {
    s.turnId = null;
    s.loserId = left[0] ?? null;
    if (s.loserId) log(s, { kind: "lose", playerId: s.loserId });
    return true;
  }
  return false;
}

export function deal(o: { players: string[]; gameNo: number; rng: () => number }): JokerState {
  if (o.players.length < 2) throw new GameError("Joker needs at least two players.");
  const deck = shuffled<AnyCard>([...freshDeck(), "XR"], o.rng);
  const hands: Record<string, AnyCard[]> = Object.fromEntries(o.players.map((id) => [id, []]));
  const first = (o.gameNo - 1) % o.players.length;
  deck.forEach((c, i) => hands[o.players[(first + i) % o.players.length]].push(c));
  const s: JokerState = { gameNo: o.gameNo, order: o.players.slice(), hands, safe: [], turnId: null, discards: [], lastDraw: null, loserId: null, log: [], seq: 0, shuffles: {} };
  log(s, { kind: "deal", game: o.gameNo });
  for (const id of o.players) {
    const pairs = removePairs(hands[id]);
    hands[id] = shuffled(hands[id], o.rng);
    if (pairs.length) {
      s.discards.push(...pairs);
      log(s, { kind: "opening-pairs", playerId: id, pairs });
    }
  }
  for (const id of o.players) markSafe(s, id);
  if (!checkOver(s)) {
    const starter = o.players[first];
    s.turnId = s.hands[starter].length ? starter : nextWithCards(s, starter);
  }
  return s;
}

/** `now` is the server clock (ms), only used to rate-limit shuffles. */
export function apply(s: JokerState, id: string, a: JokerAction, rng: () => number, now = Date.now()): void {
  if (s.loserId !== null || s.turnId === null) throw new GameError("The game is over.");
  const hand = s.hands[id];
  if (!hand) throw new GameError("You're not in this game.");

  if (a.type === "shuffle") {
    if (hand.length < 2) return;
    const lim = s.shuffles[id];
    if (lim && now - lim.at < SHUFFLE_COOLDOWN_MS) throw new GameError("You just shuffled.");
    if (lim && lim.n >= MAX_SHUFFLES_PER_DRAW) throw new GameError("That's enough shuffling until the next card is taken.");
    s.shuffles[id] = { at: now, n: (lim?.n ?? 0) + 1 };
    s.hands[id] = shuffled(hand, rng);
    log(s, { kind: "shuffle", playerId: id });
    return;
  }
  if (a.type === "move") {
    const { from, to } = a;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= hand.length || to >= hand.length) throw new GameError("Invalid move.");
    const [c] = hand.splice(from, 1);
    hand.splice(to, 0, c);
    return;
  }
  if (a.type !== "draw") throw new GameError("Invalid action.");
  if (s.turnId !== id) throw new GameError("It's not your turn.");
  const fromId = targetOf(s, id);
  if (!fromId) throw new GameError("There's nobody to draw from.");
  const from = s.hands[fromId];
  if (!Number.isInteger(a.index) || a.index < 0 || a.index >= from.length) throw new GameError("Pick one of their cards.");

  const [card] = from.splice(a.index, 1);
  let paired: [Card, Card] | null = null;
  if (!isJoker(card)) {
    const i = hand.findIndex((c) => !isJoker(c) && rankOf(c as Card) === rankOf(card as Card));
    if (i >= 0) {
      paired = [hand.splice(i, 1)[0] as Card, card as Card];
      s.discards.push(paired);
    }
  }
  // A drawn card that doesn't pair goes to a random spot, so nobody can track it by position.
  if (!paired) hand.splice(Math.floor(rng() * (hand.length + 1)), 0, card);
  log(s, { kind: "draw", playerId: id, fromId, index: a.index, paired });
  // Any draw resets everyone's shuffle count (the cooldown still applies).
  for (const p of Object.keys(s.shuffles)) s.shuffles[p].n = 0;
  s.lastDraw = { seq: s.seq, playerId: id, fromId, index: a.index, card, paired };
  markSafe(s, fromId);
  markSafe(s, id);
  if (checkOver(s)) return;
  // The player who was just drawn from goes next (if they still have cards), else the next one round.
  s.turnId = s.hands[fromId].length > 0 ? fromId : nextWithCards(s, id) ?? null;
  if (s.turnId && s.hands[s.turnId].length === 0) s.turnId = nextWithCards(s, s.turnId);
}

export function timeoutAction(s: JokerState, id: string, rng: () => number): JokerAction {
  const t = targetOf(s, id);
  return { type: "draw", index: t ? Math.floor(rng() * s.hands[t].length) : 0 };
}

export function removePlayer(s: JokerState, id: string): void {
  const i = s.order.indexOf(id);
  if (i < 0 || s.loserId !== null) return;
  const hand = s.hands[id];
  const wasTurn = s.turnId === id;
  const next = nextWithCards(s, id);
  // Their cards go to the next player with cards (pairs are thrown away), so the joker stays in play.
  if (next && hand.length) {
    s.hands[next].push(...hand);
    const pairs = removePairs(s.hands[next]);
    s.discards.push(...pairs);
    markSafe(s, next);
  }
  s.order.splice(i, 1);
  delete s.hands[id];
  s.safe = s.safe.filter((p) => p !== id);
  if (checkOver(s)) return;
  if (wasTurn || !s.turnId || !s.hands[s.turnId]?.length) s.turnId = next && s.hands[next].length ? next : active(s)[0] ?? null;
}

export function view(s: JokerState, viewer: string) {
  const ld = s.lastDraw;
  return {
    players: s.order.map((id) => ({ id, count: s.hands[id].length, place: s.safe.includes(id) ? s.safe.indexOf(id) + 1 : null })),
    turnId: s.turnId,
    targetId: s.turnId ? targetOf(s, s.turnId) : null,
    // Only the two players involved know which card moved (unless it paired and was thrown away face up).
    lastDraw: ld ? { ...ld, card: ld.playerId === viewer || ld.fromId === viewer || ld.paired ? ld.card : null } : null,
    discards: s.discards,
    loserId: s.loserId,
    log: s.log,
    you: s.hands[viewer] ? { id: viewer, hand: s.hands[viewer].slice(), canDraw: s.turnId === viewer } : null,
  };
}
