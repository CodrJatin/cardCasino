/**
 * Bluff (a.k.a. Cheat / "I doubt it"), Indian table rules:
 * - All cards are dealt out. The round leader plays 1–4 cards face down and claims a rank.
 * - Each next player either plays 1–4 more cards claiming that same rank, passes, or calls
 *   bluff on the play just before them.
 * - Call bluff: the last play is turned over. If it was a lie, the liar picks up the whole pile
 *   and the caller leads the next round. If it was true, the caller picks up the pile and the
 *   truthful player leads.
 * - If everyone passes back to the last player who played, the pile is set aside and that
 *   player leads a new round with any rank.
 * - Empty your hand (and survive the next player's chance to call bluff) to win.
 */
import type { Card, Rank } from "../cards";
import type { AutoDealView } from "../protocol";

export interface BluffSettings {
  /** 1 or 2 decks (2 recommended above 6 players). 0 = automatic. */
  decks: 0 | 1 | 2;
  /** Seconds per turn, 0 = no limit (disconnected players still time out). */
  turnSeconds: number;
  /** Seconds before auto-dealing the next game (5/10/15); 0 = manual. */
  autoDealSeconds: number;
  maxPlayers: number;
}

export const DEFAULT_BLUFF_SETTINGS: BluffSettings = { decks: 0, turnSeconds: 30, autoDealSeconds: 10, maxPlayers: 15 };

/** Most cards one play may put down. */
export const BLUFF_MAX_PLAY = 4;

export type BluffAction =
  | { type: "play"; cards: Card[]; rank?: Rank } // rank required only when leading a round
  | { type: "pass" }
  | { type: "call" };

export type BluffLog =
  | { seq: number; ts: number; kind: "deal"; game: number; decks: number }
  | { seq: number; ts: number; kind: "lead"; playerId: string; rank: Rank; count: number }
  | { seq: number; ts: number; kind: "play"; playerId: string; rank: Rank; count: number }
  | { seq: number; ts: number; kind: "pass"; playerId: string }
  | { seq: number; ts: number; kind: "call"; playerId: string; targetId: string }
  /** The called play turned over: `truthful` says whether it matched the claim. */
  | { seq: number; ts: number; kind: "reveal"; playerId: string; cards: Card[]; rank: Rank; truthful: boolean }
  | { seq: number; ts: number; kind: "pickup"; playerId: string; count: number }
  /** Everyone passed: the pile is set aside. */
  | { seq: number; ts: number; kind: "burn"; count: number; leaderId: string }
  | { seq: number; ts: number; kind: "timeout"; playerId: string }
  | { seq: number; ts: number; kind: "win"; playerId: string };

export interface BluffPlayerView {
  id: string;
  seat: number;
  /** Cards in hand. */
  count: number;
  /** Seated at the table but not in this game (joined mid-game). */
  waiting: boolean;
}

export interface BluffView {
  game: "bluff";
  settings: BluffSettings;
  /** "dealing" briefly before the first turn; "over" after someone wins. */
  phase: "dealing" | "playing" | "over";
  gameNo: number;
  decks: number;
  players: BluffPlayerView[];
  turnId: string | null;
  turnDeadline: number | null;
  serverNow: number;
  /** Rank claimed this round (null when the next play leads a new round). */
  claim: Rank | null;
  /** Cards in the centre pile (face down). */
  pileCount: number;
  /** Size of each play in the current pile, oldest first (for drawing stacked plays). */
  pilePlays: { playerId: string; count: number }[];
  /** The play that can be called right now, if any. */
  lastPlay: { playerId: string; count: number; rank: Rank } | null;
  /** Result of the most recent bluff call (cards shown face up to everyone). Cleared when the next round's first play happens. */
  reveal: { callerId: string; playerId: string; cards: Card[]; rank: Rank; truthful: boolean; pickedUpBy: string } | null;
  /** Players who passed since the last play this round. */
  passed: string[];
  winnerId: string | null;
  /** Between-game auto-deal countdown and pause state. */
  autoDeal: AutoDealView | null;
  /** True when the host could start a new game now. */
  canDeal: boolean;
  log: BluffLog[];
  you: {
    id: string;
    hand: Card[];
    /** It's your turn and you must play (leading a round). */
    mustLead: boolean;
    canPlay: boolean;
    canPass: boolean;
    canCall: boolean;
    maxCards: number;
  } | null;
}
