/**
 * Hold'em GameModule: table management around the pure hand engine.
 * Owns stacks between hands, seat statuses, the button, turn timers and the
 * pacing of street deals / runouts. The engine (engine.ts) owns one hand.
 */
import { randomInt } from "node:crypto";
import type { RoomPlayer } from "../../../shared/protocol";
import {
  DEFAULT_HOLDEM_SETTINGS,
  type HoldemAction,
  type HoldemActionType,
  type HoldemSettings,
  type HoldemView,
  type SeatStatus,
} from "../../../shared/holdem/types";
import { GameError, type GameHost, type GameInstance, type GameModule } from "../types";
import { AutoDeal, sanitizeAutoDealSeconds } from "../autoDeal";
import * as engine from "./engine";
import { holdemBot } from "./bot";
import type { HandState } from "./engine";

/** Pacing delays (ms). Mutable so tests can shrink them. */
export const timing = {
  /** Before the first hand, so the client's shuffle animation can play. */
  firstHand: 2000,
  /** After an action that closes a betting round, before dealing / settling. */
  advance: 700,
  /** Between steps of an all-in runout. */
  runout: 1400,
  /** Time limit for a disconnected actor (also applies when turnSeconds is 0). */
  disconnectedTurn: 20_000,
};

const ACTION_TYPES: readonly HoldemActionType[] = ["fold", "check", "call", "bet", "raise"];
/** Consecutive timeouts before a player is sat out. */
const MAX_TIMEOUTS = 2;
const MAX_STACK = 10_000_000;
const MAX_ADJUST = 1_000_000;
const fmt = (n: number) => n.toLocaleString("en-US");

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Integer from a number or numeric string, else `fallback`. */
function toInt(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

export function sanitizeHoldemSettings(input: unknown): HoldemSettings {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_HOLDEM_SETTINGS;
  const startingStack = clamp(toInt(o.startingStack, d.startingStack), 100, 1_000_000);
  const bigBlind = clamp(toInt(o.bigBlind, d.bigBlind), 2, Math.floor(startingStack / 10));
  const smallBlind = clamp(toInt(o.smallBlind, Math.floor(bigBlind / 2)), 1, bigBlind);
  const t = toInt(o.turnSeconds, d.turnSeconds);
  const turnSeconds = t <= 0 ? 0 : clamp(t, 10, 120);
  const autoDealSeconds = sanitizeAutoDealSeconds(o.autoDealSeconds, d.autoDealSeconds);
  const maxPlayers = 15;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    startingStack,
    smallBlind,
    bigBlind,
    turnSeconds,
    autoDealSeconds,
    maxPlayers,
    beginnerHelp: bool(o.beginnerHelp, d.beginnerHelp),
    allowRebuy: bool(o.allowRebuy, d.allowRebuy),
  };
}

/** Crypto-backed float in [0, 1) for shuffling. */
const cryptoRng = () => randomInt(0, 2 ** 47) / 2 ** 47;

interface Seat {
  stack: number;
  status: SeatStatus;
  timeouts: number;
}

class HoldemGame implements GameInstance {
  private settings: HoldemSettings;
  private table = new Map<string, Seat>();
  private connected = new Map<string, boolean>();
  private hand: HandState | null = null;
  private phase: HoldemView["phase"] = "idle";
  private handNo = 0;
  private prevButtonSeat: number | null = null;
  private turnDeadline: number | null = null;
  private nextHandAt: number | null = null;
  private turnTimer: NodeJS.Timeout | null = null;
  private stepTimer: NodeJS.Timeout | null = null;
  private nextHandTimer: NodeJS.Timeout | null = null;
  private readonly autoDeal = new AutoDeal(() => this.guard(() => this.onAutoDeal()));
  private disposed = false;

  constructor(private host: GameHost, settings: HoldemSettings) {
    this.settings = settings;
    for (const p of host.players()) {
      this.table.set(p.id, { stack: settings.startingStack, status: "waiting", timeouts: 0 });
      this.connected.set(p.id, p.connected);
    }
    this.scheduleNextHand(timing.firstHand);
  }

