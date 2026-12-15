/** Card primitives shared by every game. A card is a 2-char code: rank + suit, e.g. "As", "Td", "7c". */
export type Suit = "s" | "h" | "d" | "c";
export type Rank = "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "T" | "J" | "Q" | "K" | "A";
export type Card = `${Rank}${Suit}`;

/** Jokers (used by Joker / Old Maid): "XR" red joker, "XB" black joker. Not part of freshDeck(). */
export type Joker = "XR" | "XB";
export type AnyCard = Card | Joker;
export const isJoker = (c: string): c is Joker => c === "XR" || c === "XB";

export const RANKS: readonly Rank[] = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
export const SUITS: readonly Suit[] = ["s", "h", "d", "c"];

export const SUIT_NAME: Record<Suit, string> = { s: "spades", h: "hearts", d: "diamonds", c: "clubs" };
export const SUIT_SYMBOL: Record<Suit, string> = { s: "♠", h: "♥", d: "♦", c: "♣" };
export const RANK_WORD: Record<Rank, string> = {
  "2": "Two", "3": "Three", "4": "Four", "5": "Five", "6": "Six", "7": "Seven", "8": "Eight",
  "9": "Nine", T: "Ten", J: "Jack", Q: "Queen", K: "King", A: "Ace",
};

export const rankOf = (c: Card) => c[0] as Rank;
export const suitOf = (c: Card) => c[1] as Suit;
/** 2..14 (Ace high). */
export const rankValue = (c: Card) => RANKS.indexOf(rankOf(c)) + 2;
export const isRed = (c: AnyCard) => (isJoker(c) ? c === "XR" : suitOf(c) === "h" || suitOf(c) === "d");
export const rankLabel = (r: Rank) => (r === "T" ? "10" : r);

export function freshDeck(): Card[] {
  const out: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) out.push(`${r}${s}` as Card);
  return out;
}

/** Fisher–Yates. `rng` must return a float in [0, 1). */
export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
