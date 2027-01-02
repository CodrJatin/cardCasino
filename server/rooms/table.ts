/**
 * One table inside a room: seats, bots, settings and the running game.
 * Knows nothing about sockets; the room tells it who sits down or stands up
 * and delivers what it emits.
 */
import { randomInt, randomUUID } from "node:crypto";
import type { GameId, RoomPlayer, TableLive, TableView } from "../../shared/protocol";
import { gameInfo } from "../../shared/games";
import { getModule } from "../games/registry";
import type { BotDecision, GameHost, GameInstance, GameModule } from "../games/types";
import { AVATARS, BOT_NAMES, MAX_TABLE_NAME, RoomError, cleanText, userMessage } from "./common";
import { describeSettingsDiff } from "./settingsText";

/** Shortest pause before a bot acts (ms). Mutable so tests can shrink it. */
export const botTiming = { minThink: 150 };

/** Who can sit: a person in the room, or a bot owned by this table. */
export interface Sitter {
  id: string;
  name: string;
  avatar: number;
  connected: boolean;
  bot: boolean;
}

interface Seat {
  who: Sitter;
  seat: number;
  /** Order of sitting down, for passing on the host role. */
  order: number;
}

/** What a table needs from its room. */
export interface TableHooks {
  code: string;
  /** Names and avatars already used in the room (so bots don't clash with people). */
  taken(): { names: string[]; avatars: number[] };
  /** Send the personalised game view to everyone looking at this table. */
  sendViews(table: Table): void;
  /** Public progress changed. */
  liveChanged(table: Table): void;
  /** Seats, status or settings changed. */
  changed(): void;
  notice(table: Table, text: string, showInChat?: boolean): void;
  seatRefilled(table: Table, playerId: string): void;
}

export class Table {
  readonly seats = new Map<string, Seat>();
  hostId = "";
  status: TableView["status"] = "lobby";
  game: GameInstance | null = null;
  live: TableLive | null = null;
  private seatSeq = 0;
  private liveSig = "";
  /** One pending decision timer per bot, and each bot's private memory for the current game. */
  private botTimers = new Map<string, NodeJS.Timeout>();
  private botMem = new Map<string, Record<string, any>>();
  /** Settings last used for each game, so switching back restores them. */
  private savedSettings = new Map<GameId, unknown>();

  constructor(
    readonly id: string,
    readonly no: number,
    public module: GameModule<unknown>,
    public settings: unknown,
    public tableName: string,
    private hooks: TableHooks,
  ) {}

  get maxPlayers(): number {
    return this.module.seatsFor(this.settings);
  }
  get isFull(): boolean {
    return this.seats.size >= this.maxPlayers;
  }
  get humans(): Sitter[] {
    return [...this.seats.values()].filter((s) => !s.who.bot).sort((a, b) => a.order - b.order).map((s) => s.who);
  }
  get kept(): string[] {
    return this.game?.kept?.() ?? [];
  }

  /* ----- views ----- */

  players(): RoomPlayer[] {
    return [...this.seats.values()]
      .sort((a, b) => a.seat - b.seat)
      .map(({ who, seat }) => ({
        id: who.id,
        name: who.name,
        seat,
        avatar: who.avatar,
        isHost: who.id === this.hostId,
        connected: who.connected,
        ...(who.bot ? { bot: true } : {}),
      }));
  }

  view(): TableView {
    return {
      code: this.hooks.code,
      id: this.id,
      no: this.no,
      tableName: this.tableName,
      gameId: this.module.id,
      hostId: this.hostId,
      settings: this.settings,
      maxPlayers: this.maxPlayers,
      players: this.players(),
      kept: this.kept,
      status: this.status,
      live: this.live,
    };
  }

  /** The handle given to the running game. */
  private readonly gameHost: GameHost = {
    players: () => this.players(),
    emitState: () => this.emit(),
    systemMessage: (text, showInChat) => this.hooks.notice(this, text, showInChat),
    hostId: () => this.hostId,
    seatRefilled: (id) => this.hooks.seatRefilled(this, id),
  };

  /** The game changed: refresh viewers, the floor, and let bots think. */
  private emit(): void {
    if (!this.game) return;
    this.hooks.sendViews(this);
    this.refreshLive();
    this.driveBots();
  }

  private refreshLive(): void {
    const next = this.game?.live() ?? null;
    const sig = JSON.stringify(next);
    if (sig === this.liveSig) return;
    this.liveSig = sig;
    this.live = next;
    this.hooks.liveChanged(this);
  }

