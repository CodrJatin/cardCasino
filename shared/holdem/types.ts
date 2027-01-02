import type { Card } from "../cards";
import type { AutoDealView } from "../protocol";

/* =====================================================================
   Texas Hold'em contract (server <-> client).
   Amounts are integer chips. Bet amounts are "to" totals for the
   current street (raise TO 120, not raise BY 120).
   ===================================================================== */

export interface HoldemSettings {
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
  /** Seconds to act; 0 = no limit (disconnected players still time out after 20s). */
  turnSeconds: number;
  /** Seconds before auto-dealing the next hand (5/10/15); 0 = manual. */
  autoDealSeconds: number;
  maxPlayers: number;
  /** Default for the beginner helpers; each player can toggle locally. */
  beginnerHelp: boolean;
  /** Busted players may take a fresh starting stack between hands. */
  allowRebuy: boolean;
}

export const DEFAULT_HOLDEM_SETTINGS: HoldemSettings = {
  startingStack: 2000,
  smallBlind: 10,
  bigBlind: 20,
  turnSeconds: 30,
  autoDealSeconds: 10,
  maxPlayers: 15,
  beginnerHelp: true,
  allowRebuy: true,
};

export type HoldemActionType = "fold" | "check" | "call" | "bet" | "raise";

/** What a client sends. `amount` = total to put in this street for bet/raise (all-in = committed-this-street + stack). */
export interface HoldemAction {
  type: HoldemActionType;
  amount?: number;
}

/** A host's change to someone's chips. `target` is a player id or "all". */
export interface ChipChange {
  target: "all" | string;
  mode: "add" | "deduct" | "set";
  amount: number;
}

/** Commands outside the betting flow. */
export type HoldemCommand =
  | { type: "sit-out" }
  | { type: "sit-in" }
  | { type: "rebuy" }
  | { type: "show" }
  | { type: "deal" }
  | { type: "pause" }
  | { type: "resume" }
  /** Applies at once between hands; during a hand it's saved and applies when the hand ends. */
  | ({ type: "adjust-chips" } & ChipChange)
  /** Drop a saved change, or all of them when there's no target. */
  | { type: "cancel-chips"; target?: "all" | string };

export type Street = "preflop" | "flop" | "turn" | "river" | "showdown" | "complete";

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  /** Chips needed to call (already capped at the player's stack). 0 when checking is possible. */
  callAmount: number;
  canCall: boolean;
  /** True if the player may bet/raise (false e.g. when facing an incomplete all-in raise after already acting). */
  canRaise: boolean;
  /** "bet" if nobody has bet this street, else "raise". */
  raiseKind: "bet" | "raise";
  /** Smallest legal bet/raise-to total (capped at maxRaiseTo, which is then an all-in). */
  minRaiseTo: number;
  /** Bet+stack: going all-in. */
  maxRaiseTo: number;
}

export type LastAction =
  | { type: HoldemActionType | "all-in"; amount?: number }
  | { type: "post-sb" | "post-bb"; amount: number }
  | null;

export interface HandPlayerView {
  id: string;
  seat: number;
  /** Chips behind (not counting the current bet). */
  stack: number;
  /** Chips put in on the current street. */
  bet: number;
  /** Chips put in over the whole hand. */
  committed: number;
  folded: boolean;
  allIn: boolean;
  /** Last action on the current street (reset when a new street is dealt). */
  lastAction: LastAction;
  /** Own hole cards, or anyone's cards once shown (at showdown, or by choice after the hand); otherwise null. */
  cards: Card[] | null;
}

export interface PotView {
  amount: number;
  eligible: string[];
}

export interface PotWinner {
  id: string;
  amount: number;
  potIndex: number;
  /** e.g. "Flush" — null when won uncontested. */
  handName: string | null;
  /** Best five cards — null when won uncontested. */
  best: Card[] | null;
}

export interface HandResult {
  uncontested: boolean;
  winners: PotWinner[];
  /** Hole cards revealed at showdown or shown after the hand, by player id. */
  shown: Record<string, Card[]>;
  /** Hand name for every revealed player. */
  handNames: Record<string, string>;
  /** Pots as finally awarded (side pots included). */
  pots: PotView[];
}

export type LogEntry =
  | { seq: number; ts: number; kind: "hand-start"; handNo: number; buttonSeat: number }
  | { seq: number; ts: number; kind: "blind"; playerId: string; blind: "sb" | "bb"; amount: number }
  | { seq: number; ts: number; kind: "action"; playerId: string; action: HoldemActionType; amount?: number; allIn: boolean }
  | { seq: number; ts: number; kind: "street"; street: "flop" | "turn" | "river"; cards: Card[] }
  | { seq: number; ts: number; kind: "return"; playerId: string; amount: number }
  | { seq: number; ts: number; kind: "show"; playerId: string; cards: Card[]; handName: string }
  | { seq: number; ts: number; kind: "win"; playerId: string; amount: number; handName: string | null; potIndex: number };

/** Hand-level view produced by the engine for one viewer. */
export interface HandView {
  handNo: number;
  street: Street;
  board: Card[];
  /** Chips already collected into pots (does not include current street bets). */
  potTotal: number;
  /** Pots built so far (main first). Current-street bets are not included until the street ends. */
  pots: PotView[];
  currentBet: number;
  toActId: string | null;
  buttonSeat: number;
  sbSeat: number;
  bbSeat: number;
  players: HandPlayerView[];
  result: HandResult | null;
  log: LogEntry[];
  /** Only filled for the viewer. */
  you: { id: string; cards: Card[] | null; legal: LegalActions | null } | null;
}

export type SeatStatus = "playing" | "waiting" | "sitting-out" | "busted";

/** Full game view sent on "game:state". */
export interface HoldemView {
  game: "holdem";
  settings: HoldemSettings;
  /** idle: not enough players / paused; hand: a hand is running; between: showing results before the next hand. */
  phase: "idle" | "hand" | "between";
  /** Table stacks for every seated player (live hand stack for players in the hand). */
  stacks: Record<string, number>;
  status: Record<string, SeatStatus>;
  /** Epoch ms when the current actor times out; null = no limit. */
  turnDeadline: number | null;
  /** Server clock at send time, so clients can correct for skew. */
  serverNow: number;
  /** Epoch ms when the next hand starts (phase "between"). */
  nextHandAt: number | null;
  /** Between-hand auto-deal countdown and pause state. */
  autoDeal: AutoDealView | null;
  /** Chip changes waiting for this hand to end (at most one per target, "all" first). Only the host gets these. */
  chipQueue: ChipChange[];
  /** True when the host could deal a new hand right now (between hands, 2+ players with chips). */
  canDeal: boolean;
  /** Current hand, or the last finished hand while phase is "between". */
  hand: HandView | null;
}
