import type { GameId, RoomPlayer } from "../../shared/protocol";

/** Raised for illegal moves; the message is shown to the player. */
export class GameError extends Error {}

/** What a room gives a running game. */
export interface GameHost {
  /** Current room players (seat, name, connection). */
  players(): RoomPlayer[];
  /** Ask the room to push fresh game views to every player. */
  emitState(): void;
  /** Post a system line into the table chat. */
  systemMessage(text: string): void;
}

/** A running game in one room. All methods are synchronous; timers are owned by the instance. */
export interface GameInstance {
  viewFor(playerId: string): unknown;
  handleAction(playerId: string, action: unknown): void;
  handleCommand(playerId: string, cmd: { type: string; [k: string]: unknown }): void;
  playerJoined(p: RoomPlayer): void;
  playerLeft(playerId: string): void;
  playerConnection(playerId: string, connected: boolean): void;
  /** Host changed settings mid-game (applied from the next hand). */
  updateSettings(settings: unknown): void;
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
}
