/**
 * Rooms: lobby/seat management, host rules, chat and game hosting.
 * Transport-agnostic: everything goes out through a `Transport` keyed by
 * socket id, and every entry point takes the caller's socket id plus an
 * untrusted payload. Methods throw RoomError / GameError / EngineError for
 * user-facing failures; the socket layer turns those into acks.
 */
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  MAX_CHAT,
  MAX_NAME,
  type ChatMessage,
  type GameId,
  type JoinResult,
  type RoomPlayer,
  type RoomView,
  type ServerToClient,
  type VoiceTokenResult,
} from "../shared/protocol";
import { GameError, type BotDecision, type GameHost, type GameInstance, type GameModule } from "./games/types";
import { EngineError } from "./games/holdem/engine";
import { getModule } from "./games/registry";
import { gameInfo } from "../shared/games";
import { DISABLED_VOICE, type VoiceService } from "./voice";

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
  /** Disconnected players are removed from a lobby after this. */
  lobbyGraceMs: number;
  /** ...and from a running game after this. */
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
}

export const DEFAULT_ROOM_TIMING: RoomTiming = {
  lobbyGraceMs: 60_000,
  playingGraceMs: 10 * 60_000,
  idleRoomMs: 30 * 60_000,
  chatWindowMs: 8_000,
  chatMaxPerWindow: 5,
  chatMinGapMs: 700,
  chatRepeatMs: 10_000,
  chatMaxRepeats: 3,
};

const CHAT_HISTORY = 60;
const MAX_TABLE_NAME = 32;
const AVATARS = 20;
const VOICE_TOKEN_MIN_GAP_MS = 5_000;
const VOICE_TOKEN_WINDOW_MS = 60_000;
const VOICE_TOKEN_MAX_PER_WINDOW = 10;
/** Ordinary first names for computer players (they also get a "Bot" badge in the UI). */
const BOT_NAMES = ["Asha", "Rohan", "Maya", "Kabir", "Zoya", "Arjun", "Leah", "Dev", "Nina", "Omar", "Priya", "Sam", "Tara", "Vik", "Ines", "Jonah"];
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g;

/* ---------------- input helpers ---------------- */

const asObj = (p: unknown): Record<string, unknown> => (p && typeof p === "object" ? (p as Record<string, unknown>) : {});

function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.slice(0, max * 4).replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

export function sanitizeName(v: unknown): string {
  return cleanText(v, MAX_NAME) || "Player";
}

/** Opaque browser id used for bans; anything odd is ignored. */
function cleanDevice(v: unknown): string | null {
  return typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : null;
}

function normalizeCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const code = v.trim().toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/* ---------------- Room ---------------- */

interface Member {
  id: string;
  token: string;
  name: string;
  seat: number;
  avatar: number;
  connected: boolean;
  socketId: string | null;
  /** Monotonic join order, for host transfer. */
  order: number;
  disconnectedAt: number | null;
  removalTimer: NodeJS.Timeout | null;
  chatTimes: number[];
  lastChat: { text: string; at: number; count: number } | null;
  voiceTokenTimes: number[];
  /** Browser id sent on join (null for bots and old clients). */
  device: string | null;
  /** Computer player: always "connected", never has a socket. */
  bot: boolean;
}

export class Room {
  readonly members = new Map<string, Member>();
  /** Random 128-bit LiveKit room name (never derived from the guessable 6-letter table code). */
  readonly voiceRoomId = randomBytes(16).toString("base64url");
  hostId = "";
  status: RoomView["status"] = "lobby";
  chat: ChatMessage[] = [];
  game: GameInstance | null = null;
  private chatSeq = 0;
  private joinSeq = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  /** One pending decision timer per bot, and each bot's private memory for the current game. */
  private botTimers = new Map<string, { timer: NodeJS.Timeout; key: string }>();
  private botMem = new Map<string, Record<string, any>>();
  /** Settings the host last used for each game, so switching back restores them. */
  private savedSettings = new Map<GameId, unknown>();
  /** Seat tokens and browser ids the host has banned. */
  private banned = new Set<string>();

