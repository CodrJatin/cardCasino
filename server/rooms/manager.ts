/**
 * Every open room, and which socket belongs to whom. Transport-agnostic: each
 * entry point takes the caller's socket id plus an untrusted payload, and
 * throws RoomError / GameError / EngineError for user-facing failures (the
 * socket layer turns those into acks).
 */
import { randomInt } from "node:crypto";
import { CODE_ALPHABET, CODE_LENGTH, MAX_ROOM_PEOPLE, type JoinResponse, type JoinResult, type RoomPeekResult, type VoiceTokenResult } from "../../shared/protocol";
import { getModule } from "../games/registry";
import { DISABLED_VOICE, type VoiceService } from "../voice";
import {
  DEFAULT_ROOM_TIMING,
  RoomError,
  VOICE_TOKEN_MAX_PER_WINDOW,
  VOICE_TOKEN_MIN_GAP_MS,
  VOICE_TOKEN_WINDOW_MS,
  asObj,
  cleanDevice,
  normalizeCode,
  type RoomTiming,
  type Transport,
} from "./common";
import { Room } from "./room";
import type { Table } from "./table";

const NO_ROOM = "No room with that code.";

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  /** socket id -> the person it speaks for. */
  private bindings = new Map<string, { code: string; playerId: string }>();
  /** socket id -> pending admit request in a locked room. */
  private pendingJoins = new Map<string, { code: string; requestId: string }>();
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

  bind(socketId: string, code: string, playerId: string): void {
    this.bindings.set(socketId, { code, playerId });
  }
  unbind(socketId: string): void {
    this.bindings.delete(socketId);
  }
  trackPending(socketId: string, code: string, requestId: string): void {
    this.pendingJoins.set(socketId, { code, requestId });
  }
  untrackPending(socketId: string): void {
    this.pendingJoins.delete(socketId);
  }

  deleteRoom(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.dispose();
    this.rooms.delete(code);
  }

  /** The caller's room + member id, or a RoomError. */
  private caller(socketId: string): { room: Room; playerId: string } {
    const b = this.bindings.get(socketId);
    const room = b && this.rooms.get(b.code);
    if (!b || !room?.members.has(b.playerId)) throw new RoomError("You're not in a room.");
    return { room, playerId: b.playerId };
  }

  /** The table the caller has a seat at. Watchers never get past this. */
  private seat(socketId: string): { table: Table; playerId: string } {
    const { room, playerId } = this.caller(socketId);
    const table = room.tableOf(playerId);
    if (!table) throw new RoomError("You're not sitting at a table.");
    return { table, playerId };
  }

  /** If this socket is already in a room (or knocking) elsewhere, give that up first. */
  private releaseSocket(socketId: string, keep?: { code: string; playerId?: string }): void {
    const pending = this.pendingJoins.get(socketId);
    if (pending && (!keep || pending.code !== keep.code || keep.playerId)) this.cancelJoin(socketId);
    const b = this.bindings.get(socketId);
    if (!b || (keep?.playerId && b.code === keep.code && b.playerId === keep.playerId)) return;
    this.leave(socketId);
  }

  private result(room: Room, playerId: string): JoinResult {
    return { code: room.code, playerId, token: room.members.get(playerId)!.token };
  }

  /* ----- getting in and out ----- */

  create(socketId: string, payload: unknown): JoinResult {
    const p = asObj(payload);
    if (!getModule(p.gameId)) throw new RoomError("That game isn't available yet.");
    this.releaseSocket(socketId);
    const code = this.newCode();
    const room = new Room(code, this);
    const member = room.addMember(p.name, socketId, cleanDevice(p.device));
    room.name = `${member.name}'s room`;
    this.rooms.set(code, room);
    this.bind(socketId, code, member.id);
    room.openTable(member.id, { gameId: p.gameId, settings: p.settings });
    return this.result(room, member.id);
  }

  join(socketId: string, payload: unknown): JoinResponse {
    const p = asObj(payload);
    const code = normalizeCode(p.code);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) throw new RoomError(NO_ROOM);

    const token = typeof p.token === "string" && p.token.length <= 64 ? p.token : null;
    const device = cleanDevice(p.device);
    if (room.isBanned(token, device)) throw new RoomError("The host has banned you from this room.");
    const existing = token ? [...room.members.values()].find((m) => m.token === token) : undefined;
    if (existing) {
      this.releaseSocket(socketId, { code: room.code, playerId: existing.id });
      this.bind(socketId, room.code, existing.id);
      room.reclaim(existing, socketId);
      return this.result(room, existing.id);
    }

    if (room.isFull) throw new RoomError("This room is full.");
    if (room.locked && !room.knows(device)) {
      this.releaseSocket(socketId, { code: room.code });
      if (!this.rooms.has(room.code)) throw new RoomError(NO_ROOM);
      room.addJoinRequest(socketId, p.name, device);
      return { pending: true, code: room.code, roomName: room.name };
    }
    this.releaseSocket(socketId);
    if (!this.rooms.has(room.code)) throw new RoomError(NO_ROOM);
    const member = room.addMember(p.name, socketId, device);
    this.bind(socketId, room.code, member.id);
    room.welcome(member);
    return this.result(room, member.id);
  }

  cancelJoin(socketId: string): void {
    const p = this.pendingJoins.get(socketId);
    if (!p) return;
    this.pendingJoins.delete(socketId);
    this.rooms.get(p.code)?.removeJoinRequest(p.requestId);
  }

  peek(payload: unknown): RoomPeekResult {
    const code = normalizeCode(asObj(payload).code);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) throw new RoomError(NO_ROOM);
    return {
      roomName: room.name,
      people: room.members.size,
      maxPeople: MAX_ROOM_PEOPLE,
      locked: room.locked,
      tables: room.view().tables.map((t) => ({ no: t.no, gameId: t.gameId, players: t.players.length, maxPlayers: t.maxPlayers, status: t.status })),
    };
  }

  leave(socketId: string): void {
    this.cancelJoin(socketId);
    const b = this.bindings.get(socketId);
    if (!b) return;
    this.unbind(socketId);
    this.rooms.get(b.code)?.removeMember(b.playerId, "left");
  }

  disconnect(socketId: string): void {
    this.cancelJoin(socketId);
    const b = this.bindings.get(socketId);
    if (!b) return;
    this.unbind(socketId);
    const room = this.rooms.get(b.code);
    const m = room?.members.get(b.playerId);
    if (room && m?.socketId === socketId) room.disconnected(m);
  }

  /* ----- room ----- */

  lock(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.setLocked(playerId, asObj(payload));
  }
  admit(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.admit(playerId, asObj(payload));
  }
  deny(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.deny(playerId, asObj(payload));
  }
  kick(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.kick(playerId, asObj(payload));
  }
  rename(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.rename(playerId, asObj(payload));
  }
  chat(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.sendChat(playerId, asObj(payload));
  }

  /* ----- tables ----- */

  createTable(socketId: string, payload: unknown): { tableId: string } {
    const { room, playerId } = this.caller(socketId);
    return { tableId: room.openTable(playerId, asObj(payload)).id };
  }
  sit(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.sit(playerId, room.table(asObj(payload).tableId));
  }
  stand(socketId: string): void {
    const { room, playerId } = this.caller(socketId);
    room.stand(playerId);
  }
  look(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    const id = asObj(payload).tableId;
    room.look(playerId, id === null ? null : room.table(id).id);
  }
  call(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.call(playerId, asObj(payload).tableId);
  }
  closeTable(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.closeTable(playerId, asObj(payload).tableId);
  }
  unseat(socketId: string, payload: unknown): void {
    const { room, playerId } = this.caller(socketId);
    room.unseat(playerId, asObj(payload));
  }

  private managed(socketId: string, payload: unknown) {
    const { room, playerId } = this.caller(socketId);
    const p = asObj(payload);
    return { room, p, table: room.managed(playerId, p.tableId), by: room.members.get(playerId)!.name };
  }
  settings(socketId: string, payload: unknown): void {
    const { table, p, by } = this.managed(socketId, payload);
    table.configure(by, p.settings, p.tableName);
  }
  start(socketId: string, payload?: unknown): void {
    this.managed(socketId, payload).table.start();
  }
  end(socketId: string, payload?: unknown): void {
    const { table, room } = this.managed(socketId, payload);
    table.end();
    room.rescheduleAway();
  }
  addBot(socketId: string, payload?: unknown): void {
    this.managed(socketId, payload).table.addBot();
  }
  switchGame(socketId: string, payload: unknown): void {
    const { table, p } = this.managed(socketId, payload);
    table.switchGame(p.gameId);
  }

  /* ----- playing ----- */

  gameAction(socketId: string, action: unknown): void {
    const { table, playerId } = this.seat(socketId);
    if (!table.game) throw new RoomError("No game is running.");
    table.game.handleAction(playerId, action);
  }

  gameCommand(socketId: string, payload: unknown): void {
    const { table, playerId } = this.seat(socketId);
    if (!table.game) throw new RoomError("No game is running.");
    const cmd = asObj(payload);
    if (typeof cmd.type !== "string" || cmd.type.length > 32) throw new RoomError("Invalid command.");
    table.game.handleCommand(playerId, cmd as { type: string });
  }

  /* ----- voice ----- */

  async voiceToken(socketId: string, payload?: unknown): Promise<VoiceTokenResult> {
    if (!this.voice.enabled) throw new RoomError("Voice chat isn't enabled on this server.");
    const { room, playerId } = this.caller(socketId);
    const m = room.members.get(playerId)!;
    const now = Date.now();
    m.voiceTokenTimes = m.voiceTokenTimes.filter((t) => now - t < VOICE_TOKEN_WINDOW_MS);
    const lastAt = m.voiceTokenTimes[m.voiceTokenTimes.length - 1] ?? -Infinity;
    if (now - lastAt < VOICE_TOKEN_MIN_GAP_MS || m.voiceTokenTimes.length >= VOICE_TOKEN_MAX_PER_WINDOW) {
      throw new RoomError("Please wait a moment before rejoining voice.");
    }
    m.voiceTokenTimes.push(now);
    return this.voice.issueToken({ voiceRoomId: room.voiceRoomId, playerId, name: m.name, listenOnly: asObj(payload).listenOnly === true });
  }

  async voiceMute(socketId: string, payload: unknown): Promise<void> {
    if (!this.voice.enabled) throw new RoomError("Voice chat isn't enabled on this server.");
    const { room, playerId } = this.caller(socketId);
    room.requireHost(playerId);
    const targetId = asObj(payload).playerId;
    const target = typeof targetId === "string" ? room.members.get(targetId) : undefined;
    if (!target) throw new RoomError("That person isn't in voice.");
    if (target.id === playerId) throw new RoomError("Use the mute button to mute yourself.");
    const muted = await this.voice.muteParticipant(room.voiceRoomId, target.id);
    if (!muted) throw new RoomError(`${target.name} isn't unmuted in voice.`);
    room.system(`${room.members.get(playerId)?.name ?? "Host"} muted ${target.name} in voice.`, true);
  }

  /** Stop every room's timers (server shutdown / tests). */
  disposeAll(): void {
    for (const code of [...this.rooms.keys()]) this.deleteRoom(code);
  }
}
