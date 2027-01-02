/**
 * Socket.IO contract between client and server. Game-agnostic: game state
 * and actions travel as `unknown` here and are typed by each game's own
 * module (see shared/holdem/types.ts).
 */

import type { Card } from "./cards";

export type GameId = "holdem" | "bluff" | "joker";

export const CODE_LENGTH = 6;
/** Room codes avoid look-alike characters (0/O, 1/I/L). */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const MAX_NAME = 16;
export const MAX_CHAT = 200;

/** Most people one room can hold (matches the avatar set, so everyone looks different). */
export const MAX_ROOM_PEOPLE = 20;
/** Most tables open in one room at once. */
export const MAX_TABLES = 5;

/** Someone sitting at a table. Bots belong to a table; people share their id with their RoomMember. */
export interface RoomPlayer {
  id: string;
  name: string;
  /** 0..maxPlayers-1, clockwise. */
  seat: number;
  /** Index into the client avatar palette. */
  avatar: number;
  /** Hosts this table (deals, changes settings). */
  isHost: boolean;
  connected: boolean;
  /** Computer player run by the server. Sees only its own view, like a person would. */
  bot?: boolean;
}

/** A person in the room, whether or not they're sitting at a table. */
export interface RoomMember {
  id: string;
  name: string;
  avatar: number;
  /** Hosts the whole room (lock, admit, remove, ban). */
  isHost: boolean;
  connected: boolean;
  /** Table they have a seat at, if any. You play at one table at a time. */
  playing: string | null;
  /** Table on their screen right now; null means they're on the room floor. */
  at: string | null;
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
  /** Table the sender was at, or the table a notice is about. Absent for room-wide messages. */
  tableId?: string;
}

export interface JoinRequestView {
  id: string;
  name: string;
  /** Epoch ms when the guest asked to join. */
  at: number;
}

/** Public facts about a running game, safe for everyone in the room. */
export interface TableLive {
  /** e.g. "Hand 7" or "Game 2". */
  label: string;
  /** e.g. "Pot 240" or "12 in the pile". */
  detail: string | null;
  /** Whose turn it is. */
  turnId: string | null;
  /** Face-up shared cards, when the game has them. */
  cards?: Card[];
}

export interface TableView {
  /** Room code, repeated so a table can build invite links on its own. */
  code: string;
  id: string;
  /** Number shown to people: "Table 2". */
  no: number;
  tableName: string;
  gameId: GameId;
  hostId: string;
  /** Game-specific settings object (e.g. HoldemSettings). */
  settings: unknown;
  maxPlayers: number;
  players: RoomPlayer[];
  /** Ids of people who stood up but whose chips are being kept for them. */
  kept: string[];
  status: "lobby" | "playing";
  live: TableLive | null;
}

export interface RoomView {
  code: string;
  name: string;
  hostId: string;
  members: RoomMember[];
  tables: TableView[];
  chat: ChatMessage[];
  /** True when the server has valid LiveKit voice configuration. */
  voiceEnabled: boolean;
  /** When true, new guests must be admitted by the host before entering. */
  locked: boolean;
  /** Pending admit requests (only populated for the host). */
  joinRequests?: JoinRequestView[];
}

/** Asks someone to come to a table. Stays on screen until answered. */
export interface Nudge {
  tableId: string;
  /** "call": someone is gathering people. "chips": your kept seat has chips again. */
  kind: "call" | "chips";
  text: string;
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
  roomName: string;
}

export type JoinResponse = JoinResult | JoinPendingResult;

export type JoinDecision =
  | ({ code: string; ok: true } & JoinResult)
  | { code: string; ok: false; error: string };

export interface RoomPeekResult {
  roomName: string;
  people: number;
  maxPeople: number;
  locked: boolean;
  tables: { no: number; gameId: GameId; players: number; maxPlayers: number; status: TableView["status"] }[];
}

