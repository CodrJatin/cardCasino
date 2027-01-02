import type { GameId, RoomPlayer, TableLive } from "../../shared/protocol";

/** Raised for illegal moves; the message is shown to the player. */
export class GameError extends Error {}

/** What a table gives a running game. */
export interface GameHost {
  /** Players sitting at this table (seat, name, connection). */
  players(): RoomPlayer[];
  /** Ask the room to push fresh game views to every player. */
  emitState(): void;
  /** Post a system line into the table chat (pass `showInChat` to also show it in the chat feed). */
  systemMessage(text: string, showInChat?: boolean): void;
  /** Current host's player id (the host confirms each new hand/round). */
  hostId(): string;
  /** Someone who stood up has chips waiting again: ask them back. */
  seatRefilled?(playerId: string): void;
}

/** What a bot wants to do, and how long a person would take to decide. */
export interface BotDecision {
  move: { kind: "action"; payload: unknown } | { kind: "command"; payload: { type: string; [k: string]: unknown } };
  thinkMs: number;
  /**
   * Identifies the situation being decided (e.g. "hand 4, log length 17"). When the timer fires
   * the room asks again; if the key changed, the bot re-thinks instead of acting on a stale plan.
   */
  key: string;
}

/**
 * Decides for a computer player. Receives exactly what that player's client would receive
 * (viewFor(botId)), so bots never see other hands. `mem` persists per bot for the whole game:
 * keep updates idempotent, `decide` can be called more than once for the same view.
 */
export interface BotBrain {
  decide(view: unknown, meId: string, mem: Record<string, any>): BotDecision | null;
}

/** A running game at one table. All methods are synchronous; timers are owned by the instance. */
export interface GameInstance {
  /** What this person may see. Anyone without a seat gets public information only. */
  viewFor(playerId: string): unknown;
  /** Public one-line progress for people looking at the room floor. */
  live(): TableLive;
  handleAction(playerId: string, action: unknown): void;
  handleCommand(playerId: string, cmd: { type: string; [k: string]: unknown }): void;
  playerJoined(p: RoomPlayer): void;
  /** With `keep`, games with chips hold on to the player's stack for when they come back. */
  playerLeft(playerId: string, keep?: boolean): void;
  /** People whose stack is being kept (games without chips have none). */
  kept?(): string[];
  /** Drop a kept stack for good. */
  forget?(playerId: string): void;
  playerConnection(playerId: string, connected: boolean): void;
  /** Host changed settings mid-game (applied from the next hand). */
  updateSettings(settings: unknown): void;
  /** True while a hand/round is being played; the host can only switch games when this is false. */
  midRound(): boolean;
  dispose(): void;
}

export interface GameModule<S = unknown> {
  id: GameId;
  minPlayers: number;
  maxPlayers: number;
  defaultSettings: S;
  /** Validate/clamp untrusted settings from a client. Never throws; falls back to defaults. */
  sanitizeSettings(input: unknown): S;
  /** Max seats implied by the settings. */
  seatsFor(settings: S): number;
  create(host: GameHost, settings: S): GameInstance;
  /** Optional computer-player logic. Games without one cannot have bots. */
  bot?: BotBrain;
}