  /* ---------------- GameInstance ---------------- */

  viewFor(playerId: string): HoldemView {
    const stacks: Record<string, number> = {};
    const status: Record<string, SeatStatus> = {};
    const live = this.hand && this.hand.street !== "complete" ? this.hand : null;
    for (const [id, seat] of this.table) {
      const hp = live?.players.find((p) => p.id === id);
      stacks[id] = hp ? hp.stack : seat.stack;
      status[id] = seat.status;
    }
    return {
      game: "holdem",
      settings: this.settings,
      phase: this.phase,
      stacks,
      status,
      turnDeadline: this.turnDeadline,
      serverNow: Date.now(),
      nextHandAt: this.nextHandAt ?? this.autoDeal.view()?.at ?? null,
      autoDeal: this.autoDeal.view(),
      canDeal: this.phase !== "hand" && !this.nextHandTimer && this.eligibleCount() >= 2,
      hand: this.hand ? engine.handView(this.hand, playerId) : null,
    };
  }

  handleAction(playerId: string, raw: unknown): void {
    const action = parseAction(raw);
    const hand = this.hand;
    if (!hand || this.phase !== "hand" || hand.toActId !== playerId) throw new GameError("It's not your turn.");
    engine.applyAction(hand, playerId, action);
    const seat = this.table.get(playerId);
    if (seat) seat.timeouts = 0;
    this.afterAction();
  }

  handleCommand(playerId: string, cmd: { type: string; [k: string]: unknown }): void {
    const seat = this.table.get(playerId);
    if (!seat) throw new GameError("You're not at this table.");
    const name = this.nameOf(playerId);
    switch (cmd?.type) {
      case "sit-out":
        // Takes effect from the next hand; a hand in progress is played out (timeouts handle absence).
        if (seat.status === "busted" || seat.status === "sitting-out") return;
        seat.status = "sitting-out";
        this.host.systemMessage(`${name} is sitting out.`);
        if (this.phase === "between" && this.eligibleCount() < 2) this.autoDeal.clear();
        break;
      case "sit-in":
        if (seat.status === "busted") throw new GameError("You're out of chips.");
        if (seat.status !== "sitting-out") return;
        seat.status = "waiting";
        seat.timeouts = 0;
        this.host.systemMessage(`${name} is back.`);
        this.maybeArmAutoDeal();
        break;
      case "deal": {
        // The host confirms every new hand. If the host is away, anyone seated may deal.
        const hostId = this.host.hostId();
        const hostHere = this.host.players().some((p) => p.id === hostId && p.connected);
        if (playerId !== hostId && hostHere) throw new GameError("Only the host can deal the next hand.");
        if (this.phase === "hand") throw new GameError("A hand is already being played.");
        if (this.nextHandTimer) return;
        if (this.eligibleCount() < 2) throw new GameError("You need at least two players with chips to deal.");
        this.autoDeal.clear();
        this.startNextHand();
        return;
      }
      case "pause": {
        if (this.phase !== "between" || this.nextHandTimer) return;
        if (!this.autoDeal.pause(playerId)) return;
        break;
      }
      case "resume": {
        if (this.phase !== "between" || this.nextHandTimer) return;
        if (this.eligibleCount() < 2) {
          this.autoDeal.clear();
          break;
        }
        if (!this.autoDeal.resume()) return;
        break;
      }
      case "show":
        if (!this.hand || this.phase === "hand") throw new GameError("You can show your cards once the hand is over.");
        engine.showHand(this.hand, playerId);
        break;
      case "rebuy":
        if (!this.settings.allowRebuy) throw new GameError("Rebuys are turned off at this table.");
        if (seat.status !== "busted") throw new GameError("You can only rebuy when you're out of chips.");
        seat.stack = this.settings.startingStack;
        seat.status = "waiting";
        seat.timeouts = 0;
        this.host.systemMessage(`${name} rebought for ${fmt(seat.stack)}.`);
        this.maybeArmAutoDeal();
        break;
      case "adjust-chips": {
        if (playerId !== this.host.hostId()) throw new GameError("Only the host can change chips.");
        if (this.phase === "hand") throw new GameError("Finish this hand first. You can change chips between hands.");
        const mode = cmd.mode;
        if (mode !== "add" && mode !== "deduct" && mode !== "set") throw new GameError("Invalid chip change.");
        const rawAmt = typeof cmd.amount === "number" ? Math.round(cmd.amount) : NaN;
        const minAmt = mode === "set" ? 0 : 1;
        if (!Number.isFinite(rawAmt) || rawAmt < minAmt || rawAmt > MAX_ADJUST) {
          throw new GameError(mode === "set" ? `Enter an amount between 0 and ${fmt(MAX_ADJUST)}.` : `Enter an amount between 1 and ${fmt(MAX_ADJUST)}.`);
        }
        const target = cmd.target;
        const seated = this.host.players();
        const targets = target === "all" ? seated : seated.filter((p) => p.id === target);
        if (!targets.length) throw new GameError("That player isn't at the table.");

        for (const p of targets) {
          const s = this.table.get(p.id);
          if (!s) continue;
          if (mode === "add") s.stack = Math.min(MAX_STACK, s.stack + rawAmt);
          else if (mode === "deduct") s.stack = Math.max(0, s.stack - rawAmt);
          else s.stack = Math.min(MAX_STACK, Math.max(0, rawAmt));

          if (s.stack <= 0) {
            s.stack = 0;
            s.status = "busted";
          } else if (s.status === "busted") {
            s.status = "waiting";
            s.timeouts = 0;
          }
        }

        if (this.phase === "between") {
          if (this.eligibleCount() < 2) this.autoDeal.clear();
          else this.maybeArmAutoDeal();
        }

        const targetLabel = target === "all" ? "everyone" : targets[0].name;
        const msg =
          mode === "add"
            ? `${name} gave ${fmt(rawAmt)} chips to ${targetLabel}.`
            : mode === "deduct"
              ? `${name} deducted ${fmt(rawAmt)} chips from ${targetLabel}.`
              : `${name} set ${target === "all" ? "everyone's" : `${targetLabel}'s`} chips to ${fmt(rawAmt)}.`;
        this.host.systemMessage(msg, true);
        break;
      }
      default:
        throw new GameError("Unknown command.");
    }
    this.host.emitState();
  }