  constructor(
    readonly code: string,
    public module: GameModule<unknown>,
    public settings: unknown,
    public tableName: string,
    private mgr: RoomManager,
  ) {}

  get gameId(): GameId {
    return this.module.id;
  }

  get maxPlayers(): number {
    return this.module.seatsFor(this.settings);
  }

  /* ----- views & broadcasting ----- */

  roomPlayers(): RoomPlayer[] {
    return [...this.members.values()]
      .sort((a, b) => a.seat - b.seat)
      .map((m) => ({ id: m.id, name: m.name, seat: m.seat, avatar: m.avatar, isHost: m.id === this.hostId, connected: m.connected, ...(m.bot ? { bot: true } : {}) }));
  }

  view(): RoomView {
    return {
      code: this.code,
      gameId: this.gameId,
      tableName: this.tableName,
      hostId: this.hostId,
      settings: this.settings,
      maxPlayers: this.maxPlayers,
      players: this.roomPlayers(),
      status: this.status,
      chat: this.chat,
      voiceEnabled: this.mgr.voice.enabled,
    };
  }

  broadcast(): void {
    const view = this.view();
    for (const m of this.members.values()) if (m.socketId) this.mgr.transport.emit(m.socketId, "room:state", view);
  }

  /** Personalised game views: each player only ever gets viewFor(themselves). */
  emitGameState(): void {
    if (!this.game) return;
    for (const m of this.members.values()) this.sendGameState(m);
    this.driveBots();
  }

  /* ----- bots ----- */

  private botDecision(id: string): BotDecision | null {
    const brain = this.module.bot;
    if (!this.game || !brain) return null;
    let mem = this.botMem.get(id);
    if (!mem) this.botMem.set(id, (mem = {}));
    try {
      return brain.decide(this.game.viewFor(id), id, mem);
    } catch (err) {
      console.error(`[room ${this.code}] bot decide failed`, err);
      return null;
    }
  }

  /** Give every idle bot a chance to (re)consider the table after any state change. */
  private driveBots(): void {
    if (!this.game || !this.module.bot) return;
    for (const m of this.members.values()) {
      if (!m.bot || this.botTimers.has(m.id)) continue;
      const d = this.botDecision(m.id);
      if (d) this.scheduleBot(m.id, d);
    }
  }

  private scheduleBot(id: string, d: BotDecision): void {
    const timer = setTimeout(() => this.runBot(id, d.key), Math.max(150, d.thinkMs));
    this.botTimers.set(id, { timer, key: d.key });
  }

  private runBot(id: string, plannedKey: string): void {
    this.botTimers.delete(id);
    const m = this.members.get(id);
    if (!m || !this.game) return;
    const d = this.botDecision(id);
    if (!d) return;
    // The table moved on while the bot was "thinking": think again about the new situation.
    if (d.key !== plannedKey) return this.scheduleBot(id, d);
    try {
      if (d.move.kind === "action") this.game.handleAction(id, d.move.payload);
      else this.game.handleCommand(id, d.move.payload);
    } catch (err) {
      if (userMessage(err) === null) console.error(`[room ${this.code}] bot move failed`, err);
    }
    this.driveBots();
  }

  private clearBot(id: string): void {
    const t = this.botTimers.get(id);
    if (t) clearTimeout(t.timer);
    this.botTimers.delete(id);
  }

  private clearAllBots(): void {
    for (const id of [...this.botTimers.keys()]) this.clearBot(id);
    this.botMem.clear();
  }

  sendGameState(m: Member): void {
    if (!this.game || !m.socketId) return;
    try {
      this.mgr.transport.emit(m.socketId, "game:state", this.game.viewFor(m.id));
    } catch (err) {
      console.error(`[room ${this.code}] viewFor failed`, err);
    }
  }

  private pushChat(msg: Omit<ChatMessage, "id" | "ts">): void {
    const full: ChatMessage = { id: ++this.chatSeq, ts: Date.now(), ...msg };
    this.chat.push(full);
    if (this.chat.length > CHAT_HISTORY) this.chat.splice(0, this.chat.length - CHAT_HISTORY);
    for (const m of this.members.values()) if (m.socketId) this.mgr.transport.emit(m.socketId, "chat:message", full);
  }

