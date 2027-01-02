/**
 * Shared table flow for simple turn-based card games (Bluff, Joker):
 * deal -> short "dealing" pause -> turns with a clock -> game over -> host deals again.
 * Subclasses supply the rules; this class owns timers, connections and the host's deal command.
 */
import type { RoomPlayer, TableLive } from "../../shared/protocol";
import { AutoDeal } from "./autoDeal";
import { GameError, type GameHost, type GameInstance } from "./types";

export const turnTiming = {
  /** Pause after dealing so clients can animate it. */
  dealing: 1800,
  /** Turn limit for a disconnected player (also when the table has no turn limit). */
  disconnectedTurn: 20_000,
};

export interface TurnSettings {
  turnSeconds: number;
  autoDealSeconds: number;
}

export abstract class TurnGame<S extends TurnSettings> implements GameInstance {
  protected phase: "dealing" | "playing" | "over" = "dealing";
  protected gameNo = 0;
  protected connected = new Map<string, boolean>();
  protected turnDeadline: number | null = null;
  private turnTimer: NodeJS.Timeout | null = null;
  private dealTimer: NodeJS.Timeout | null = null;
  private readonly autoDeal = new AutoDeal(() => this.guard(() => this.onAutoDeal()));
  private disposed = false;

  constructor(protected host: GameHost, protected settings: S, private minPlayers: number) {
    for (const p of host.players()) this.connected.set(p.id, p.connected);
  }

  /** Deal the first game. Call right after construction (subclass fields aren't ready inside super()). */
  begin(): this {
    this.newGame();
    return this;
  }

  /* ----- rules supplied by each game ----- */

  /** Deal a fresh game for these players (seat order). */
  protected abstract startGame(players: string[], gameNo: number): void;
  /** Whose turn it is, or null. */
  protected abstract turnOf(): string | null;
  /** Validate and apply a move (throw GameError for illegal ones). */
  protected abstract applyAction(playerId: string, raw: unknown): void;
  /** Make the automatic move for a player who ran out of time. */
  protected abstract applyTimeout(playerId: string): void;
  protected abstract isOver(): boolean;
  /** Remove a player from the running game. */
  protected abstract removeFromGame(playerId: string): void;
  /** Ids taking part in the current game. */
  protected abstract inGame(): string[];
  /** Game-specific part of the view for one viewer. */
  protected abstract gameView(viewer: string): Record<string, unknown>;
  /** Short public progress line, e.g. "12 in the pile". */
  protected abstract liveDetail(): string | null;
  protected abstract readonly gameKey: string;
  /** Called when a game finishes (for chat lines). */
  protected onOver(): void {}

  /* ----- GameInstance ----- */

  viewFor(playerId: string): unknown {
    return {
      game: this.gameKey,
      settings: this.settings,
      phase: this.phase,
      gameNo: this.gameNo,
      turnDeadline: this.turnDeadline,
      serverNow: Date.now(),
      autoDeal: this.autoDeal.view(),
      canDeal: this.phase === "over" && this.seated().length >= this.minPlayers,
      ...this.gameView(playerId),
    };
  }

  live(): TableLive {
    return { label: `Game ${this.gameNo}`, detail: this.phase === "over" ? "Between games" : this.liveDetail(), turnId: this.phase === "playing" ? this.turnOf() : null };
  }

  handleAction(playerId: string, raw: unknown): void {
    if (this.phase === "dealing") throw new GameError("Hang on, the cards are still being dealt.");
    if (this.phase === "over") throw new GameError("The game is over.");
    if (!this.inGame().includes(playerId)) throw new GameError("You're not in this game. You'll be dealt in next game.");
    this.applyAction(playerId, raw);
    this.afterChange();
  }

  handleCommand(playerId: string, cmd: { type: string; [k: string]: unknown }): void {
    switch (cmd?.type) {
      case "deal": {
        const hostId = this.host.hostId();
        const hostHere = this.host.players().some((p) => p.id === hostId && p.connected);
        if (playerId !== hostId && hostHere) throw new GameError("Only the host can deal a new game.");
        if (this.phase !== "over") throw new GameError("A game is already in progress.");
        if (this.seated().length < this.minPlayers) throw new GameError(`You need at least ${this.minPlayers} players.`);
        this.autoDeal.clear();
        this.newGame();
        return;
      }
      case "pause": {
        if (this.phase !== "over") return;
        if (!this.autoDeal.pause(playerId)) return;
        this.host.emitState();
        return;
      }
      case "resume": {
        if (this.phase !== "over") return;
        if (this.seated().length < this.minPlayers) {
          this.autoDeal.clear();
          this.host.emitState();
          return;
        }
        if (!this.autoDeal.resume()) return;
        this.host.emitState();
        return;
      }
      default:
        throw new GameError("Unknown command.");
    }
  }

