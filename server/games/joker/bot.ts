/**
 * Joker bot. Picking a card is a blind choice, so it behaves like a person: favours the ends or
 * the middle on a whim, takes a second to "read" the other player, and when it holds the joker
 * it sometimes shuffles its hand before being drawn from.
 */
import type { JokerView } from "../../../shared/joker/types";
import type { BotBrain, BotDecision } from "../types";

const rnd = Math.random;
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);

export const jokerBot: BotBrain = {
  decide(raw, meId, mem): BotDecision | null {
    const view = raw as JokerView;
    const you = view.you;
    if (view.phase !== "playing" || !you) return null;
    const pace: number = (mem.pace ??= between(900, 1800));
    const holdsJoker = you.hand.some((c) => c === "XR" || c === "XB");

    // About to be drawn from while holding the joker: shuffle once per turn, now and then.
    if (holdsJoker && view.targetId === meId && you.hand.length > 1) {
      const draws = view.log.filter((e) => e.kind === "draw").length;
      const k = `shuffle-${view.gameNo}-${draws}`;
      // Decide once per turn (decide() is asked again when the timer fires).
      if (mem.plan?.k !== k) mem.plan = { k, shuffle: rnd() < 0.45 };
      const lastDraw = view.log.map((e) => e.kind).lastIndexOf("draw");
      const done = view.log.slice(lastDraw + 1).some((e) => e.kind === "shuffle" && e.playerId === meId);
      // Stay well inside the server's shuffle cooldown.
      const lastMine = view.log.filter((e) => e.kind === "shuffle" && e.playerId === meId).pop();
      const cooling = !!lastMine && Date.now() - lastMine.ts < 2000;
      if (mem.plan.shuffle && !done && !cooling) return { move: { kind: "action", payload: { type: "shuffle" } }, thinkMs: between(300, 900), key: k };
      return null;
    }

    if (!you.canDraw || view.turnId !== meId || !view.targetId) return null;
    const target = view.players.find((p) => p.id === view.targetId);
    const n = target?.count ?? 0;
    if (!n) return null;
    // People have habits: some like the ends, some the middle.
    const habit: "ends" | "middle" | "any" = (mem.habit ??= rnd() < 0.35 ? "ends" : rnd() < 0.5 ? "middle" : "any");
    let index = Math.floor(rnd() * n);
    if (habit === "ends" && rnd() < 0.5) index = rnd() < 0.5 ? 0 : n - 1;
    if (habit === "middle" && rnd() < 0.5) index = Math.floor(n / 2);
    let think = pace * between(0.7, 1.5) + (n <= 2 ? between(600, 1800) : 0); // last cards are tense
    if (view.settings.turnSeconds > 0) think = Math.min(think, view.settings.turnSeconds * 600);
    return { move: { kind: "action", payload: { type: "draw", index } }, thinkMs: think, key: `draw-${view.gameNo}-${view.log.length}` };
  },
};
