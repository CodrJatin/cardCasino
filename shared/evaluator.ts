/**
 * Poker hand evaluator, shared by server (showdown) and client (beginner helper).
 */
import type { Card, Rank } from "./cards";
import { RANKS, RANK_WORD, rankValue, suitOf } from "./cards";

export type HandCategory = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export const CATEGORY_NAMES = [
  "High Card", "One Pair", "Two Pair", "Three of a Kind", "Straight",
  "Flush", "Full House", "Four of a Kind", "Straight Flush", "Royal Flush",
] as const;

export interface HandValue {
  category: HandCategory;
  /** Comparable score: [category, ...tiebreak ranks]. Compare with compareScores. */
  score: number[];
  /** Short name for players, e.g. "Two Pair", "Pair of Kings", "Flush", "Three Jacks". */
  name: string;
  /** One-line explanation, e.g. "Aces and Sevens.", "Ace high.", "King kicker." */
  detail: string;
  /** The best five cards (fewer if fewer than 5 cards were given). */
  best: Card[];
  /** The cards that "make" the hand (the pair, both pairs, all five for straights/flushes...). */
  key: Card[];
}

const word = (v: number): string => RANK_WORD[RANKS[v - 2] as Rank];
const plural = (v: number): string => (v === 6 ? "Sixes" : `${word(v)}s`);
const kickersText = (vals: number[]): string =>
  vals.length === 0 ? "" : vals.length === 1 ? `${word(vals[0])} kicker.` : `Kickers: ${vals.map(word).join(", ")}.`;

interface Group { value: number; cards: Card[] }

/** Group by rank, ordered by (count desc, rank desc). Cards inside a group keep input order. */
function groupsOf(cards: Card[]): Group[] {
  const m = new Map<number, Card[]>();
  for (const c of cards) {
    const v = rankValue(c);
    if (!m.has(v)) m.set(v, []);
    m.get(v)!.push(c);
  }
  return [...m.entries()]
    .map(([value, cs]) => ({ value, cards: cs }))
    .sort((a, b) => b.cards.length - a.cards.length || b.value - a.value);
}

/** Straight high card (5 for the wheel) or 0. Expects exactly 5 cards. */
function straightHigh(cards: Card[]): number {
  const vals = [...new Set(cards.map(rankValue))].sort((a, b) => b - a);
  if (vals.length !== 5) return 0;
  if (vals[0] - vals[4] === 4) return vals[0];
  if (vals[0] === 14 && vals[1] === 5 && vals[4] === 2) return 5;
  return 0;
}

/** Fully describe a hand of up to 5 cards. */
function evalSmall(cards: Card[]): HandValue {
  const n = cards.length;
  const groups = groupsOf(cards);
  const counts = groups.map((g) => g.cards.length);
  const ordered = groups.flatMap((g) => g.cards);
  const flush = n === 5 && cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const sHigh = n === 5 ? straightHigh(cards) : 0;

  if (sHigh || flush) {
    const byRank = [...cards].sort((a, b) => rankValue(b) - rankValue(a));
    let best = byRank;
    if (sHigh === 5) best = [...byRank.slice(1), byRank[0]]; // wheel: ace plays low
    if (sHigh && flush) {
      if (sHigh === 14) {
        return { category: 9, score: [9, 14], name: "Royal Flush", detail: "Ace to Ten, all one suit.", best, key: best };
      }
      return { category: 8, score: [8, sHigh], name: "Straight Flush", detail: `${word(sHigh)} high.`, best, key: best };
    }
    if (flush) {
      const vals = byRank.map(rankValue);
      return { category: 5, score: [5, ...vals], name: "Flush", detail: `${word(vals[0])} high.`, best, key: best };
    }
    return { category: 4, score: [4, sHigh], name: "Straight", detail: `${word(sHigh)} high.`, best, key: best };
  }

  const gv = groups.map((g) => g.value);
  const kick = (from: number) => gv.slice(from);
  if (counts[0] === 4) {
    return {
      category: 7, score: [7, ...gv], name: `Four ${plural(gv[0])}`, detail: kickersText(kick(1)) || `Four ${plural(gv[0])}.`,
      best: ordered, key: groups[0].cards,
    };
  }
  if (counts[0] === 3 && counts[1] >= 2) {
    return {
      category: 6, score: [6, gv[0], gv[1]], name: "Full House", detail: `${plural(gv[0])} full of ${plural(gv[1])}.`,
      best: ordered, key: ordered,
    };
  }
  if (counts[0] === 3) {
    return {
      category: 3, score: [3, ...gv], name: `Three ${plural(gv[0])}`, detail: kickersText(kick(1)) || `Three ${plural(gv[0])}.`,
      best: ordered, key: groups[0].cards,
    };
  }
  if (counts[0] === 2 && counts[1] === 2) {
    const k = kickersText(kick(2));
    return {
      category: 2, score: [2, ...gv], name: "Two Pair", detail: `${plural(gv[0])} and ${plural(gv[1])}.${k ? " " + k : ""}`,
      best: ordered, key: [...groups[0].cards, ...groups[1].cards],
    };
  }
  if (counts[0] === 2) {
    const detail = n === 2 ? "A pocket pair — a strong start." : kickersText(kick(1)) || `A pair of ${plural(gv[0])}.`;
    return { category: 1, score: [1, ...gv], name: `Pair of ${plural(gv[0])}`, detail, best: ordered, key: groups[0].cards };
  }
  let detail: string;
  if (n === 2) detail = suitOf(cards[0]) === suitOf(cards[1]) ? "Suited — flushes are possible." : "No pair yet. Wait for the flop.";
  else detail = kickersText(kick(1)) || `${word(gv[0])} high.`;
  return { category: 0, score: [0, ...gv], name: `${word(gv[0])} high`, detail, best: ordered, key: [ordered[0]] };
}

/** Best hand from 2..7 cards. With fewer than 5 cards (pre-flop) it describes pairs/high card only. */
export function evaluate(cards: Card[]): HandValue {
  if (cards.length < 1 || cards.length > 7) throw new Error(`evaluate: expected 2..7 cards, got ${cards.length}`);
  if (cards.length <= 5) return evalSmall(cards);
  let best: HandValue | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const v = evalSmall([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || compareScores(v.score, best.score) > 0) best = v;
          }
  return best!;
}

/** >0 if a beats b, <0 if b beats a, 0 tie. */
export function compareScores(a: number[], b: number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
