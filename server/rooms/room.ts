/**
 * A room: the people in it, its tables, chat, lock and voice channel.
 * People can sit at one table at a time and look at any. The room outlives
 * every game played in it and goes away when the last person leaves.
 */
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  MAX_CHAT,
  MAX_NAME,
  MAX_ROOM_PEOPLE,
  MAX_TABLES,
  type ChatMessage,
  type JoinRequestView,
  type Nudge,
  type RoomMember,
  type RoomView,
  type ServerToClient,
} from "../../shared/protocol";
import { getModule } from "../games/registry";
import { AVATARS, CALL_GAP_MS, CHAT_HISTORY, MAX_JOIN_REQUESTS, MAX_TABLE_NAME, RoomError, cleanText, sanitizeName } from "./common";
import type { RoomManager } from "./manager";
import { Table, type Sitter, type TableHooks } from "./table";

export interface Member extends Sitter {
  token: string;
  socketId: string | null;
  /** Table on their screen (null = the floor). */
  at: string | null;
  /** Monotonic join order, for passing on the host role. */
  order: number;
  disconnectedAt: number | null;
  removalTimer: NodeJS.Timeout | null;
  chatTimes: number[];
  lastChat: { text: string; at: number; count: number } | null;
  lastCall: number;
  voiceTokenTimes: number[];
  /** Browser id sent on join (null for old clients). */
  device: string | null;
}

interface JoinRequest {
  id: string;
  socketId: string;
  name: string;
  device: string | null;
  at: number;
}

/** How many people who left are remembered per room. */
const MAX_DEPARTED = 60;

type LeaveReason = "left" | "kicked" | "banned" | "timeout";

export class Room {
  readonly members = new Map<string, Member>();
  readonly tables = new Map<string, Table>();
  /** Pending knock requests while the room is locked (keyed by request id). */
  readonly joinRequests = new Map<string, JoinRequest>();
  /** Random 128-bit LiveKit room name (never derived from the guessable 6-letter code). */
  readonly voiceRoomId = randomBytes(16).toString("base64url");
  hostId = "";
  locked = false;
  name = "Card room";
  chat: ChatMessage[] = [];
  private chatSeq = 0;
  private joinSeq = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  /** Seat tokens and browser ids the host has banned. */
  private banned = new Set<string>();
  /** Browser ids recently denied, mapped to cooldown expiry timestamp. */
  private deniedDevices = new Map<string, number>();
  /** People who left, by browser id, so they return as themselves with their kept chips. */
  private departed = new Map<string, { id: string; avatar: number; trusted: boolean }>();

  constructor(
    readonly code: string,
    private mgr: RoomManager,
  ) {}

  /* ----- views & broadcasting ----- */

  tableOf(memberId: string): Table | undefined {
    for (const t of this.tables.values()) if (t.seats.has(memberId)) return t;
    return undefined;
  }

  private memberViews(): RoomMember[] {
    return [...this.members.values()]
      .sort((a, b) => a.order - b.order)
      .map((m) => ({
        id: m.id,
        name: m.name,
        avatar: m.avatar,
        isHost: m.id === this.hostId,
        connected: m.connected,
        playing: this.tableOf(m.id)?.id ?? null,
        at: m.at,
      }));
  }

  private requestViews(): JoinRequestView[] {
    return [...this.joinRequests.values()].sort((a, b) => a.at - b.at).map((r) => ({ id: r.id, name: r.name, at: r.at }));
  }

  view(forHost = false): RoomView {
    return {
      code: this.code,
      name: this.name,
      hostId: this.hostId,
      members: this.memberViews(),
      tables: [...this.tables.values()].sort((a, b) => a.no - b.no).map((t) => t.view()),
      chat: this.chat,
      voiceEnabled: this.mgr.voice.enabled,
      locked: this.locked,
      ...(forHost ? { joinRequests: this.requestViews() } : {}),
    };
  }

