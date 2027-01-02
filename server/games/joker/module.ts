/** Joker (Old Maid) GameModule. */
import { randomInt } from "node:crypto";
import { DEFAULT_JOKER_SETTINGS, type JokerAction, type JokerSettings } from "../../../shared/joker/types";
import { GameError, type GameHost, type GameModule } from "../types";
import { sanitizeAutoDealSeconds } from "../autoDeal";
import { TurnGame, clampInt } from "../turnGame";
import * as engine from "./engine";
import { jokerBot } from "./bot";

const cryptoRng = () => randomInt(0, 2 ** 47) / 2 ** 47;

export function sanitizeJokerSettings(input: unknown): JokerSettings {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_JOKER_SETTINGS;
  const t = clampInt(o.turnSeconds, 0, 120, d.turnSeconds);
  const autoDealSeconds = sanitizeAutoDealSeconds(o.autoDealSeconds, d.autoDealSeconds);
  return { turnSeconds: t <= 0 ? 0 : Math.max(5, t), autoDealSeconds, maxPlayers: 15 };
}

function parseAction(raw: unknown): JokerAction {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (o.type === "shuffle") return { type: "shuffle" };
  if (o.type === "draw" && typeof o.index === "number") return { type: "draw", index: o.index };
  if (o.type === "move" && typeof o.from === "number" && typeof o.to === "number") return { type: "move", from: o.from, to: o.to };
  throw new GameError("Invalid action.");
}

class JokerGame extends TurnGame<JokerSettings> {
  protected readonly gameKey = "joker";
  private s: engine.JokerState | null = null;

  constructor(host: GameHost, settings: JokerSettings) {
    super(host, settings, 2);
  }

  /** Shuffling or rearranging your own hand doesn't use up your turn or restart the clock. */
  handleAction(playerId: string, raw: unknown): void {
    const a = parseAction(raw);
    if (a.type !== "draw" && this.phase === "playing" && this.s?.hands[playerId]) {
      engine.apply(this.s, playerId, a, cryptoRng, Date.now());
      this.host.emitState();
      return;
    }
    super.handleAction(playerId, a);
  }

  protected startGame(players: string[], gameNo: number) {
    this.s = engine.deal({ players, gameNo, rng: cryptoRng });
  }
  protected turnOf() {
    return this.s?.turnId ?? null;
  }
  protected applyAction(id: string, raw: unknown) {
    engine.apply(this.s!, id, parseAction(raw), cryptoRng, Date.now());
  }
  protected applyTimeout(id: string) {
    const s = this.s!;
    s.seq += 1;
    s.log.push({ seq: s.seq, ts: Date.now(), kind: "timeout", playerId: id });
    engine.apply(s, id, engine.timeoutAction(s, id, cryptoRng), cryptoRng);
  }
  protected isOver() {
    return !!this.s && this.s.turnId === null;
  }
  protected removeFromGame(id: string) {
    if (this.s) engine.removePlayer(this.s, id);
  }
  protected inGame() {
    return this.s?.order ?? [];
  }
  protected liveDetail() {
    const left = this.s ? this.s.order.length - this.s.safe.length : 0;
    return `${left} still in`;
  }
  protected gameView(viewer: string) {
    const s = this.s;
    const seats = new Map(this.host.players().map((p) => [p.id, p.seat]));
    if (!s) return { players: [], turnId: null, targetId: null, lastDraw: null, discards: [], loserId: null, log: [], you: null };
    const v = engine.view(s, viewer);
    const inGame = new Set(s.order);
    const players = [
      ...v.players.map((p) => ({ ...p, seat: seats.get(p.id) ?? -1, waiting: false })),
      ...this.host.players().filter((p) => !inGame.has(p.id)).map((p) => ({ id: p.id, count: 0, place: null, seat: p.seat, waiting: true })),
    ].sort((a, b) => a.seat - b.seat);
    return { ...v, players };
  }
}

export const jokerModule: GameModule<JokerSettings> = {
  id: "joker",
  minPlayers: 2,
  maxPlayers: 15,
  defaultSettings: DEFAULT_JOKER_SETTINGS,
  sanitizeSettings: sanitizeJokerSettings,
  seatsFor: (s) => s.maxPlayers,
  create: (host, settings) => new JokerGame(host, settings).begin(),
  bot: jokerBot,
};
