/**
 * Client-side game registry. To add a game: implement its Table + SettingsForm
 * under games/<id>/ and register it here (and on the server in server/games/registry.ts).
 */
import type { ComponentType } from "react";
import type { GameId, RoomView } from "../../../shared/protocol";
import { DEFAULT_HOLDEM_SETTINGS, type HoldemSettings } from "../../../shared/holdem/types";
import { HoldemSettingsForm, holdemSummary } from "./holdem/SettingsForm";
import { HoldemTable } from "./holdem/Table";

export interface ClientGame<S = any> {
  defaultSettings: S;
  maxPlayers: (s: S) => number;
  SettingsForm: ComponentType<{ value: S; onChange: (s: S) => void; minSeats?: number }>;
  summary: (s: S) => [string, string][];
  Table: ComponentType<{ room: RoomView }>;
}

export const CLIENT_GAMES: Partial<Record<GameId, ClientGame>> = {
  holdem: {
    defaultSettings: DEFAULT_HOLDEM_SETTINGS,
    maxPlayers: (s: HoldemSettings) => s.maxPlayers,
    SettingsForm: HoldemSettingsForm,
    summary: holdemSummary,
    Table: HoldemTable,
  } satisfies ClientGame<HoldemSettings>,
};