  system(text: string, showInChat = false): void {
    this.pushChat({ kind: "system", text, ...(showInChat ? { showInChat: true } : {}) });
  }

  /** The GameHost handed to the running game. */
  readonly gameHost: GameHost = {
    players: () => this.roomPlayers(),
    emitState: () => this.emitGameState(),
    systemMessage: (text, showInChat) => this.system(text, showInChat),
    hostId: () => this.hostId,
  };

  /* ----- membership ----- */

  member(id: string): Member | undefined {
    return this.members.get(id);
  }

  /** Dedupe a name within the room by appending " 2", " 3", … (fits MAX_NAME). */
  uniqueName(name: string, exceptId?: string): string {
    const taken = new Set([...this.members.values()].filter((m) => m.id !== exceptId).map((m) => m.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`;
      const candidate = name.slice(0, MAX_NAME - suffix.length).trimEnd() + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  isBanned(token: string | null, device: string | null): boolean {
    return (!!token && this.banned.has(token)) || (!!device && this.banned.has(device));
  }

  addMember(rawName: unknown, socketId: string | null, bot = false, device: string | null = null): Member {
    if (this.members.size >= this.maxPlayers) throw new RoomError("This table is full.");
    const usedSeats = new Set([...this.members.values()].map((m) => m.seat));
    let seat = 0;
    while (usedSeats.has(seat)) seat++;
    const usedAvatars = new Set([...this.members.values()].map((m) => m.avatar));
    const free = Array.from({ length: AVATARS }, (_, i) => i).filter((i) => !usedAvatars.has(i));
    const avatar = free.length ? free[randomInt(free.length)] : randomInt(AVATARS);

    const m: Member = {
      id: randomUUID(),
      token: randomUUID(),
      name: this.uniqueName(sanitizeName(rawName)),
      seat,
      avatar,
      connected: true,
      socketId,
      order: ++this.joinSeq,
      disconnectedAt: null,
      removalTimer: null,
      chatTimes: [],
      lastChat: null,
      voiceTokenTimes: [],
      device,
      bot,
    };
    this.members.set(m.id, m);
    if (!this.hostId) this.hostId = m.id;
    this.clearIdle();
    this.system(bot ? `${m.name} (bot) joined the table.` : `${m.name} joined the table.`);
    // Mid-game join: the game deals them in from the next hand.
    if (this.game) this.game.playerJoined(this.roomPlayers().find((p) => p.id === m.id)!);
    this.broadcast();
    this.emitGameState();
    return m;
  }

  private revokeVoice(label: string, fn: () => Promise<void>): void {
    try {
      Promise.resolve(fn()).catch((err) => {
        console.warn(`[room ${this.code}] voice ${label} failed`, err instanceof Error ? err.message : String(err));
      });
    } catch (err) {
      console.warn(`[room ${this.code}] voice ${label} failed`, err instanceof Error ? err.message : String(err));
    }
  }

  /** Remove a member now. `reason` only affects the chat line. */
  removeMember(id: string, reason: "left" | "kicked" | "banned" | "timeout"): void {
    const m = this.members.get(id);
    if (!m) return;
    // Let the game fold them out while they are still listed as a room player.
    if (this.game) {
      try {
        this.game.playerLeft(id);
      } catch (err) {
        console.error(`[room ${this.code}] playerLeft failed`, err);
      }
    }
    if (m.removalTimer) clearTimeout(m.removalTimer);
    if (m.socketId) this.mgr.unbind(m.socketId);
    this.clearBot(id);
    this.botMem.delete(id);
    this.members.delete(id);
    if (!m.bot) this.revokeVoice("kick", () => this.mgr.voice.kickParticipant(this.voiceRoomId, id));

    // Bots never keep a table alive on their own.
    if (![...this.members.values()].some((x) => !x.bot)) {
      this.mgr.deleteRoom(this.code);
      return;
    }
    this.system(
      reason === "kicked" ? `${m.name} was removed by the host.` : reason === "banned" ? `${m.name} was banned by the host.` : `${m.name} left the table.`,
    );
    if (this.hostId === id) this.transferHost();
    this.checkIdle();
    this.broadcast();
    this.emitGameState();
  }

  /** Host goes to the longest-present connected player (or longest-present overall). */
  private transferHost(): void {
    const byOrder = [...this.members.values()].filter((m) => !m.bot).sort((a, b) => a.order - b.order);
    const next = byOrder.find((m) => m.connected) ?? byOrder[0];
    if (!next) return;
    this.hostId = next.id;
    this.system(`${next.name} is now the host.`);
  }

  /** Bind a (re)connecting socket to an existing member. */
  reclaim(m: Member, socketId: string): void {
    if (m.socketId && m.socketId !== socketId) {
      const old = m.socketId;
      this.mgr.unbind(old);
      this.mgr.transport.disconnect(old);
    }
    const wasConnected = m.connected;
    m.socketId = socketId;
    m.connected = true;
    m.disconnectedAt = null;
    if (m.removalTimer) clearTimeout(m.removalTimer);
    m.removalTimer = null;
    this.clearIdle();
    if (!wasConnected && this.game) this.game.playerConnection(m.id, true);
    this.broadcast();
    this.sendGameState(m);
  }

  disconnected(m: Member): void {
    m.connected = false;
    m.socketId = null;
    m.disconnectedAt = Date.now();
    this.scheduleRemoval(m);
    if (this.game) this.game.playerConnection(m.id, false);
    this.checkIdle();
    this.broadcast();
  }

  /** Lobby: remove after a short grace. Playing: keep for playingGraceMs (game handles absence). */
  private scheduleRemoval(m: Member): void {
    if (m.removalTimer) clearTimeout(m.removalTimer);
    const t = this.mgr.timing;
    const since = Date.now() - (m.disconnectedAt ?? Date.now());
    const wait = this.status === "lobby" ? t.lobbyGraceMs : Math.max(0, t.playingGraceMs - since);
    m.removalTimer = setTimeout(() => {
      m.removalTimer = null;
      if (m.connected || !this.members.has(m.id)) return;
      const gone = Date.now() - (m.disconnectedAt ?? 0);
      if (this.status === "lobby" || gone >= t.playingGraceMs) this.removeMember(m.id, "timeout");
      else this.scheduleRemoval(m);
    }, wait);
  }

  private checkIdle(): void {
    const anyone = [...this.members.values()].some((m) => m.connected && !m.bot);
    if (anyone) return this.clearIdle();
    if (!this.idleTimer) this.idleTimer = setTimeout(() => this.mgr.deleteRoom(this.code), this.mgr.timing.idleRoomMs);
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /* ----- host actions ----- */

  requireHost(id: string): void {
    if (id !== this.hostId) throw new RoomError("Only the host can do that.");
  }

  updateSettings(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const next = this.module.sanitizeSettings(p.settings);
    const seats = this.module.seatsFor(next);
    if (seats < this.members.size) throw new RoomError(`There are already ${this.members.size} players at the table.`);
    const prevName = this.tableName;
    const prevSettings = this.settings;
    if (p.tableName !== undefined) {
      const name = cleanText(p.tableName, MAX_TABLE_NAME);
      if (name) this.tableName = name;
    }
    this.settings = next;
    this.compactSeats(seats);
    if (this.game) this.game.updateSettings(next);
    const diff = describeSettingsDiff(this.gameId, prevName, prevSettings, this.tableName, next);
    if (diff.length > 0) {
      const who = this.members.get(byId)?.name ?? "Host";
      this.system(`${who} updated settings: ${diff.join(" · ")}.`, true);
    }
    this.broadcast();
  }

  /** After shrinking the table, move anyone sitting beyond the last seat into a free one. */
  private compactSeats(seats: number): void {
    const used = new Set([...this.members.values()].map((m) => m.seat));
    for (const m of this.members.values()) {
      if (m.seat < seats) continue;
      let s = 0;
      while (used.has(s)) s++;
      used.delete(m.seat);
      used.add(s);
      m.seat = s;
    }
  }

  start(byId: string): void {
    this.requireHost(byId);
    if (this.status === "playing") throw new RoomError("The game has already started.");
    if (this.members.size < this.module.minPlayers) throw new RoomError(`You need at least ${this.module.minPlayers} players to start.`);
    this.clearAllBots();
    this.game = this.module.create(this.gameHost, this.settings);
    this.status = "playing";
    this.system("The game has started.");
    this.broadcast();
    this.emitGameState();
  }

  end(byId: string): void {
    this.requireHost(byId);
    if (this.status !== "playing") throw new RoomError("No game is running.");
    this.game?.dispose();
    this.game = null;
    this.clearAllBots();
    this.status = "lobby";
    this.system("The host ended the game.");
    // Disconnected players now fall under the (shorter) lobby grace period.
    for (const m of this.members.values()) if (!m.connected) this.scheduleRemoval(m);
    this.broadcast();
  }

  /** Host swaps the game: in the lobby, or between hands/rounds. A running table goes straight into the new game. */
  switchGame(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const next = getModule(p.gameId);
    if (!next) throw new RoomError("That game isn't available.");
    if (next.id === this.module.id) return;
    if (this.game?.midRound()) throw new RoomError("Finish this round first. You can switch games between rounds.");
    const name = gameInfo(next.id).name;
    const bots = [...this.members.values()].filter((m) => m.bot).length;
    const needed = this.members.size - (next.bot ? 0 : bots);
    let settings = next.sanitizeSettings(this.savedSettings.get(next.id) ?? next.defaultSettings);
    if (next.seatsFor(settings) < needed) settings = next.sanitizeSettings({ ...(settings as object), maxPlayers: needed });
    if (next.seatsFor(settings) < needed) throw new RoomError(`${name} seats at most ${next.seatsFor(settings)} players.`);
    if (this.status === "playing" && needed < next.minPlayers) throw new RoomError(`${name} needs at least ${next.minPlayers} players.`);

    this.savedSettings.set(this.module.id, this.settings);
    const wasPlaying = this.status === "playing";
    this.game?.dispose();
    this.game = null;
    this.clearAllBots();
    this.botMem.clear();
    if (!next.bot) for (const m of [...this.members.values()]) if (m.bot) this.removeMember(m.id, "left");
    this.module = next;
    this.settings = settings;
    this.compactSeats(next.seatsFor(settings));
    this.system(`Switched to ${name}.`);
    if (wasPlaying) this.game = next.create(this.gameHost, settings);
    this.broadcast();
    if (this.game) this.emitGameState();
  }

  kick(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const target = typeof p.playerId === "string" ? this.members.get(p.playerId) : undefined;
    if (!target) throw new RoomError("That player isn't at the table.");
    if (target.id === byId) throw new RoomError("You can't remove yourself.");
    const ban = p.ban === true && !target.bot;
    if (ban) {
      this.banned.add(target.token);
      if (target.device) this.banned.add(target.device);
    }
    const reason = ban ? "The host banned you from this table." : "The host removed you from the table.";
    if (target.socketId) this.mgr.transport.emit(target.socketId, "room:kicked", { reason });
    this.removeMember(target.id, ban ? "banned" : "kicked");
  }

  addBot(byId: string): void {
    this.requireHost(byId);
    if (!this.module.bot) throw new RoomError("This game doesn't support bots yet.");
    if (this.members.size >= this.maxPlayers) throw new RoomError("This table is full.");
    const taken = new Set([...this.members.values()].map((m) => m.name.toLowerCase()));
    const free = BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
    const name = free.length ? free[randomInt(free.length)] : BOT_NAMES[randomInt(BOT_NAMES.length)];
    this.addMember(name, null, true);
  }

  rename(byId: string, p: Record<string, unknown>): void {
    const m = this.members.get(byId)!;
    const name = this.uniqueName(sanitizeName(p.name), m.id);
    if (name === m.name) return;
    const old = m.name;
    m.name = name;
    this.system(`${old} is now ${name}.`);
    this.broadcast();
  }

  sendChat(byId: string, p: Record<string, unknown>): void {
    const m = this.members.get(byId);
    if (!m) return;
    const text = cleanText(p.text, MAX_CHAT);
    if (!text) return;
    const now = Date.now();
    const { chatWindowMs, chatMaxPerWindow, chatMinGapMs, chatRepeatMs, chatMaxRepeats } = this.mgr.timing;
    m.chatTimes = m.chatTimes.filter((t) => now - t < chatWindowMs);
    const lastAt = m.chatTimes[m.chatTimes.length - 1] ?? -Infinity;
    if (m.chatTimes.length >= chatMaxPerWindow || now - lastAt < chatMinGapMs) throw new RoomError("Slow down a little.");
    const sameRecent = !!m.lastChat && m.lastChat.text.toLowerCase() === text.toLowerCase() && now - m.lastChat.at < chatRepeatMs;
    if (sameRecent && m.lastChat!.count >= chatMaxRepeats) throw new RoomError("You just said that.");
    m.chatTimes.push(now);
    m.lastChat = { text, at: now, count: sameRecent ? m.lastChat!.count + 1 : 1 };
    this.pushChat({ kind: "chat", playerId: m.id, name: m.name, text });
  }

  /** Tear down timers and the game (room is being deleted). */
  dispose(): void {
    this.game?.dispose();
    this.game = null;
    this.clearAllBots();
    this.clearIdle();
    for (const m of this.members.values()) {
      if (m.removalTimer) clearTimeout(m.removalTimer);
      if (m.socketId) this.mgr.unbind(m.socketId);
    }
    this.revokeVoice("close", () => this.mgr.voice.closeRoom(this.voiceRoomId));
  }
}

/* ---------------- RoomManager ---------------- */

interface Binding {
  code: string;
  playerId: string;
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  /** socket id -> the seat it currently controls. */
  private bindings = new Map<string, Binding>();
  readonly timing: RoomTiming;

  constructor(
    readonly transport: Transport,
    timing: Partial<RoomTiming> = {},
    readonly voice: VoiceService = DISABLED_VOICE,
  ) {
    this.timing = { ...DEFAULT_ROOM_TIMING, ...timing };
  }

  private newCode(): string {
    for (;;) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  unbind(socketId: string): void {
    this.bindings.delete(socketId);
  }

  deleteRoom(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.dispose();
    this.rooms.delete(code);
  }

  /** The caller's room + member id, or a RoomError. */
  private seatOf(socketId: string): { room: Room; playerId: string } {
    const b = this.bindings.get(socketId);
    const room = b && this.rooms.get(b.code);
    if (!b || !room || !room.member(b.playerId)) throw new RoomError("You're not at a table.");
    return { room, playerId: b.playerId };
  }

  /** If this socket already controls a seat elsewhere, give it up first. */
  private releaseSocket(socketId: string, keep?: { code: string; playerId: string }): void {
    const b = this.bindings.get(socketId);
    if (!b || (keep && b.code === keep.code && b.playerId === keep.playerId)) return;
    this.leave(socketId);
  }

  private result(room: Room, playerId: string): JoinResult {
    return { code: room.code, playerId, token: room.member(playerId)!.token };
  }

  create(socketId: string, payload: unknown): JoinResult {
    const p = asObj(payload);
    const module = getModule(p.gameId);
    if (!module) throw new RoomError("That game isn't available yet.");
    this.releaseSocket(socketId);
    const settings = module.sanitizeSettings(p.settings);
    const code = this.newCode();
    const room = new Room(code, module, settings, "", this);
    const member = room.addMember(p.name, socketId, false, cleanDevice(p.device));
    room.tableName = cleanText(p.tableName, MAX_TABLE_NAME) || `${member.name}'s table`;
    this.rooms.set(code, room);
    this.bindings.set(socketId, { code, playerId: member.id });
    room.broadcast();
    return this.result(room, member.id);
  }

  join(socketId: string, payload: unknown): JoinResult {
    const p = asObj(payload);
    const code = normalizeCode(p.code);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) throw new RoomError("No table with that code.");

    const token = typeof p.token === "string" && p.token.length <= 64 ? p.token : null;
    const device = cleanDevice(p.device);
    if (room.isBanned(token, device)) throw new RoomError("The host has banned you from this table.");
    const existing = token ? [...room.members.values()].find((m) => m.token === token) : undefined;
    if (existing) {
      this.releaseSocket(socketId, { code: room.code, playerId: existing.id });
      this.bindings.set(socketId, { code: room.code, playerId: existing.id });
      room.reclaim(existing, socketId);
      return this.result(room, existing.id);
    }

    if (room.members.size >= room.maxPlayers) throw new RoomError("This table is full.");
    this.releaseSocket(socketId);
    // addMember broadcasts straight to member socket ids, so the new socket gets room/game state too.
    const member = room.addMember(p.name, socketId, false, device);
    this.bindings.set(socketId, { code: room.code, playerId: member.id });
    return this.result(room, member.id);
  }

  peek(payload: unknown) {
    const code = normalizeCode(asObj(payload).code);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) throw new RoomError("No table with that code.");
    return { tableName: room.tableName, gameId: room.gameId, players: room.members.size, maxPlayers: room.maxPlayers, status: room.status };
  }