  private emit<E extends keyof ServerToClient>(m: Member, event: E, ...args: Parameters<ServerToClient[E]>): void {
    if (m.socketId) this.mgr.transport.emit(m.socketId, event, ...args);
  }

  broadcast(): void {
    const guestView = this.view(false);
    const hostView = this.view(true);
    for (const m of this.members.values()) this.emit(m, "room:state", m.id === this.hostId ? hostView : guestView);
  }

  /** Send an updated room view only to the host (used when admit requests change). */
  private broadcastHost(): void {
    const host = this.members.get(this.hostId);
    if (host) this.emit(host, "room:state", this.view(true));
  }

  /** Each person only ever gets viewFor(themselves), and only for the table on their screen. */
  private sendGameState(m: Member): void {
    const t = m.at ? this.tables.get(m.at) : undefined;
    if (!t?.game || !m.socketId) return;
    try {
      this.emit(m, "game:state", { tableId: t.id, view: t.game.viewFor(m.id) });
    } catch (err) {
      console.error(`[room ${this.code}] viewFor failed`, err);
    }
  }

  private pushChat(msg: Omit<ChatMessage, "id" | "ts">): void {
    const full: ChatMessage = { id: ++this.chatSeq, ts: Date.now(), ...msg };
    this.chat.push(full);
    if (this.chat.length > CHAT_HISTORY) this.chat.splice(0, this.chat.length - CHAT_HISTORY);
    for (const m of this.members.values()) this.emit(m, "chat:message", full);
  }

  system(text: string, showInChat = false, tableId?: string): void {
    this.pushChat({ kind: "system", text, ...(showInChat ? { showInChat: true } : {}), ...(tableId ? { tableId } : {}) });
  }

  /* ----- tables ----- */

  private readonly tableHooks: TableHooks = ((room: Room) => ({
    get code() {
      return room.code;
    },
    taken: () => {
      const people = [...room.members.values(), ...[...room.tables.values()].flatMap((t) => [...t.seats.values()].map((s) => s.who))];
      return { names: people.map((p) => p.name), avatars: people.map((p) => p.avatar) };
    },
    sendViews: (t) => {
      for (const m of room.members.values()) if (m.at === t.id) room.sendGameState(m);
    },
    liveChanged: (t) => {
      for (const m of room.members.values()) room.emit(m, "table:live", { tableId: t.id, live: t.live });
    },
    changed: () => room.broadcast(),
    notice: (t, text, showInChat) => room.system(text, showInChat, t.id),
    seatRefilled: (t, id) => {
      const m = room.members.get(id);
      if (m) room.emit(m, "table:nudge", { tableId: t.id, kind: "chips", text: `Your chips at ${t.tableName} have been topped up.` });
    },
  }))(this);

  table(id: unknown): Table {
    const t = typeof id === "string" ? this.tables.get(id) : undefined;
    if (!t) throw new RoomError("That table has closed.");
    return t;
  }

  /** The table a host action is about: the one named, or the one they sit at. Checks they may run it. */
  managed(byId: string, tableId: unknown): Table {
    const t = tableId === undefined ? this.tableOf(byId) : this.table(tableId);
    if (!t) throw new RoomError("You're not at a table.");
    if (t.hostId !== byId && this.hostId !== byId) throw new RoomError("Only the host can do that.");
    return t;
  }

  openTable(byId: string, p: Record<string, unknown>): Table {
    const module = getModule(p.gameId);
    if (!module) throw new RoomError("That game isn't available yet.");
    if (this.tables.size >= MAX_TABLES) throw new RoomError(`A room can have ${MAX_TABLES} tables. Close one first.`);
    const nos = new Set([...this.tables.values()].map((t) => t.no));
    let no = 1;
    while (nos.has(no)) no++;
    const t = new Table(randomUUID(), no, module, module.sanitizeSettings(p.settings ?? module.defaultSettings), cleanText(p.tableName, MAX_TABLE_NAME) || `Table ${no}`, this.tableHooks);
    this.tables.set(t.id, t);
    this.sit(byId, t);
    return t;
  }

