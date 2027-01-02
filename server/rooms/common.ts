/** Shared pieces of the room layer: errors, transport, timing, and cleaning of untrusted input. */
import { CODE_ALPHABET, CODE_LENGTH, MAX_NAME, type ServerToClient } from "../../shared/protocol";
import { GameError } from "../games/types";
import { EngineError } from "../games/holdem/engine";

/** A user-facing error (message is shown to the player). */
export class RoomError extends Error {}

/** Message to show the client for an error thrown by a handler. */
export function userMessage(err: unknown): string | null {
  if (err instanceof RoomError || err instanceof GameError || err instanceof EngineError) return err.message;
  return null;
}

export interface Transport {
  emit<E extends keyof ServerToClient>(socketId: string, event: E, ...args: Parameters<ServerToClient[E]>): void;
  /** Force-close a socket (used when a seat is reclaimed from another tab). */
  disconnect(socketId: string): void;
}

export interface RoomTiming {
  /** Disconnected people who aren't in a running game leave the room after this. */
  lobbyGraceMs: number;
  /** ...and people sitting at a running game after this. */
  playingGraceMs: number;
  /** A room with nobody connected is deleted after this. */
  idleRoomMs: number;
  chatWindowMs: number;
  chatMaxPerWindow: number;
  /** Shortest gap between two messages from one player. */
  chatMinGapMs: number;
  /** The same text past `chatMaxRepeats` times within this time is refused. */
  chatRepeatMs: number;
  /** How many times a player may send the same message in a row within `chatRepeatMs`. */
  chatMaxRepeats: number;
  /** How long a denied guest must wait before knocking again from the same device. */
  joinDenyCooldownMs: number;
}

export const DEFAULT_ROOM_TIMING: RoomTiming = {
  lobbyGraceMs: 3 * 60_000,
  playingGraceMs: 10 * 60_000,
  idleRoomMs: 30 * 60_000,
  chatWindowMs: 8_000,
  chatMaxPerWindow: 5,
  chatMinGapMs: 700,
  chatRepeatMs: 10_000,
  chatMaxRepeats: 3,
  joinDenyCooldownMs: 10_000,
};

export const CHAT_HISTORY = 60;
/** Shortest gap between two "come to my table" calls from one person. */
export const CALL_GAP_MS = 15_000;
export const MAX_TABLE_NAME = 32;
export const MAX_JOIN_REQUESTS = 20;
export const AVATARS = 20;
export const VOICE_TOKEN_MIN_GAP_MS = 5_000;
export const VOICE_TOKEN_WINDOW_MS = 60_000;
export const VOICE_TOKEN_MAX_PER_WINDOW = 10;
/** Ordinary first names for computer players (they also get a "Bot" badge in the UI). */
export const BOT_NAMES = ["Asha", "Rohan", "Maya", "Kabir", "Zoya", "Arjun", "Leah", "Dev", "Nina", "Omar", "Priya", "Sam", "Tara", "Vik", "Ines", "Jonah"];
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g;

/* ---------------- input helpers ---------------- */

export const asObj = (p: unknown): Record<string, unknown> => (p && typeof p === "object" ? (p as Record<string, unknown>) : {});

export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.slice(0, max * 4).replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

export function sanitizeName(v: unknown): string {
  return cleanText(v, MAX_NAME) || "Player";
}

/** Opaque browser id used for bans; anything odd is ignored. */
export function cleanDevice(v: unknown): string | null {
  return typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : null;
}

export function normalizeCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const code = v.trim().toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}