  leave(socketId: string): void {
    const b = this.bindings.get(socketId);
    if (!b) return;
    this.unbind(socketId);
    this.rooms.get(b.code)?.removeMember(b.playerId, "left");
  }

  disconnect(socketId: string): void {
    const b = this.bindings.get(socketId);
    if (!b) return;
    this.unbind(socketId);
    const room = this.rooms.get(b.code);
    const m = room?.member(b.playerId);
    if (room && m && m.socketId === socketId) room.disconnected(m);
  }

  settings(socketId: string, payload: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    room.updateSettings(playerId, asObj(payload));
  }

  start(socketId: string): void {
    const { room, playerId } = this.seatOf(socketId);
    room.start(playerId);
  }

  end(socketId: string): void {
    const { room, playerId } = this.seatOf(socketId);
    room.end(playerId);
  }

  switchGame(socketId: string, payload: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    room.switchGame(playerId, asObj(payload));
  }

  kick(socketId: string, payload: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    room.kick(playerId, asObj(payload));
  }

  addBot(socketId: string): void {
    const { room, playerId } = this.seatOf(socketId);
    room.addBot(playerId);
  }

  rename(socketId: string, payload: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    room.rename(playerId, asObj(payload));
  }

  chat(socketId: string, payload: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    room.sendChat(playerId, asObj(payload));
  }