  /* ----- seats ----- */

  sit(who: Sitter): void {
    if (this.seats.has(who.id)) return;
    if (this.isFull) throw new RoomError("This table is full.");
    const used = new Set([...this.seats.values()].map((s) => s.seat));
    let seat = 0;
    while (used.has(seat)) seat++;
    this.seats.set(who.id, { who, seat, order: ++this.seatSeq });
    if (!who.bot && !this.seats.has(this.hostId)) this.hostId = who.id;
    this.hooks.notice(this, who.bot ? `${who.name} (bot) joined the table.` : `${who.name} sat down.`);
    // Mid-game: the game deals them in from the next hand.
    this.game?.playerJoined(this.players().find((p) => p.id === who.id)!);
    this.hooks.changed();
    this.emit();
  }

  /** Free a seat. `keep` holds on to chips for someone who is still in the room. */
  leave(id: string, opts: { keep?: boolean; text?: string; quiet?: boolean } = {}): void {
    const s = this.seats.get(id);
    if (!s) return;
    // Let the game fold them out while they are still listed as a player.
    try {
      this.game?.playerLeft(id, opts.keep);
    } catch (err) {
      console.error(`[room ${this.hooks.code}] playerLeft failed`, err);
    }
    this.clearBot(id);
    this.botMem.delete(id);
    this.seats.delete(id);
    if (!opts.quiet) this.hooks.notice(this, opts.text ?? `${s.who.name} left the table.`);
    if (this.hostId === id) this.passHost();
    // Bots never play on alone: with nobody left they go too, and the table waits empty.
    if (!this.humans.length) for (const b of [...this.seats.keys()]) this.leave(b, { quiet: true });
    this.hooks.changed();
    this.emit();
  }

  /** Host goes to whoever has been sitting longest and is connected. */
  private passHost(): void {
    const next = this.humans.find((m) => m.connected) ?? this.humans[0];
    this.hostId = next?.id ?? "";
    if (next) this.hooks.notice(this, `${next.name} now hosts this table.`);
  }

  connection(id: string, connected: boolean): void {
    if (this.seats.has(id)) this.game?.playerConnection(id, connected);
  }

  /* ----- host actions (the room checks who may call these) ----- */

  configure(by: string, raw: unknown, tableName: unknown): void {
    const next = this.module.sanitizeSettings(raw);
    const seats = this.module.seatsFor(next);
    if (seats < this.seats.size) throw new RoomError(`There are already ${this.seats.size} players at the table.`);
    const before = { name: this.tableName, settings: this.settings };
    if (tableName !== undefined) this.tableName = cleanText(tableName, MAX_TABLE_NAME) || this.tableName;
    this.settings = next;
    this.compactSeats(seats);
    this.game?.updateSettings(next);
    const diff = describeSettingsDiff(this.module.id, before.name, before.settings, this.tableName, next);
    if (diff.length) this.hooks.notice(this, `${by} updated settings: ${diff.join(" · ")}.`, true);
    this.hooks.changed();
  }

  /** After shrinking the table, move anyone sitting beyond the last seat into a free one. */
  private compactSeats(max: number): void {
    const used = new Set([...this.seats.values()].map((s) => s.seat));
    for (const s of this.seats.values()) {
      if (s.seat < max) continue;
      let free = 0;
      while (used.has(free)) free++;
      used.delete(s.seat);
      used.add(free);
      s.seat = free;
    }
  }

  start(): void {
    if (this.status === "playing") throw new RoomError("The game has already started.");
    if (this.seats.size < this.module.minPlayers) throw new RoomError(`You need at least ${this.module.minPlayers} players to start.`);
    this.clearAllBots();
    this.status = "playing";
    this.game = this.module.create(this.gameHost, this.settings);
    this.hooks.notice(this, "The game has started.");
    this.hooks.changed();
    this.emit();
  }

  end(): void {
    if (this.status !== "playing") throw new RoomError("No game is running.");
    this.stopGame();
    this.status = "lobby";
    this.hooks.notice(this, "The host ended the game.");
    this.hooks.changed();
  }

  /** Back to the waiting state without announcing anything (everybody has gone). */
  reset(): void {
    this.stopGame();
    this.status = "lobby";
  }

  private stopGame(): void {
    this.game?.dispose();
    this.game = null;
    this.live = null;
    this.liveSig = "";
    this.clearAllBots();
  }

