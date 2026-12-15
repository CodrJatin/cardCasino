import type { GameId } from "../../shared/protocol";
import type { GameModule } from "./types";
import { holdemModule } from "./holdem/module";

/** Server-side game implementations. Add bluff/joker modules here as they are built. */
const MODULES: Partial<Record<GameId, GameModule<any>>> = {
  holdem: holdemModule,
};

/** The module for a game id, or null if the id is unknown / not implemented yet. */
export function getModule(id: unknown): GameModule<unknown> | null {
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(MODULES, id)) return null;
  return MODULES[id as GameId] ?? null;
}
