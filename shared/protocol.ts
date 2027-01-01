/**
 * Socket.IO contract between client and server. Game-agnostic: game state
 * and actions travel as `unknown` here and are typed by each game's own
 * module (see shared/holdem/types.ts).
 */

export type GameId = "holdem" | "bluff" | "joker";

export const CODE_LENGTH = 6;
/** Room codes avoid look-alike characters (0/O, 1/I/L). */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const MAX_NAME = 16;
export const MAX_CHAT = 200;

export interface RoomPlayer {
  id: string;
  name: string;
  /** 0..maxPlayers-1, clockwise. */
  seat: number;
  /** Index into the client avatar palette. */
  avatar: number;
  isHost: boolean;
  connected: boolean;
  /** Computer player run by the server. Sees only its own view, like a person would. */
  bot?: boolean;
}

export interface ChatMessage {
  id: number;
  ts: number;
  kind: "chat" | "system";
  playerId?: string;
  name?: string;
  text: string;
  /** When true, a system notice is also shown inside the chat feed (not just as a toast). */
  showInChat?: boolean;
}

export interface JoinRequestView {
  id: string;
  name: string;
  /** Epoch ms when the guest asked to join. */
  at: number;
}

export interface RoomView {
  code: string;
  gameId: GameId;
  tableName: string;
  hostId: string;
  /** Game-specific settings object (e.g. HoldemSettings). */
  settings: unknown;
  maxPlayers: number;
  players: RoomPlayer[];
  status: "lobby" | "playing";
  chat: ChatMessage[];
  /** True when the server has valid LiveKit voice configuration. */
  voiceEnabled: boolean;
  /** When true, new guests must be admitted by the host before entering. */
  locked: boolean;
  /** Pending admit requests (only populated for the host). */
  joinRequests?: JoinRequestView[];
}

export interface VoiceTokenResult {
  url: string;
  token: string;
  expiresIn: number;
}

/** Between-round auto-deal countdown state (shared by all games). */
export interface AutoDealView {
  /** Epoch ms when the next hand/round auto-deals; null when paused or manual. */
  at: number | null;
  paused: boolean;
  /** Player who paused the countdown, or null when running. */
  pausedBy: string | null;
  /** Remaining milliseconds captured when paused. */
  remainingMs: number | null;
  /** Epoch ms before which the pause cannot be resumed; null when running. */
  resumeAt: number | null;
}

export type Ack<T = {}> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

export interface JoinResult {
  code: string;
  playerId: string;
  /** Secret used to reclaim the seat after a refresh or dropped connection. */
  token: string;
}

export interface JoinPendingResult {
  pending: true;
  code: string;
  tableName: string;
}

export type JoinResponse = JoinResult | JoinPendingResult;

export type JoinDecision =
  | ({ code: string; ok: true } & JoinResult)
  | { code: string; ok: false; error: string };

export interface RoomPeekResult {
  tableName: string;
  gameId: GameId;
  players: number;
  maxPlayers: number;
  status: RoomView["status"];
  locked: boolean;
}

export interface ClientToServer {
  /** `device` is a random id the browser keeps, so a banned player can't simply rejoin. */
  "room:create": (p: { name: string; gameId: GameId; settings: unknown; tableName?: string; device?: string }, ack: Ack<JoinResult>) => void;
  "room:join": (p: { code: string; name: string; token?: string; device?: string }, ack: Ack<JoinResponse>) => void;
  /** Guest cancels a pending admit request while waiting to be let in. */
  "room:cancelJoin": () => void;
  /** Cheap existence check used by the join box before asking for a name. */
  "room:peek": (p: { code: string }, ack: Ack<RoomPeekResult>) => void;
  "room:leave": () => void;
  "room:settings": (p: { settings: unknown; tableName?: string }, ack: Ack) => void;
  /** Host locks or opens the room for new guests. */
  "room:lock": (p: { locked: boolean }, ack: Ack) => void;
  /** Host admits a waiting guest (or everyone waiting when `all: true`). */
  "room:admit": (p: { requestId?: string; all?: boolean }, ack: Ack) => void;
  /** Host declines a waiting guest's request. */
  "room:deny": (p: { requestId: string }, ack: Ack) => void;
  "room:start": (ack: Ack) => void;
  /** Host ends the game and returns everyone to the waiting room. */
  "room:end": (ack: Ack) => void;
  /** Host removes a player; with `ban` they can't come back to this table. */
  "room:kick": (p: { playerId: string; ban?: boolean }, ack: Ack) => void;
  /** Host adds a computer player to a free seat (removed with room:kick). */
  "room:addBot": (ack: Ack) => void;
  /** Host switches the table to another game. Only between hands/rounds; a running table starts the new game at once. */
  "room:switchGame": (p: { gameId: GameId }, ack: Ack) => void;
  "room:rename": (p: { name: string }, ack: Ack) => void;
  /** Acked with an error when the sender is rate limited. */
  "chat:send": (p: { text: string }, ack?: Ack) => void;
  /** A move in the running game (shape defined by the game). */
  "game:action": (action: unknown, ack: Ack) => void;
  /** Non-move requests to the game, e.g. sit out / sit in / rebuy. */
  "game:command": (cmd: { type: string; [k: string]: unknown }, ack: Ack) => void;
  /** Request a short-lived, audio-only LiveKit token for the caller's active seat. */
  "voice:token": (p: { listenOnly?: boolean } | undefined, ack: Ack<VoiceTokenResult>) => void;
  /** Host mutes a player's published microphone track. */
  "voice:mute": (p: { playerId: string }, ack: Ack) => void;
  /** Lightweight round-trip ping check for header latency readout. */
  "net:ping": (ack: () => void) => void;
}

export interface ServerToClient {
  "room:state": (room: RoomView) => void;
  /** Personalised game view for this player (shape defined by the game). */
  "game:state": (view: unknown) => void;
  "chat:message": (msg: ChatMessage) => void;
  "room:kicked": (p: { reason: string }) => void;
  /** Sent to a waiting guest when the host admits or denies them (or the room closes). */
  "room:joinResult": (res: JoinDecision) => void;
}