  /** In the lobby, or between hands/rounds. A running table goes straight into the new game. */
  switchGame(gameId: unknown): void {
    const next = getModule(gameId);
    if (!next) throw new RoomError("That game isn't available.");
    if (next.id === this.module.id) return;
    if (this.game?.midRound()) throw new RoomError("Finish this round first. You can switch games between rounds.");
    const name = gameInfo(next.id).name;
    const bots = this.seats.size - this.humans.length;
    const needed = this.seats.size - (next.bot ? 0 : bots);
    let settings = next.sanitizeSettings(this.savedSettings.get(next.id) ?? next.defaultSettings);
    if (next.seatsFor(settings) < needed) settings = next.sanitizeSettings({ ...(settings as object), maxPlayers: needed });
    if (next.seatsFor(settings) < needed) throw new RoomError(`${name} seats at most ${next.seatsFor(settings)} players.`);
    if (this.status === "playing" && needed < next.minPlayers) throw new RoomError(`${name} needs at least ${next.minPlayers} players.`);

    this.savedSettings.set(this.module.id, this.settings);
    this.stopGame();
    if (!next.bot) for (const s of [...this.seats.values()]) if (s.who.bot) this.leave(s.who.id);
    this.module = next;
    this.settings = settings;
    this.compactSeats(next.seatsFor(settings));
    this.hooks.notice(this, `Switched to ${name}.`);
    if (this.status === "playing") this.game = next.create(this.gameHost, settings);
    this.hooks.changed();
    this.emit();
  }

  /* ----- bots ----- */

  addBot(): void {
    if (!this.module.bot) throw new RoomError("This game doesn't support bots yet.");
    if (this.isFull) throw new RoomError("This table is full.");
    const taken = this.hooks.taken();
    const names = new Set(taken.names.map((n) => n.toLowerCase()));
    const free = BOT_NAMES.filter((n) => !names.has(n.toLowerCase()));
    const base = free.length ? free[randomInt(free.length)] : `${BOT_NAMES[randomInt(BOT_NAMES.length)]} ${this.seats.size + 1}`;
    const faces = Array.from({ length: AVATARS }, (_, i) => i).filter((i) => !taken.avatars.includes(i));
    const avatar = faces.length ? faces[randomInt(faces.length)] : randomInt(AVATARS);
    this.sit({ id: randomUUID(), name: base, avatar, connected: true, bot: true });
  }

  private botDecision(id: string): BotDecision | null {
    const brain = this.module.bot;
    if (!this.game || !brain) return null;
    let mem = this.botMem.get(id);
    if (!mem) this.botMem.set(id, (mem = {}));
    try {
      return brain.decide(this.game.viewFor(id), id, mem);
    } catch (err) {
      console.error(`[room ${this.hooks.code}] bot decide failed`, err);
      return null;
    }
  }

  /** Give every idle bot a chance to (re)consider the table after any state change. */
  private driveBots(): void {
    if (!this.game || !this.module.bot) return;
    for (const { who } of this.seats.values()) {
      if (!who.bot || this.botTimers.has(who.id)) continue;
      const d = this.botDecision(who.id);
      if (d) this.scheduleBot(who.id, d);
    }
  }

  private scheduleBot(id: string, d: BotDecision): void {
    this.botTimers.set(id, setTimeout(() => this.runBot(id, d.key), Math.max(botTiming.minThink, d.thinkMs)));
  }

  private runBot(id: string, plannedKey: string): void {
    this.botTimers.delete(id);
    if (!this.seats.has(id) || !this.game) return;
    const d = this.botDecision(id);
    if (!d) return;
    // The table moved on while the bot was "thinking": think again about the new situation.
    if (d.key !== plannedKey) return this.scheduleBot(id, d);
    try {
      if (d.move.kind === "action") this.game.handleAction(id, d.move.payload);
      else this.game.handleCommand(id, d.move.payload);
    } catch (err) {
      if (userMessage(err) === null) console.error(`[room ${this.hooks.code}] bot move failed`, err);
    }
    this.driveBots();
  }

  private clearBot(id: string): void {
    const t = this.botTimers.get(id);
    if (t) clearTimeout(t);
    this.botTimers.delete(id);
  }

  private clearAllBots(): void {
    for (const id of [...this.botTimers.keys()]) this.clearBot(id);
    this.botMem.clear();
  }

  dispose(): void {
    this.stopGame();
  }
}