  sit(memberId: string, t: Table): void {
    const m = this.members.get(memberId)!;
    const current = this.tableOf(memberId);
    if (current !== t) {
      if (t.isFull) throw new RoomError("This table is full.");
      if (current) current.leave(memberId, { keep: true });
      m.at = t.id;
      t.sit(m);
      this.sweep();
    }
    this.look(memberId, t.id);
  }

  /** Put a table (or the floor) on someone's screen. Their seat isn't affected. */
  look(memberId: string, tableId: string | null): void {
    const m = this.members.get(memberId)!;
    m.at = tableId;
    this.broadcast();
    this.sendGameState(m);
  }

  stand(memberId: string, text?: string): void {
    const t = this.tableOf(memberId);
    if (!t) throw new RoomError("You're not sitting at a table.");
    t.leave(memberId, { keep: true, text });
    this.sweep();
    this.broadcast();
  }

  /** Tidy tables nobody sits at: they close, unless chips are kept there for someone in the room or it's the last one. */
  private sweep(): void {
    for (const t of [...this.tables.values()]) {
      if (t.humans.length || t.kept.some((id) => this.members.has(id))) continue;
      if (this.tables.size > 1) this.dropTable(t);
      else if (t.status === "playing") t.reset();
    }
  }

  private dropTable(t: Table): void {
    t.dispose();
    this.tables.delete(t.id);
    for (const m of this.members.values()) if (m.at === t.id) m.at = null;
  }

  closeTable(byId: string, tableId: unknown): void {
    const t = this.managed(byId, tableId);
    this.dropTable(t);
    this.system(`${t.tableName} was closed.`);
    this.rescheduleAway();
    this.broadcast();
  }

  /** Ask everyone who isn't in the middle of a game to come over. */
  call(byId: string, tableId: unknown): void {
    const t = this.table(tableId);
    const by = this.members.get(byId)!;
    const now = Date.now();
    if (now - by.lastCall < CALL_GAP_MS) throw new RoomError("You just called everyone. Give them a moment.");
    const idle = [...this.members.values()].filter((m) => {
      const playing = this.tableOf(m.id);
      return m.id !== byId && m.connected && playing !== t && playing?.status !== "playing";
    });
    if (!idle.length) throw new RoomError("Everyone else is in a game.");
    by.lastCall = now;
    const nudge: Nudge = { tableId: t.id, kind: "call", text: `${by.name} is calling everyone to ${t.tableName}.` };
    for (const m of idle) this.emit(m, "table:nudge", nudge);
  }

  /** Table host takes someone out of their seat; people stay in the room and keep their chips. */
  unseat(byId: string, p: Record<string, unknown>): void {
    const t = this.managed(byId, p.tableId);
    const target = typeof p.playerId === "string" ? t.seats.get(p.playerId)?.who : undefined;
    if (!target) throw new RoomError("That player isn't at the table.");
    if (target.id === byId) throw new RoomError("Use Stand up to leave your own seat.");
    if (target.bot) t.leave(target.id);
    else this.stand(target.id, `${target.name} was moved off the table by the host.`);
  }

  /* ----- membership ----- */

