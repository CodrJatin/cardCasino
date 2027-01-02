/**
 * Client-side game registry. To add a game: implement its Table + SettingsForm
 * under games/<id>/ and register it here (and on the server in server/games/registry.ts).
 */
import type { ComponentType } from "react";
import type { GameId, TableView } from "../../../shared/protocol";
import { DEFAULT_HOLDEM_SETTINGS, type HoldemSettings } from "../../../shared/holdem/types";
import { DEFAULT_BLUFF_SETTINGS, type BluffSettings } from "../../../shared/bluff/types";
import { DEFAULT_JOKER_SETTINGS, type JokerSettings } from "../../../shared/joker/types";
import { HoldemSettingsForm, holdemSummary } from "./holdem/SettingsForm";
import { HoldemTable } from "./holdem/Table";
import { BluffSettingsForm, bluffSummary } from "./bluff/SettingsForm";
import { BluffTable } from "./bluff/Table";
import { JokerSettingsForm, jokerSummary } from "./joker/SettingsForm";
import { JokerTable } from "./joker/Table";

export interface ClientGame<S = any> {
  defaultSettings: S;
  maxPlayers: (s: S) => number;
  SettingsForm: ComponentType<{ value: S; onChange: (s: S) => void; minSeats?: number }>;
  summary: (s: S) => [string, string][];
  Table: ComponentType<{ table: TableView }>;
  /** The server can seat computer players for this game. */
  bots: boolean;
}

export const CLIENT_GAMES: Partial<Record<GameId, ClientGame>> = {
  holdem: {
    defaultSettings: DEFAULT_HOLDEM_SETTINGS,
    maxPlayers: (s: HoldemSettings) => s.maxPlayers,
    SettingsForm: HoldemSettingsForm,
    summary: holdemSummary,
    Table: HoldemTable,
    bots: true,
  } satisfies ClientGame<HoldemSettings>,
  bluff: {
    defaultSettings: DEFAULT_BLUFF_SETTINGS,
    maxPlayers: (s: BluffSettings) => s.maxPlayers,
    SettingsForm: BluffSettingsForm,
    summary: bluffSummary,
    Table: BluffTable,
    bots: true,
  } satisfies ClientGame<BluffSettings>,
  joker: {
    defaultSettings: DEFAULT_JOKER_SETTINGS,
    maxPlayers: (s: JokerSettings) => s.maxPlayers,
    SettingsForm: JokerSettingsForm,
    summary: jokerSummary,
    Table: JokerTable,
    bots: true,
  } satisfies ClientGame<JokerSettings>,
};