  playerJoined(p: RoomPlayer): void {
    if (!this.table.has(p.id)) {
      this.table.set(p.id, { stack: this.settings.startingStack, status: "waiting", timeouts: 0 });
    }
    this.connected.set(p.id, p.connected);
    this.host.emitState();
  }

  playerLeft(playerId: string): void {
    const hand = this.hand;
    // Their remaining stack leaves with them; chips already committed stay in the pot.
    const inLiveHand = hand && hand.street !== "complete" && hand.players.some((p) => p.id === playerId);
    this.table.delete(playerId);
    this.connected.delete(playerId);
    if (inLiveHand) {
      const wasActor = hand.toActId === playerId;
      engine.forceFold(hand, playerId);
      // Only re-run pacing if the fold changed whose turn it is / closed the round.
      if (wasActor || engine.needsAdvance(hand)) this.afterAction();
    } else if (this.phase === "between" && this.eligibleCount() < 2) {
      this.autoDeal.clear();
    }
    this.host.emitState();
  }

  playerConnection(playerId: string, connected: boolean): void {
    this.connected.set(playerId, connected);
    if (connected) {
      this.maybeArmAutoDeal();
    } else if (this.hand && this.phase === "hand" && this.hand.toActId === playerId) {
      // A disconnected actor gets at most `disconnectedTurn` ms.
      const limit = Date.now() + timing.disconnectedTurn;
      if (this.turnDeadline === null || this.turnDeadline > limit) this.setTurnTimer(limit);
    } else if (this.phase === "between" && this.eligibleCount() < 2) {
      this.autoDeal.clear();
    }
    this.host.emitState();
  }

  updateSettings(settings: unknown): void {
    // Already sanitized by the room. Blinds and timer take effect from the next hand / turn.
    this.settings = settings as HoldemSettings;
    if (this.settings.autoDealSeconds <= 0) this.autoDeal.clear();
    else this.maybeArmAutoDeal();
    this.host.emitState();
  }