  /** Dedupe a name within the room (bots included) by appending " 2", " 3", … (fits MAX_NAME). */
  uniqueName(name: string, exceptId?: string): string {
    const taken = new Set([...this.members.values()].filter((m) => m.id !== exceptId).map((m) => m.name.toLowerCase()));
    for (const t of this.tables.values()) for (const s of t.seats.values()) if (s.who.bot) taken.add(s.who.name.toLowerCase());
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`;
      const candidate = name.slice(0, MAX_NAME - suffix.length).trimEnd() + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  get isFull(): boolean {
    return this.members.size >= MAX_ROOM_PEOPLE;
  }

  isBanned(token: string | null, device: string | null): boolean {
    return (!!token && this.banned.has(token)) || (!!device && this.banned.has(device));
  }

  /** Someone who left on their own (or lost signal) may come back to a locked room without knocking. */
  knows(device: string | null): boolean {
    return !!device && !!this.departed.get(device)?.trusted;
  }

  addMember(rawName: unknown, socketId: string, device: string | null = null): Member {
    if (this.isFull) throw new RoomError("This room is full.");
    const before = device ? this.departed.get(device) : undefined;
    const back = before && !this.members.has(before.id) ? before : undefined;
    if (device) this.departed.delete(device);
    const used = new Set([...this.members.values()].map((m) => m.avatar));
    const free = Array.from({ length: AVATARS }, (_, i) => i).filter((i) => !used.has(i));
    const m: Member = {
      id: back?.id ?? randomUUID(),
      token: randomUUID(),
      name: this.uniqueName(sanitizeName(rawName)),
      avatar: back && !used.has(back.avatar) ? back.avatar : free.length ? free[randomInt(free.length)] : randomInt(AVATARS),
      connected: true,
      bot: false,
      socketId,
      at: null,
      order: ++this.joinSeq,
      disconnectedAt: null,
      removalTimer: null,
      chatTimes: [],
      lastChat: null,
      lastCall: 0,
      voiceTokenTimes: [],
      device,
    };
    this.members.set(m.id, m);
    if (!this.hostId) this.hostId = m.id;
    this.clearIdle();
    this.system(`${m.name} joined the room.`);
    return m;
  }

  /** One table with space: sit straight down. Otherwise they pick from the floor. */
  welcome(m: Member): void {
    const only = this.tables.size === 1 ? [...this.tables.values()][0] : undefined;
    if (only && !only.isFull) this.sit(m.id, only);
    else this.broadcast();
  }

  private revokeVoice(label: string, fn: () => Promise<void>): void {
    const warn = (err: unknown) => console.warn(`[room ${this.code}] voice ${label} failed`, err instanceof Error ? err.message : String(err));
    try {
      Promise.resolve(fn()).catch(warn);
    } catch (err) {
      warn(err);
    }
  }

  private remember(m: Member, trusted: boolean): void {
    this.departed.set(m.device!, { id: m.id, avatar: m.avatar, trusted });
    if (this.departed.size <= MAX_DEPARTED) return;
    const [device, oldest] = this.departed.entries().next().value!;
    this.departed.delete(device);
    for (const t of this.tables.values()) t.game?.forget?.(oldest.id);
  }

  removeMember(id: string, reason: LeaveReason): void {
    const m = this.members.get(id);
    if (!m) return;
    if (m.removalTimer) clearTimeout(m.removalTimer);
    if (m.socketId) this.mgr.unbind(m.socketId);
    const remembered = !!m.device && reason !== "banned";
    if (remembered) this.remember(m, reason !== "kicked");
    this.tableOf(id)?.leave(id, { keep: remembered, quiet: true });
    if (!remembered) for (const t of this.tables.values()) t.game?.forget?.(id);
    this.members.delete(id);
    this.revokeVoice("kick", () => this.mgr.voice.kickParticipant(this.voiceRoomId, id));

    // Bots never keep a room alive on their own.
    if (!this.members.size) return this.mgr.deleteRoom(this.code);
    this.system(
      reason === "kicked" ? `${m.name} was removed by the host.` : reason === "banned" ? `${m.name} was banned by the host.` : `${m.name} left the room.`,
    );
    if (this.hostId === id) this.transferHost();
    this.sweep();
    this.checkIdle();
    this.broadcast();
  }

  /** Host goes to the longest-present connected person (or longest-present overall). */
  private transferHost(): void {
    const byOrder = [...this.members.values()].sort((a, b) => a.order - b.order);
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
    if (!wasConnected) this.tableOf(m.id)?.connection(m.id, true);
    this.broadcast();
    this.sendGameState(m);
  }

  disconnected(m: Member): void {
    m.connected = false;
    m.socketId = null;
    m.disconnectedAt = Date.now();
    this.scheduleRemoval(m);
    this.tableOf(m.id)?.connection(m.id, false);
    this.checkIdle();
    this.broadcast();
  }

  /** Not in a game: gone after a short grace. In a game: kept for playingGraceMs (the game handles absence). */
  private scheduleRemoval(m: Member): void {
    if (m.removalTimer) clearTimeout(m.removalTimer);
    const t = this.mgr.timing;
    const inGame = () => this.tableOf(m.id)?.status === "playing";
    const since = Date.now() - (m.disconnectedAt ?? Date.now());
    const wait = inGame() ? Math.max(0, t.playingGraceMs - since) : t.lobbyGraceMs;
    m.removalTimer = setTimeout(() => {
      m.removalTimer = null;
      if (m.connected || !this.members.has(m.id)) return;
      const gone = Date.now() - (m.disconnectedAt ?? 0);
      if (!inGame() || gone >= t.playingGraceMs) this.removeMember(m.id, "timeout");
      else this.scheduleRemoval(m);
    }, wait);
  }

  /** A game ended or a table closed: people who were away now fall under the shorter grace period. */
  rescheduleAway(): void {
    for (const m of this.members.values()) if (!m.connected) this.scheduleRemoval(m);
  }

  private checkIdle(): void {
    if ([...this.members.values()].some((m) => m.connected)) return this.clearIdle();
    if (!this.idleTimer) this.idleTimer = setTimeout(() => this.mgr.deleteRoom(this.code), this.mgr.timing.idleRoomMs);
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /* ----- the door ----- */

  addJoinRequest(socketId: string, rawName: unknown, device: string | null): JoinRequest {
    const now = Date.now();
    for (const [d, until] of this.deniedDevices) if (until <= now) this.deniedDevices.delete(d);
    if (device && (this.deniedDevices.get(device) ?? 0) > now) {
      throw new RoomError("The host declined your request. Please wait a moment before asking again.");
    }
    const existing = [...this.joinRequests.values()].find((r) => r.socketId === socketId);
    const name = sanitizeName(rawName);
    if (existing) {
      existing.name = name;
      this.broadcastHost();
      return existing;
    }
    if (this.joinRequests.size >= MAX_JOIN_REQUESTS) {
      throw new RoomError("Too many people are waiting to join right now. Please try again in a moment.");
    }
    const req: JoinRequest = { id: randomUUID(), socketId, name, device, at: now };
    this.joinRequests.set(req.id, req);
    this.mgr.trackPending(socketId, this.code, req.id);
    this.broadcastHost();
    return req;
  }

  removeJoinRequest(requestId: string): void {
    const req = this.joinRequests.get(requestId);
    if (!req) return;
    this.joinRequests.delete(requestId);
    this.mgr.untrackPending(req.socketId);
    this.broadcastHost();
  }

  setLocked(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const locked = p.locked === true;
    if (this.locked === locked) return;
    this.locked = locked;
    if (!locked) this.deniedDevices.clear();
    const who = this.members.get(byId)?.name ?? "Host";
    this.system(locked ? `${who} locked the room. New people will need to ask to join.` : `${who} opened the room. Anyone with the link can join.`);
    this.broadcast();
  }

  private admitOne(req: JoinRequest): void {
    this.joinRequests.delete(req.id);
    this.mgr.untrackPending(req.socketId);
    if (this.isBanned(null, req.device)) {
      this.mgr.transport.emit(req.socketId, "room:joinResult", { code: this.code, ok: false, error: "The host has banned you from this room." });
      this.broadcastHost();
      return;
    }
    if (req.device) this.deniedDevices.delete(req.device);
    const member = this.addMember(req.name, req.socketId, req.device);
    this.mgr.bind(req.socketId, this.code, member.id);
    this.welcome(member);
    this.mgr.transport.emit(req.socketId, "room:joinResult", { code: this.code, ok: true, playerId: member.id, token: member.token });
  }

  admit(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const queue = [...this.joinRequests.values()].sort((a, b) => a.at - b.at);
    const wanted = p.all === true ? queue : queue.filter((r) => r.id === p.requestId);
    if (!wanted.length) {
      if (p.all === true) return;
      throw new RoomError("That request is no longer waiting.");
    }
    if (this.isFull) throw new RoomError("This room is full.");
    for (const req of wanted) {
      if (this.isFull) break;
      this.admitOne(req);
    }
  }

  deny(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const req = typeof p.requestId === "string" ? this.joinRequests.get(p.requestId) : undefined;
    if (!req) throw new RoomError("That request is no longer waiting.");
    this.joinRequests.delete(req.id);
    this.mgr.untrackPending(req.socketId);
    const cooldown = this.mgr.timing.joinDenyCooldownMs;
    if (req.device && cooldown > 0) this.deniedDevices.set(req.device, Date.now() + cooldown);
    this.mgr.transport.emit(req.socketId, "room:joinResult", { code: this.code, ok: false, error: "The host declined your request to join." });
    this.broadcastHost();
  }

  /* ----- people ----- */

  requireHost(id: string): void {
    if (id !== this.hostId) throw new RoomError("Only the host can do that.");
  }

  kick(byId: string, p: Record<string, unknown>): void {
    this.requireHost(byId);
    const target = typeof p.playerId === "string" ? this.members.get(p.playerId) : undefined;
    if (!target) throw new RoomError("That person isn't in the room.");
    if (target.id === byId) throw new RoomError("You can't remove yourself.");
    const ban = p.ban === true;
    if (ban) {
      this.banned.add(target.token);
      if (target.device) this.banned.add(target.device);
    }
    this.emit(target, "room:kicked", { reason: ban ? "The host banned you from this room." : "The host removed you from the room." });
    this.removeMember(target.id, ban ? "banned" : "kicked");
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
    const m = this.members.get(byId)!;
    const text = cleanText(p.text, MAX_CHAT);
    if (!text) return;
    const now = Date.now();
    const { chatWindowMs, chatMaxPerWindow, chatMinGapMs, chatRepeatMs, chatMaxRepeats } = this.mgr.timing;
    m.chatTimes = m.chatTimes.filter((t) => now - t < chatWindowMs);
    const lastAt = m.chatTimes[m.chatTimes.length - 1] ?? -Infinity;
    if (m.chatTimes.length >= chatMaxPerWindow || now - lastAt < chatMinGapMs) throw new RoomError("Slow down a little.");
    const last = m.lastChat;
    const sameRecent = !!last && last.text.toLowerCase() === text.toLowerCase() && now - last.at < chatRepeatMs;
    if (sameRecent && last.count >= chatMaxRepeats) throw new RoomError("You just said that.");
    m.chatTimes.push(now);
    m.lastChat = { text, at: now, count: sameRecent ? last.count + 1 : 1 };
    this.pushChat({ kind: "chat", playerId: m.id, name: m.name, text, ...(m.at ? { tableId: m.at } : {}) });
  }

  /** Tear down timers and games (room is being deleted). */
  dispose(): void {
    for (const t of this.tables.values()) t.dispose();
    this.tables.clear();
    this.clearIdle();
    for (const req of this.joinRequests.values()) {
      this.mgr.untrackPending(req.socketId);
      this.mgr.transport.emit(req.socketId, "room:joinResult", { code: this.code, ok: false, error: "This room is no longer open." });
    }
    this.joinRequests.clear();
    for (const m of this.members.values()) {
      if (m.removalTimer) clearTimeout(m.removalTimer);
      if (m.socketId) this.mgr.unbind(m.socketId);
    }
    this.revokeVoice("close", () => this.mgr.voice.closeRoom(this.voiceRoomId));
  }
}