  playerJoined(p: RoomPlayer): void {
    this.connected.set(p.id, p.connected);
    this.maybeArmAutoDeal();
    this.host.emitState();
  }

  playerLeft(playerId: string): void {
    this.connected.delete(playerId);
    if (this.phase !== "over" && this.inGame().includes(playerId)) {
      this.removeFromGame(playerId);
      this.afterChange();
    } else if (this.phase === "over" && this.seated().length < this.minPlayers) {
      this.autoDeal.clear();
    }
    this.host.emitState();
  }

  playerConnection(playerId: string, connected: boolean): void {
    this.connected.set(playerId, connected);
    if (!connected && this.phase === "playing" && this.turnOf() === playerId) {
      const limit = Date.now() + turnTiming.disconnectedTurn;
      if (this.turnDeadline === null || this.turnDeadline > limit) this.setTurnTimer(limit);
    }
    this.host.emitState();
  }

  updateSettings(settings: unknown): void {
    this.settings = settings as S;
    if (this.settings.autoDealSeconds <= 0) this.autoDeal.clear();
    else this.maybeArmAutoDeal();
    this.host.emitState();
  }

  midRound(): boolean {
    return this.phase !== "over";
  }

  dispose(): void {
    this.disposed = true;
    this.clearTurn();
    if (this.dealTimer) clearTimeout(this.dealTimer);
    this.dealTimer = null;
    this.autoDeal.clear();
  }

  /* ----- flow ----- */

  /** Seated players, in seat order. */
  protected seated(): string[] {
    return this.host.players().map((p) => p.id);
  }

  private newGame(): void {
    const players = this.seated();
    if (players.length < this.minPlayers) return;
    this.autoDeal.clear();
    this.gameNo += 1;
    this.startGame(players, this.gameNo);
    this.phase = "dealing";
    this.clearTurn();
    if (this.dealTimer) clearTimeout(this.dealTimer);
    this.dealTimer = setTimeout(() => this.guard(() => {
      this.dealTimer = null;
      if (this.disposed) return;
      this.phase = "playing";
      this.afterChange();
    }), turnTiming.dealing);
    this.host.emitState();
  }

  /** After any change: finish the game or restart the turn clock for whoever is up. */
  protected afterChange(): void {
    if (this.disposed) return;
    if (this.phase !== "dealing" && this.isOver()) {
      if (this.phase !== "over") {
        this.phase = "over";
        this.onOver();
        this.maybeArmAutoDeal();
      }
      this.clearTurn();
    } else if (this.phase === "playing") {
      this.startTurnClock();
    }
    this.host.emitState();
  }

  private maybeArmAutoDeal(): void {
    if (this.phase !== "over" || this.autoDeal.view()) return;
    if (this.settings.autoDealSeconds > 0 && this.seated().length >= this.minPlayers) {
      this.autoDeal.start(this.settings.autoDealSeconds);
    }
  }

  private onAutoDeal(): void {
    if (this.disposed || this.phase !== "over") return;
    if (this.seated().length < this.minPlayers) {
      this.autoDeal.clear();
      this.host.emitState();
      return;
    }
    this.newGame();
  }

  private startTurnClock(): void {
    const actor = this.turnOf();
    if (!actor) return this.clearTurn();
    const now = Date.now();
    let deadline = this.settings.turnSeconds > 0 ? now + this.settings.turnSeconds * 1000 : null;
    if (!this.connected.get(actor)) deadline = Math.min(deadline ?? Infinity, now + turnTiming.disconnectedTurn);
    if (deadline === null) this.clearTurn();
    else this.setTurnTimer(deadline);
  }

  private setTurnTimer(deadline: number): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnDeadline = deadline;
    const actor = this.turnOf();
    this.turnTimer = setTimeout(() => this.guard(() => {
      this.turnTimer = null;
      if (this.disposed || this.phase !== "playing" || !actor || this.turnOf() !== actor) return;
      this.applyTimeout(actor);
      this.afterChange();
    }), Math.max(0, deadline - Date.now()));
  }

  private clearTurn(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.turnDeadline = null;
  }

  protected guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.error(`[${this.gameKey}] timer error`, err);
    }
  }

  protected nameOf(id: string): string {
    return this.host.players().find((p) => p.id === id)?.name ?? "A player";
  }
}

export const clampInt = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
