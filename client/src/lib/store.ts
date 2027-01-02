/**
 * Client connection + app state. One socket for the whole app; React reads
 * state through useStore() (useSyncExternalStore). Reconnects re-join the
 * current table automatically with the saved seat token.
 */
import { io, type Socket } from "socket.io-client";
import { useSyncExternalStore } from "react";
import type { ChatMessage, ClientToServer, GameId, JoinResponse, JoinResult, Nudge, RoomMember, RoomPeekResult, RoomView, ServerToClient, TableView } from "../../../shared/protocol";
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
  /** Game view for the table on screen (null on the floor or before a game starts). */
  game: unknown | null;
  /** An open request to come to a table. */
  nudge: Nudge | null;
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
  pendingJoin: { code: string; name: string; roomName: string } | null;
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
  nudge: null,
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

/* ---------------- where am I? ---------------- */
const memberIn = (room: RoomView | null): RoomMember | undefined => room?.members.find((m) => m.id === state.me?.playerId);
const tableIn = (room: RoomView | null, id: string | null | undefined): TableView | undefined => (id ? room?.tables.find((t) => t.id === id) : undefined);
/** The table on screen (undefined on the floor). */
const tableOnScreen = (room: RoomView | null) => tableIn(room, memberIn(room)?.at);
/** The table I have a seat at. */
const myTableIn = (room: RoomView | null) => tableIn(room, memberIn(room)?.playing);

export const useMe = () => useStore((s) => memberIn(s.room));
export const useShownTable = () => useStore((s) => tableOnScreen(s.room));
export const useMyTable = () => useStore((s) => myTableIn(s.room));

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
    if (seat) joinRoom(me.code, session.name() || "Player").catch(() => leaveLocal("That room is no longer open."));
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
  const changedRoom = !!state.room && state.room.code !== room.code;
  if (changedRoom) {
    clearBubbles();
    leaveVoice();
  }
  // The old game view only fits the same table running the same game.
  const before = state.room && tableOnScreen(state.room);
  const now = tableOnScreen(room);
  const stale = before?.id !== now?.id || before?.gameId !== now?.gameId || now?.status !== "playing";
  const nudge = state.nudge && room.tables.some((t) => t.id === state.nudge!.tableId) && myTableIn(room)?.id !== state.nudge.tableId ? state.nudge : null;
  set({ room, chat, nudge, ...(stale ? { game: null } : {}), ...(changedRoom ? { chatBubbles: {} } : {}) });
  syncVoicePlayers();
});
/** When (re)joining, the game can arrive just before the reply that says who we are. Kept until then. */
let early: { tableId: string; view: unknown } | null = null;
socket.on("game:state", ({ tableId, view }) => {
  if (!state.me) return void (early = { tableId, view });
  showGame(tableId, view);
});
function showGame(tableId: string, view: unknown) {
  if (!state.room || tableOnScreen(state.room)?.id !== tableId) return;
  const now = (view as { serverNow?: number })?.serverNow;
  set({ game: view, skew: typeof now === "number" ? now - Date.now() : state.skew });
}
socket.on("table:live", ({ tableId, live }) => {
  if (!state.room) return;
  set({ room: { ...state.room, tables: state.room.tables.map((t) => (t.id === tableId ? { ...t, live } : t)) } });
});
socket.on("table:nudge", (nudge) => set({ nudge }));
socket.on("chat:message", (msg) => {
  if (state.chat.some((m) => m.id === msg.id)) return;
  set({ chat: [...state.chat, msg].slice(-80), unread: msg.kind !== "chat" || msg.playerId === state.me?.playerId ? state.unread : state.unread + 1 });
  showChatBubble(msg);
});
socket.on("room:kicked", ({ reason }) => leaveLocal(reason || "You were removed from the room."));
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
  if (early) showGame(early.tableId, early.view);
  early = null;
}

