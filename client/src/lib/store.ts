/**
 * Client connection + app state. One socket for the whole app; React reads
 * state through useStore() (useSyncExternalStore). Reconnects re-join the
 * current table automatically with the saved seat token.
 */
import { io, type Socket } from "socket.io-client";
import { useSyncExternalStore } from "react";
import type { ChatMessage, ClientToServer, GameId, JoinResponse, JoinResult, RoomPeekResult, RoomView, ServerToClient } from "../../../shared/protocol";
import { session, type Prefs } from "./session";
import { leaveVoice, syncVoicePlayers } from "./voice";

export type AppSocket = Socket<ServerToClient, ClientToServer>;

export interface TableBubble {
  id: number;
  text: string;
  /** Visible lifetime in milliseconds before fading out. */
  ttl: number;
}

export interface AppState {
  connected: boolean;
  /** True once the first connection attempt has resolved either way. */
  everConnected: boolean;
  room: RoomView | null;
  me: { code: string; playerId: string } | null;
  game: unknown | null;
  chat: ChatMessage[];
  /** Active chat bubbles shown briefly on each player's seat on the table. */
  chatBubbles: Record<string, TableBubble>;
  /** Chat messages that arrived while the chat tab was closed. */
  unread: number;
  prefs: Prefs;
  /** Shown once on the home screen (e.g. after being removed from a table). */
  notice: string | null;
  /** Server clock minus local clock (ms), from the last game view. */
  skew: number;
  /** Pending admit request while waiting for a locked room's host to let us in. */
  pendingJoin: { code: string; name: string; tableName: string } | null;
  /** Error from a rejected/cancelled admit request (shown on JoinGate). */
  joinError: string | null;
  /** Latest socket round-trip time in ms, or null while disconnected/measuring. */
  pingMs: number | null;
}

let state: AppState = {
  connected: false,
  everConnected: false,
  room: null,
  me: null,
  game: null,
  chat: [],
  chatBubbles: {},
  unread: 0,
  prefs: session.prefs(),
  notice: null,
  skew: 0,
  pendingJoin: null,
  joinError: null,
  pingMs: null,
};

const bubbleTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearBubbles() {
  for (const t of bubbleTimers.values()) clearTimeout(t);
  bubbleTimers.clear();
}

function showChatBubble(msg: ChatMessage) {
  if (msg.kind !== "chat" || !msg.playerId) return;
  const playerId = msg.playerId;
  const prev = bubbleTimers.get(playerId);
  if (prev) clearTimeout(prev);
  const ttl = Math.min(7000, Math.max(4200, 3200 + msg.text.length * 45));
  set({ chatBubbles: { ...state.chatBubbles, [playerId]: { id: msg.id, text: msg.text, ttl } } });
  const timer = setTimeout(() => {
    bubbleTimers.delete(playerId);
    if (state.chatBubbles[playerId]?.id !== msg.id) return;
    const next = { ...state.chatBubbles };
    delete next[playerId];
    set({ chatBubbles: next });
  }, ttl);
  bubbleTimers.set(playerId, timer);
}

const listeners = new Set<() => void>();
function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getState = () => state;

export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(state),
  );
}

export const socket: AppSocket = io({ transports: ["websocket", "polling"], autoConnect: true });

const PING_INTERVAL_MS = 3000;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let pingGen = 0;
let pingInFlightAt: number | null = null;

function measurePing() {
  if (!socket.connected) return;
  if (typeof document !== "undefined" && document.hidden) return;
  const now = performance.now();
  if (pingInFlightAt !== null && now - pingInFlightAt < 5000) return;
  const gen = pingGen;
  pingInFlightAt = now;
  socket.emit("net:ping", () => {
    if (gen !== pingGen) return;
    pingInFlightAt = null;
    if (!state.connected) return;
    set({ pingMs: Math.max(0, Math.round(performance.now() - now)) });
  });
}

function startPing() {
  stopPing();
  pingGen++;
  measurePing();
  pingTimer = setInterval(measurePing, PING_INTERVAL_MS);
}

function stopPing() {
  pingGen++;
  pingInFlightAt = null;
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && socket.connected) measurePing();
  });
}

/* ---------------- inbound ---------------- */
socket.on("connect", () => {
  set({ connected: true, everConnected: true });
  startPing();
  // Re-join after a dropped connection or server restart.
  const me = state.me;
  if (me) {
    const seat = session.seat(me.code);
    if (seat) joinTable(me.code, session.name() || "Player").catch(() => leaveLocal("This table is no longer available."));
  }
});
socket.on("disconnect", () => {
  stopPing();
  if (state.pendingJoin) {
    set({ connected: false, pingMs: null, pendingJoin: null, joinError: "Connection lost while waiting for the host. Please try again." });
  } else {
    set({ connected: false, pingMs: null });
  }
});
socket.on("connect_error", () => set({ everConnected: true }));