  midRound(): boolean {
    return this.phase === "hand";
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer("turnTimer");
    this.clearTimer("stepTimer");
    this.clearTimer("nextHandTimer");
    this.autoDeal.clear();
  }

  /* ---------------- hand lifecycle ---------------- */

  private startNextHand(): void {
    this.nextHandTimer = null;
    this.autoDeal.clear();
    if (this.disposed) return;
    const seats = new Map(this.host.players().map((p) => [p.id, p.seat]));
    const eligible: engine.EnginePlayer[] = [];
    for (const [id, seat] of this.table) {
      if (seat.status !== "playing" && seat.status !== "waiting") continue;
      if (seat.stack <= 0 || !seats.has(id)) continue;
      if (!this.connected.get(id)) {
        seat.status = "sitting-out";
        continue;
      }
      eligible.push({ id, seat: seats.get(id)!, stack: seat.stack });
    }

    if (eligible.length < 2) {
      if (this.phase !== "idle") this.host.systemMessage("Waiting for more players…");
      this.phase = "idle";
      this.hand = null;
      this.nextHandAt = null;
      this.turnDeadline = null;
      this.host.emitState();
      return;
    }

    eligible.sort((a, b) => a.seat - b.seat);
    for (const p of eligible) this.table.get(p.id)!.status = "playing";
    this.handNo += 1;
    this.hand = engine.startHand({
      players: eligible,
      prevButtonSeat: this.prevButtonSeat,
      handNo: this.handNo,
      smallBlind: this.settings.smallBlind,
      bigBlind: this.settings.bigBlind,
      rng: cryptoRng,
    });
    this.prevButtonSeat = this.hand.buttonSeat;
    this.phase = "hand";
    this.nextHandAt = null;
    this.afterAction();
  }

  /** Called after any change to the hand: settle, schedule an advance, or start the actor's clock. */
  private afterAction(): void {
    const hand = this.hand;
    if (!hand || this.disposed) return;
    this.clearTimer("stepTimer");
    if (hand.street === "complete") {
      this.finishHand();
    } else if (engine.needsAdvance(hand)) {
      this.clearTurn();
      this.scheduleStep(timing.advance);
    } else {
      this.startTurnClock();
    }
    this.host.emitState();
  }

  private scheduleStep(delay: number): void {
    this.stepTimer = setTimeout(() => this.guard(() => this.step()), delay);
  }

  /** One engine.advance(), then keep going (runout) or hand control to the next actor. */
  private step(): void {
    this.stepTimer = null;
    const hand = this.hand;
    if (!hand || this.disposed || hand.street === "complete") return;
    engine.advance(hand);
    // (cast: TS narrowed `street` above and doesn't know advance() mutates it)
    if ((hand.street as string) === "complete") {
      this.finishHand();
    } else if (engine.needsAdvance(hand)) {
      // toActId stays null: all-in runout (or nobody left who can act).
      this.scheduleStep(timing.runout);
    } else {
      this.startTurnClock();
    }
    this.host.emitState();
  }

  private finishHand(): void {
    const hand = this.hand!;
    this.clearTurn();
    const final = engine.stacksOf(hand);
    for (const p of hand.players) {
      const seat = this.table.get(p.id);
      if (!seat) continue; // left mid-hand
      seat.stack = final[p.id] ?? seat.stack;
      if (seat.stack <= 0) {
        seat.stack = 0;
        seat.status = "busted";
        this.host.systemMessage(`${this.nameOf(p.id)} is out of chips.`);
      }
    }
    // Between hands: auto-deal countdown (unless manual) with pause/resume for any player.
    this.phase = "between";
    this.nextHandAt = null;
    this.maybeArmAutoDeal();
  }

  private maybeArmAutoDeal(): void {
    if (this.phase !== "between" || this.nextHandTimer || this.autoDeal.view()) return;
    if (this.settings.autoDealSeconds > 0 && this.eligibleCount() >= 2) {
      this.autoDeal.start(this.settings.autoDealSeconds);
    }
  }

