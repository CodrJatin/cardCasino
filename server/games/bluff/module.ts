/** Bluff GameModule: wires the pure engine into the shared turn-game flow. */
import { randomInt } from "node:crypto";
import { RANKS, type Card, type Rank } from "../../../shared/cards";
import { DEFAULT_BLUFF_SETTINGS, type BluffAction, type BluffSettings } from "../../../shared/bluff/types";
import { GameError, type GameHost, type GameModule } from "../types";
import { sanitizeAutoDealSeconds } from "../autoDeal";
import { TurnGame, clampInt } from "../turnGame";
import * as engine from "./engine";
import { bluffBot } from "./bot";

const cryptoRng = () => randomInt(0, 2 ** 47) / 2 ** 47;

export function sanitizeBluffSettings(input: unknown): BluffSettings {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_BLUFF_SETTINGS;
  const decks = clampInt(o.decks, 0, 2, d.decks) as 0 | 1 | 2;
  const t = clampInt(o.turnSeconds, 0, 120, d.turnSeconds);
  const autoDealSeconds = sanitizeAutoDealSeconds(o.autoDealSeconds, d.autoDealSeconds);
  return { decks, turnSeconds: t <= 0 ? 0 : Math.max(10, t), autoDealSeconds, maxPlayers: 15 };
}

function parseAction(raw: unknown): BluffAction {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (o.type === "pass" || o.type === "call") return { type: o.type };
  if (o.type === "play") {
    if (!Array.isArray(o.cards) || o.cards.length > 8 || !o.cards.every((c) => typeof c === "string" && c.length === 2)) throw new GameError("Invalid cards.");
    const rank = typeof o.rank === "string" && RANKS.includes(o.rank as Rank) ? (o.rank as Rank) : undefined;
    return { type: "play", cards: o.cards as Card[], rank };
  }
  throw new GameError("Invalid action.");
}

class BluffGame extends TurnGame<BluffSettings> {
  protected readonly gameKey = "bluff";
  private s: engine.BluffState | null = null;

  constructor(host: GameHost, settings: BluffSettings) {
    super(host, settings, 2);
  }

  protected startGame(players: string[], gameNo: number): void {
    const decks = this.settings.decks || (players.length > 6 ? 2 : 1);
    this.s = engine.deal({ players, gameNo, decks, rng: cryptoRng });
  }
  protected turnOf() {
    return this.s?.turnId ?? null;
  }
  protected applyAction(id: string, raw: unknown) {
    engine.apply(this.s!, id, parseAction(raw));
  }
  protected applyTimeout(id: string) {
    const s = this.s!;
    s.seq += 1;
    s.log.push({ seq: s.seq, ts: Date.now(), kind: "timeout", playerId: id });
    engine.apply(s, id, engine.timeoutAction(s, id));
  }
  protected isOver() {
    return !!this.s?.winnerId;
  }
  protected removeFromGame(id: string) {
    if (this.s) engine.removePlayer(this.s, id);
  }
  protected inGame() {
    return this.s?.order ?? [];
  }
  protected liveDetail() {
    const n = this.s ? engine.view(this.s, "").pileCount : 0;
    return n ? `${n} in the pile` : "Empty pile";
  }
  protected gameView(viewer: string) {
    const s = this.s;
    const seats = new Map(this.host.players().map((p) => [p.id, p.seat]));
    if (!s) return { decks: 1, players: [], turnId: null, claim: null, pileCount: 0, pilePlays: [], lastPlay: null, reveal: null, passed: [], winnerId: null, log: [], you: null };
    const v = engine.view(s, viewer);
    const inGame = new Set(s.order);
    const players = [
      ...v.players.map((p) => ({ ...p, seat: seats.get(p.id) ?? -1, waiting: false })),
      ...this.host.players().filter((p) => !inGame.has(p.id)).map((p) => ({ id: p.id, count: 0, seat: p.seat, waiting: true })),
    ].sort((a, b) => a.seat - b.seat);
    return { ...v, decks: s.decks, players };
  }
}

export const bluffModule: GameModule<BluffSettings> = {
  id: "bluff",
  minPlayers: 2,
  maxPlayers: 15,
  defaultSettings: DEFAULT_BLUFF_SETTINGS,
  sanitizeSettings: sanitizeBluffSettings,
  seatsFor: (s) => s.maxPlayers,
  create: (host, settings) => new BluffGame(host, settings).begin(),
  bot: bluffBot,
};