  async voiceToken(socketId: string, payload?: unknown): Promise<VoiceTokenResult> {
    if (!this.voice.enabled) throw new RoomError("Voice chat isn't enabled on this server.");
    const { room, playerId } = this.seatOf(socketId);
    const m = room.member(playerId);
    if (!m || m.bot) throw new RoomError("You're not at a table.");
    const listenOnly = asObj(payload).listenOnly === true;
    const now = Date.now();
    m.voiceTokenTimes = m.voiceTokenTimes.filter((t) => now - t < VOICE_TOKEN_WINDOW_MS);
    const lastAt = m.voiceTokenTimes[m.voiceTokenTimes.length - 1] ?? -Infinity;
    if (now - lastAt < VOICE_TOKEN_MIN_GAP_MS || m.voiceTokenTimes.length >= VOICE_TOKEN_MAX_PER_WINDOW) {
      throw new RoomError("Please wait a moment before rejoining voice.");
    }
    m.voiceTokenTimes.push(now);
    return this.voice.issueToken({
      voiceRoomId: room.voiceRoomId,
      playerId,
      name: m.name,
      listenOnly,
    });
  }

  async voiceMute(socketId: string, payload: unknown): Promise<void> {
    if (!this.voice.enabled) throw new RoomError("Voice chat isn't enabled on this server.");
    const { room, playerId } = this.seatOf(socketId);
    room.requireHost(playerId);
    const targetId = asObj(payload).playerId;
    const target = typeof targetId === "string" ? room.member(targetId) : undefined;
    if (!target || target.bot) throw new RoomError("That player isn't in voice.");
    if (target.id === playerId) throw new RoomError("Use the mute button to mute yourself.");
    const muted = await this.voice.muteParticipant(room.voiceRoomId, target.id);
    if (!muted) throw new RoomError(`${target.name} isn't unmuted in voice.`);
    const hostName = room.member(playerId)?.name ?? "Host";
    room.system(`${hostName} muted ${target.name} in voice.`, true);
  }