  private onAutoDeal(): void {
    if (this.disposed || this.phase !== "between") return;
    if (this.eligibleCount() < 2) {
      this.autoDeal.clear();
      this.host.emitState();
      return;
    }
    this.startNextHand();
  }

  /** Players who would be dealt in if a hand started now. */
  private eligibleCount(): number {
    const seated = new Set(this.host.players().map((p) => p.id));
    let n = 0;
    for (const [id, seat] of this.table) {
      if ((seat.status === "playing" || seat.status === "waiting") && seat.stack > 0 && seated.has(id) && this.connected.get(id)) n++;
    }
    return n;
  }

  private scheduleNextHand(delay: number): void {
    this.clearTimer("nextHandTimer");
    this.nextHandAt = Date.now() + delay;
    this.nextHandTimer = setTimeout(() => this.guard(() => this.startNextHand()), delay);
  }


  /* ---------------- turn timer ---------------- */

  private startTurnClock(): void {
    const actor = this.hand?.toActId;
    if (!actor) return this.clearTurn();
    const now = Date.now();
    let deadline = this.settings.turnSeconds > 0 ? now + this.settings.turnSeconds * 1000 : null;
    if (!this.connected.get(actor)) {
      const limit = now + timing.disconnectedTurn;
      deadline = deadline === null ? limit : Math.min(deadline, limit);
    }
    if (deadline === null) this.clearTurn();
    else this.setTurnTimer(deadline);
  }

  private setTurnTimer(deadline: number): void {
    this.clearTimer("turnTimer");
    this.turnDeadline = deadline;
    const actor = this.hand?.toActId;
    this.turnTimer = setTimeout(
      () => this.guard(() => this.onTimeout(actor ?? null)),
      Math.max(0, deadline - Date.now()),
    );
  }

  private clearTurn(): void {
    this.clearTimer("turnTimer");
    this.turnDeadline = null;
  }

  private onTimeout(actor: string | null): void {
    this.turnTimer = null;
    const hand = this.hand;
    if (!hand || this.disposed || !actor || hand.toActId !== actor) return;
    engine.applyAction(hand, actor, engine.timeoutAction(hand, actor));
    const seat = this.table.get(actor);
    if (seat) {
      seat.timeouts += 1;
      if (seat.timeouts >= MAX_TIMEOUTS && seat.status === "playing") {
        // Still plays out (folds/checks) this hand; not dealt into the next one.
        seat.status = "sitting-out";
        this.host.systemMessage(`${this.nameOf(actor)} is sitting out after timing out.`);
      }
    }
    this.afterAction();
  }

  /* ---------------- helpers ---------------- */

  private clearTimer(key: "turnTimer" | "stepTimer" | "nextHandTimer"): void {
    const t = this[key];
    if (t) clearTimeout(t);
    this[key] = null;
  }

  /** Timer callbacks must never throw into the event loop. */
  private guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.error("[holdem] timer error", err);
    }
  }

  private nameOf(id: string): string {
    return this.host.players().find((p) => p.id === id)?.name ?? "A player";
  }
}

function parseAction(raw: unknown): HoldemAction {
  if (!raw || typeof raw !== "object") throw new GameError("Invalid action.");
  const { type, amount } = raw as Record<string, unknown>;
  if (typeof type !== "string" || !ACTION_TYPES.includes(type as HoldemActionType)) throw new GameError("Invalid action.");
  if (amount === undefined || amount === null) return { type: type as HoldemActionType };
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) throw new GameError("Invalid amount.");
  return { type: type as HoldemActionType, amount: Math.floor(amount) };
}

export const holdemModule: GameModule<HoldemSettings> = {
  id: "holdem",
  minPlayers: 2,
  maxPlayers: 15,
  defaultSettings: DEFAULT_HOLDEM_SETTINGS,
  sanitizeSettings: sanitizeHoldemSettings,
  seatsFor: (s) => s.maxPlayers,
  create: (host, settings) => new HoldemGame(host, settings),
  bot: holdemBot,
};