export interface ClientToServer {
  /** Opens a room with one table and seats the creator. `device` is a random id the browser keeps, for bans and for finding your way back. */
  "room:create": (p: { name: string; gameId: GameId; settings?: unknown; device?: string }, ack: Ack<JoinResult>) => void;
  /** Joins a room. With a single table that has space you're seated there, otherwise you land on the floor. */
  "room:join": (p: { code: string; name: string; token?: string; device?: string }, ack: Ack<JoinResponse>) => void;
  /** Guest cancels a pending admit request while waiting to be let in. */
  "room:cancelJoin": () => void;
  /** Cheap existence check used by the join box before asking for a name. */
  "room:peek": (p: { code: string }, ack: Ack<RoomPeekResult>) => void;
  "room:leave": () => void;
  /** Room host locks or opens the room for new guests. */
  "room:lock": (p: { locked: boolean }, ack: Ack) => void;
  /** Room host admits a waiting guest (or everyone waiting when `all: true`). */
  "room:admit": (p: { requestId?: string; all?: boolean }, ack: Ack) => void;
  /** Room host declines a waiting guest's request. */
  "room:deny": (p: { requestId: string }, ack: Ack) => void;
  /** Room host removes a person from the room; with `ban` they can't come back. */
  "room:kick": (p: { playerId: string; ban?: boolean }, ack: Ack) => void;
  /** Change your own name. */
  "room:rename": (p: { name: string }, ack: Ack) => void;

  /** Open another table and sit at it. Anyone in the room can. */
  "table:create": (p: { gameId: GameId; settings?: unknown; tableName?: string }, ack: Ack<{ tableId: string }>) => void;
  /** Take a seat. Gives up (or keeps, if you have chips there) the seat you had elsewhere. */
  "table:sit": (p: { tableId: string }, ack: Ack) => void;
  /** Stand up and keep watching. */
  "table:stand": (ack: Ack) => void;
  /** Put a table on your screen (null = the room floor). Your seat stays yours. */
  "table:view": (p: { tableId: string | null }, ack: Ack) => void;
  /** Ask everyone in the room who isn't playing to come over. */
  "table:call": (p: { tableId: string }, ack: Ack) => void;
  /** Close a table for good. Table host or room host; anyone sitting there goes to the floor. */
  "table:close": (p: { tableId: string }, ack: Ack) => void;
  /** The rest are for the table's host (or the room host). Without `tableId` they act on the table you sit at. */
  "table:settings": (p: { tableId?: string; settings: unknown; tableName?: string }, ack: Ack) => void;
  "table:start": (p: { tableId?: string }, ack: Ack) => void;
  /** Ends the game and returns the table to its waiting state. */
  "table:end": (p: { tableId?: string }, ack: Ack) => void;
  "table:addBot": (p: { tableId?: string }, ack: Ack) => void;
  /** Takes a player or bot out of their seat. People stay in the room. */
  "table:remove": (p: { tableId?: string; playerId: string }, ack: Ack) => void;
  /** Switches to another game. Only between hands/rounds; a running table starts the new game at once. */
  "table:switchGame": (p: { tableId?: string; gameId: GameId }, ack: Ack) => void;

  /** Acked with an error when the sender is rate limited. */
  "chat:send": (p: { text: string }, ack?: Ack) => void;
  /** A move in the game you're sitting at (shape defined by the game). */
  "game:action": (action: unknown, ack: Ack) => void;
  /** Non-move requests to your game, e.g. sit out / sit in / rebuy. */
  "game:command": (cmd: { type: string; [k: string]: unknown }, ack: Ack) => void;
  /** Request a short-lived, audio-only LiveKit token for the room's voice channel. */
  "voice:token": (p: { listenOnly?: boolean } | undefined, ack: Ack<VoiceTokenResult>) => void;
  /** Room host mutes a person's published microphone track. */
  "voice:mute": (p: { playerId: string }, ack: Ack) => void;
  /** Lightweight round-trip ping check for header latency readout. */
  "net:ping": (ack: () => void) => void;
}

export interface ServerToClient {
  "room:state": (room: RoomView) => void;
  /** Personalised view of the table on your screen. People without a seat get the public view. */
  "game:state": (p: { tableId: string; view: unknown }) => void;
  /** Public progress of one table, for the floor and "your turn" alerts. */
  "table:live": (p: { tableId: string; live: TableLive | null }) => void;
  "table:nudge": (n: Nudge) => void;
  "chat:message": (msg: ChatMessage) => void;
  "room:kicked": (p: { reason: string }) => void;
  /** Sent to a waiting guest when the host admits or denies them (or the room closes). */
  "room:joinResult": (res: JoinDecision) => void;
}
