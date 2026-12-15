import type { GameId } from "../../shared/protocol";
import type { GameModule } from "./types";
import { holdemModule } from "./holdem/module";
import { bluffModule } from "./bluff/module";
import { jokerModule } from "./joker/module";

/** Server-side game implementations. */
const MODULES: Partial<Record<GameId, GameModule<any>>> = {
  holdem: holdemModule,
  bluff: bluffModule,
  joker: jokerModule,
};

/** The module for a game id, or null if the id is unknown / not implemented yet. */
export function getModule(id: unknown): GameModule<unknown> | null {
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(MODULES, id)) return null;
  return MODULES[id as GameId] ?? null;
}