  gameAction(socketId: string, action: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    if (!room.game) throw new RoomError("No game is running.");
    room.game.handleAction(playerId, action);
  }

  gameCommand(socketId: string, payload: unknown): void {
    const { room, playerId } = this.seatOf(socketId);
    if (!room.game) throw new RoomError("No game is running.");
    const cmd = asObj(payload);
    if (typeof cmd.type !== "string" || cmd.type.length > 32) throw new RoomError("Invalid command.");
    room.game.handleCommand(playerId, cmd as { type: string });
  }

  /** Stop every room's timers (server shutdown / tests). */
  disposeAll(): void {
    for (const code of [...this.rooms.keys()]) this.deleteRoom(code);
  }
}

const fmtNum = (n: number) => n.toLocaleString("en-US");
const fmtSec = (s: number) => (s > 0 ? `${s}s` : "No limit");
const fmtAuto = (s: number) => (s > 0 ? `Auto (${s}s)` : "Manual");
const fmtDecks = (d: number) => (d === 0 ? "Auto" : d === 1 ? "1 deck" : "2 decks");

function describeSettingsDiff(
  gameId: GameId,
  prevName: string,
  prevRaw: unknown,
  nextName: string,
  nextRaw: unknown,
): string[] {
  const changes: string[] = [];
  if (prevName !== nextName) changes.push(`Table name → "${nextName}"`);
  const p = (prevRaw ?? {}) as Record<string, number | boolean>;
  const n = (nextRaw ?? {}) as Record<string, number | boolean>;
  if (gameId === "holdem") {
    if (p.startingStack !== n.startingStack) changes.push(`Starting chips ${fmtNum(p.startingStack as number)} → ${fmtNum(n.startingStack as number)}`);
    if (p.smallBlind !== n.smallBlind || p.bigBlind !== n.bigBlind) changes.push(`Blinds ${p.smallBlind}/${p.bigBlind} → ${n.smallBlind}/${n.bigBlind}`);
    if (p.turnSeconds !== n.turnSeconds) changes.push(`Time to act ${fmtSec(p.turnSeconds as number)} → ${fmtSec(n.turnSeconds as number)}`);
    if (p.autoDealSeconds !== n.autoDealSeconds) changes.push(`Next hand ${fmtAuto(p.autoDealSeconds as number)} → ${fmtAuto(n.autoDealSeconds as number)}`);
    if (p.allowRebuy !== n.allowRebuy) changes.push(`Rebuys ${n.allowRebuy ? "on" : "off"}`);
    if (p.beginnerHelp !== n.beginnerHelp) changes.push(`Hand names ${n.beginnerHelp ? "shown" : "hidden"}`);
  } else if (gameId === "bluff") {
    if (p.decks !== n.decks) changes.push(`Decks ${fmtDecks(p.decks as number)} → ${fmtDecks(n.decks as number)}`);
    if (p.turnSeconds !== n.turnSeconds) changes.push(`Time to act ${fmtSec(p.turnSeconds as number)} → ${fmtSec(n.turnSeconds as number)}`);
    if (p.autoDealSeconds !== n.autoDealSeconds) changes.push(`Next game ${fmtAuto(p.autoDealSeconds as number)} → ${fmtAuto(n.autoDealSeconds as number)}`);
  } else if (gameId === "joker") {
    if (p.turnSeconds !== n.turnSeconds) changes.push(`Time to pick ${fmtSec(p.turnSeconds as number)} → ${fmtSec(n.turnSeconds as number)}`);
    if (p.autoDealSeconds !== n.autoDealSeconds) changes.push(`Next game ${fmtAuto(p.autoDealSeconds as number)} → ${fmtAuto(n.autoDealSeconds as number)}`);
  }
  return changes;
}