socket.on("room:state", (room) => {
  // Union of what we have and the room's history, by id (a fresh join gets history; reconnects fill gaps).
  const byId = new Map<number, ChatMessage>();
  for (const m of [...state.chat, ...room.chat]) byId.set(m.id, m);
  const chat = [...byId.values()].sort((a, b) => a.id - b.id).slice(-80);
  // A different game means the old game view no longer fits the table that will render it.
  const switched = state.room && state.room.code === room.code && state.room.gameId !== room.gameId;
  const changedRoom = !!state.room && state.room.code !== room.code;
  if (changedRoom) {
    clearBubbles();
    leaveVoice();
  }
  set(switched ? { room, chat, game: null } : changedRoom ? { room, chat, chatBubbles: {} } : { room, chat });
  syncVoicePlayers();
});
socket.on("game:state", (game) => {
  const now = (game as { serverNow?: number })?.serverNow;
  set({ game, skew: typeof now === "number" ? now - Date.now() : state.skew });
});
socket.on("chat:message", (msg) => {
  if (state.chat.some((m) => m.id === msg.id)) return;
  set({ chat: [...state.chat, msg].slice(-80), unread: msg.kind !== "chat" || msg.playerId === state.me?.playerId ? state.unread : state.unread + 1 });
  showChatBubble(msg);
});
socket.on("room:kicked", ({ reason }) => leaveLocal(reason || "You were removed from the table."));
socket.on("room:joinResult", (res) => {
  const pending = state.pendingJoin;
  if (!pending || pending.code !== res.code) return;
  if (res.ok) adopt(res, pending.name);
  else set({ pendingJoin: null, joinError: res.error });
});

/* ---------------- outbound ---------------- */
type AckRes<T> = ({ ok: true } & T) | { ok: false; error: string };

/** Emit with acknowledgement + timeout, resolving to the ack payload or rejecting with a readable Error. */
export function request<T = {}>(fn: (ack: (r: AckRes<T>) => void) => void, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("The server didn't answer. Check your connection.")), timeoutMs);
    fn((r) => {
      clearTimeout(t);
      if (r && r.ok) resolve(r as T);
      else reject(new Error((r as { error?: string })?.error || "Something went wrong."));
    });
  });
}

function adopt(res: JoinResult, name: string) {
  session.saveSeat(res.code, res.token, res.playerId);
  session.setName(name);
  set({ me: { code: res.code, playerId: res.playerId }, notice: null, pendingJoin: null, joinError: null });
}

export async function createTable(name: string, gameId: GameId, settings: unknown, tableName?: string) {
  const res = await request<JoinResult>((ack) => socket.emit("room:create", { name, gameId, settings, tableName, device: session.device() }, ack));
  adopt(res, name);
  return res;
}

export async function joinTable(code: string, name: string): Promise<JoinResponse> {
  code = code.toUpperCase();
  const token = session.seat(code)?.token;
  set({ joinError: null });
  const res = await request<JoinResponse>((ack) => socket.emit("room:join", { code, name, token, device: session.device() }, ack));
  if ("pending" in res) {
    set({ pendingJoin: { code: res.code, name, tableName: res.tableName }, joinError: null });
    return res;
  }
  adopt(res, name);
  return res;
}

export function cancelJoin() {
  socket.emit("room:cancelJoin");
  set({ pendingJoin: null, joinError: null });
}

export const clearJoinError = () => state.joinError && set({ joinError: null });

export function peekTable(code: string) {
  return request<RoomPeekResult>((ack) => socket.emit("room:peek", { code: code.toUpperCase() }, ack));
}

/** Drop all table state locally (after leaving or being removed). */
export function leaveLocal(notice: string | null = null) {
  clearBubbles();
  leaveVoice();
  if (state.me) session.forgetSeat(state.me.code);
  set({ room: null, me: null, game: null, chat: [], chatBubbles: {}, unread: 0, notice, pendingJoin: null, joinError: null });
}

export function leaveTable() {
  socket.emit("room:leave");
  leaveLocal();
}

export const actions = {
  start: () => request((ack) => socket.emit("room:start", ack)),
  end: () => request((ack) => socket.emit("room:end", ack)),
  settings: (settings: unknown, tableName?: string) => request((ack) => socket.emit("room:settings", { settings, tableName }, ack)),
  lock: (locked: boolean) => request((ack) => socket.emit("room:lock", { locked }, ack)),
  admit: (requestId: string) => request((ack) => socket.emit("room:admit", { requestId }, ack)),
  admitAll: () => request((ack) => socket.emit("room:admit", { all: true }, ack)),
  deny: (requestId: string) => request((ack) => socket.emit("room:deny", { requestId }, ack)),
  kick: (playerId: string, ban = false) => request((ack) => socket.emit("room:kick", { playerId, ban }, ack)),
  addBot: () => request((ack) => socket.emit("room:addBot", ack)),
  switchGame: (gameId: GameId) => request((ack) => socket.emit("room:switchGame", { gameId }, ack)),
  rename: (name: string) => request((ack) => socket.emit("room:rename", { name }, ack)),
  chat: (text: string) => request((ack) => socket.emit("chat:send", { text }, ack)),
  game: (action: unknown) => request((ack) => socket.emit("game:action", action, ack)),
  command: (cmd: { type: string; [k: string]: unknown }) => request((ack) => socket.emit("game:command", cmd, ack)),
  voiceMute: (playerId: string) => request((ack) => socket.emit("voice:mute", { playerId }, ack)),
};

export function setPrefs(p: Partial<Prefs>) {
  session.setPrefs(p);
  set({ prefs: { ...state.prefs, ...p } });
}
export const markChatRead = () => state.unread && set({ unread: 0 });
export const clearNotice = () => state.notice && set({ notice: null });