export async function createRoom(name: string, gameId: GameId) {
  const res = await request<JoinResult>((ack) => socket.emit("room:create", { name, gameId, device: session.device() }, ack));
  adopt(res, name);
  return res;
}

export async function joinRoom(code: string, name: string): Promise<JoinResponse> {
  code = code.toUpperCase();
  const token = session.seat(code)?.token;
  set({ joinError: null });
  const res = await request<JoinResponse>((ack) => socket.emit("room:join", { code, name, token, device: session.device() }, ack));
  if ("pending" in res) {
    set({ pendingJoin: { code: res.code, name, roomName: res.roomName }, joinError: null });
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

export function peekRoom(code: string) {
  return request<RoomPeekResult>((ack) => socket.emit("room:peek", { code: code.toUpperCase() }, ack));
}

/** Drop all table state locally (after leaving or being removed). */
export function leaveLocal(notice: string | null = null) {
  clearBubbles();
  leaveVoice();
  if (state.me) session.forgetSeat(state.me.code);
  set({ room: null, me: null, game: null, nudge: null, chat: [], chatBubbles: {}, unread: 0, notice, pendingJoin: null, joinError: null });
}

export function leaveRoom() {
  socket.emit("room:leave");
  leaveLocal();
}

export const actions = {
  lock: (locked: boolean) => request((ack) => socket.emit("room:lock", { locked }, ack)),
  admit: (requestId: string) => request((ack) => socket.emit("room:admit", { requestId }, ack)),
  admitAll: () => request((ack) => socket.emit("room:admit", { all: true }, ack)),
  deny: (requestId: string) => request((ack) => socket.emit("room:deny", { requestId }, ack)),
  kick: (playerId: string, ban = false) => request((ack) => socket.emit("room:kick", { playerId, ban }, ack)),
  rename: (name: string) => request((ack) => socket.emit("room:rename", { name }, ack)),
  chat: (text: string) => request((ack) => socket.emit("chat:send", { text }, ack)),

  openTable: (gameId: GameId) => request<{ tableId: string }>((ack) => socket.emit("table:create", { gameId }, ack)),
  sit: (tableId: string) => request((ack) => socket.emit("table:sit", { tableId }, ack)),
  stand: () => request((ack) => socket.emit("table:stand", ack)),
  look: (tableId: string | null) => request((ack) => socket.emit("table:view", { tableId }, ack)),
  call: (tableId: string) => request((ack) => socket.emit("table:call", { tableId }, ack)),
  closeTable: (tableId: string) => request((ack) => socket.emit("table:close", { tableId }, ack)),
  settings: (tableId: string, settings: unknown, tableName?: string) => request((ack) => socket.emit("table:settings", { tableId, settings, tableName }, ack)),
  start: (tableId: string) => request((ack) => socket.emit("table:start", { tableId }, ack)),
  end: (tableId: string) => request((ack) => socket.emit("table:end", { tableId }, ack)),
  addBot: (tableId: string) => request((ack) => socket.emit("table:addBot", { tableId }, ack)),
  unseat: (tableId: string, playerId: string) => request((ack) => socket.emit("table:remove", { tableId, playerId }, ack)),
  switchGame: (tableId: string, gameId: GameId) => request((ack) => socket.emit("table:switchGame", { tableId, gameId }, ack)),

  game: (action: unknown) => request((ack) => socket.emit("game:action", action, ack)),
  command: (cmd: { type: string; [k: string]: unknown }) => request((ack) => socket.emit("game:command", cmd, ack)),
  voiceMute: (playerId: string) => request((ack) => socket.emit("voice:mute", { playerId }, ack)),
};
/** Dismiss the "come to this table" prompt. */
export const clearNudge = () => state.nudge && set({ nudge: null });

export function setPrefs(p: Partial<Prefs>) {
  session.setPrefs(p);
  set({ prefs: { ...state.prefs, ...p } });
}
export const markChatRead = () => state.unread && set({ unread: 0 });
export const clearNotice = () => state.notice && set({ notice: null });
