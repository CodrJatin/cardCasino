import type { GameId } from "./protocol";

/** Catalog shown on the home page and in "create table". Add a game here + a server module + a client table. */
export interface GameInfo {
  id: GameId;
  name: string;
  family: string;
  blurb: string;
  minPlayers: number;
  maxPlayers: number;
  available: boolean;
  /** Three card codes used as the tile illustration. */
  art: [string, string, string];
}

export const GAMES: GameInfo[] = [
  {
    id: "holdem",
    name: "Texas Hold'em",
    family: "Poker",
    blurb: "Everyone gets two cards, and five more are shared on the table. Make the best five-card hand, or bet so well everyone else folds.",
    minPlayers: 2,
    maxPlayers: 10,
    available: true,
    art: ["Kh", "Qh", "Jh"],
  },
  {
    id: "bluff",
    name: "Bluff",
    family: "Shedding",
    blurb: "Play cards face-down and say what rank they are. Lie if you dare, and call out anyone you think is lying.",
    minPlayers: 3,
    maxPlayers: 10,
    available: false,
    art: ["9c", "9d", "9s"],
  },
  {
    id: "joker",
    name: "Joker Rummy",
    family: "Melding",
    blurb: "Build sets and runs, using jokers as wild cards. The first player to meld their whole hand wins.",
    minPlayers: 2,
    maxPlayers: 6,
    available: false,
    art: ["5s", "6s", "7s"],
  },
];

export const gameInfo = (id: GameId) => GAMES.find((g) => g.id === id)!;
