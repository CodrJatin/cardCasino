/**
 * Joker (Old Maid style):
 * - A 52-card deck plus one joker is dealt out. Everyone throws away their pairs (two cards of
 *   the same rank) face up.
 * - On your turn, take one face-down card from the next player who still has cards. If it pairs
 *   with one of yours, both are thrown away.
 * - Players who run out of cards are safe. The last player left holding the joker loses.
 */
import type { AnyCard, Card } from "../cards";
import type { AutoDealView } from "../protocol";

export interface JokerSettings {
  turnSeconds: number;
  /** Seconds before auto-dealing the next game (5/10/15); 0 = manual. */
  autoDealSeconds: number;
  maxPlayers: number;
}

export const DEFAULT_JOKER_SETTINGS: JokerSettings = { turnSeconds: 20, autoDealSeconds: 10, maxPlayers: 15 };

export type JokerAction =
  /** Take the card at `index` (0-based, left to right as the target holds them) from the target. */
  | { type: "draw"; index: number }
  /** Shuffle your own hand so the next player can't track where a card is. */
  | { type: "shuffle" }
  /** Move a card in your own hand (from index -> to index). */
  | { type: "move"; from: number; to: number };

export type JokerLog =
  | { seq: number; ts: number; kind: "deal"; game: number }
  /** Pairs thrown away when the cards were dealt. */
  | { seq: number; ts: number; kind: "opening-pairs"; playerId: string; pairs: [Card, Card][] }
  | { seq: number; ts: number; kind: "draw"; playerId: string; fromId: string; index: number; paired: [Card, Card] | null }
  | { seq: number; ts: number; kind: "shuffle"; playerId: string }
  | { seq: number; ts: number; kind: "safe"; playerId: string; place: number }
  | { seq: number; ts: number; kind: "timeout"; playerId: string }
  | { seq: number; ts: number; kind: "lose"; playerId: string };

export interface JokerPlayerView {
  id: string;
  seat: number;
  count: number;
  /** 1 = first to run out of cards. Null while still playing. */
  place: number | null;
  waiting: boolean;
}

export interface JokerView {
  game: "joker";
  settings: JokerSettings;
  phase: "dealing" | "playing" | "over";
  gameNo: number;
  players: JokerPlayerView[];
  /** Whose turn it is to draw, and who they draw from. */
  turnId: string | null;
  targetId: string | null;
  turnDeadline: number | null;
  serverNow: number;
  /** Most recent draw (for animating a card moving between players). `card` is only filled for the two players involved. */
  lastDraw: { seq: number; playerId: string; fromId: string; index: number; card: AnyCard | null; paired: [Card, Card] | null } | null;
  /** Pairs thrown away so far this game (face up), newest last. */
  discards: [Card, Card][];
  loserId: string | null;
  autoDeal: AutoDealView | null;
  canDeal: boolean;
  log: JokerLog[];
  you: { id: string; hand: AnyCard[]; canDraw: boolean } | null;
}
