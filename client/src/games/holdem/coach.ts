/**
 * Beginner-friendly Texas Hold'em coach. Pure and self-contained: only uses shared/cards.ts helpers.
 * Hints are soft and honest -- this is casual play-money, never a command.
 */
import { RANK_WORD, freshDeck, rankValue, suitOf } from "../../../../shared/cards";
import type { Card, Suit } from "../../../../shared/cards";

export interface CoachInput {
  hole: Card[];
  board: Card[];
  street: "preflop" | "flop" | "turn" | "river";
  toCall: number;
  pot: number;
  bigBlind: number;
  playersInHand: number;
}
export type CoachTone = "strong" | "good" | "neutral" | "careful" | "weak";
export interface CoachTip {
  tone: CoachTone;
  headline: string;
  body: string;
  suggestion: "raise" | "call" | "check" | "fold" | "either";
  outs?: number;
  equityPct?: number;
  potOddsPct?: number;
}
export interface Draws {
  flushDraw: boolean;
  openEnded: boolean;
  gutshot: boolean;
  outs: number;
}
export type StartingHandClass = "premium" | "strong" | "playable" | "speculative" | "weak";

/* ---------------------------------------------------------------- helpers */

const plural = (v: number): string => {
  const w = RANK_WORD[(["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const)[v - 2]];
  return w === "Six" ? "Sixes" : w + "s";
};
const word = (v: number): string => RANK_WORD[(["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const)[v - 2]];

/** Rank values a card can stand for in a straight (Ace is also 1). */
const straightVals = (c: Card): number[] => (rankValue(c) === 14 ? [14, 1] : [rankValue(c)]);

function valSet(cards: Card[]): Set<number> {
  const s = new Set<number>();
  for (const c of cards) for (const v of straightVals(c)) s.add(v);
  return s;
}

/** Any 5-in-a-row window (low 1..10) fully present in `vals`; returns the window lows. */
function straightWindows(vals: Set<number>): number[] {
  const out: number[] = [];
  for (let low = 1; low <= 10; low++) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!vals.has(low + k)) ok = false;
    if (ok) out.push(low);
  }
  return out;
}

const suitCounts = (cards: Card[]): Record<Suit, number> => {
  const m: Record<Suit, number> = { s: 0, h: 0, d: 0, c: 0 };
  for (const c of cards) m[suitOf(c)]++;
  return m;
};

/** Hand category of the best 5 of up to 7 cards: 0 high card .. 8 straight flush. */
function category(cards: Card[]): number {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(rankValue(c), (counts.get(rankValue(c)) ?? 0) + 1);
  const cs = [...counts.values()];
  const sc = suitCounts(cards);
  const flushSuit = (Object.keys(sc) as Suit[]).find((s) => sc[s] >= 5);
  if (flushSuit && straightWindows(valSet(cards.filter((c) => suitOf(c) === flushSuit))).length) return 8;
  if (cs.some((n) => n >= 4)) return 7;
  const trips = cs.filter((n) => n >= 3).length;
  const pairs = cs.filter((n) => n >= 2).length;
  if (trips >= 1 && pairs >= 2) return 6;
  if (flushSuit) return 5;
  if (straightWindows(valSet(cards)).length) return 4;
  if (trips >= 1) return 3;
  if (pairs >= 2) return 2;
  if (pairs === 1) return 1;
  return 0;
}

/** Does adding hole cards to a straight/flush window actually use a hole card? */
function madeWithHole(hole: Card[], all: Card[]): boolean {
  const hv = valSet(hole);
  for (const low of straightWindows(valSet(all))) {
    for (let k = 0; k < 5; k++) if (hv.has(low + k)) return true;
  }
  const sc = suitCounts(all);
  return hole.some((c) => sc[suitOf(c)] >= 5);
}

/* ------------------------------------------------------------ preflop class */

export function startingHandClass(hole: Card[]): StartingHandClass {
  const [a, b] = hole;
  const hi = Math.max(rankValue(a), rankValue(b));
  const lo = Math.min(rankValue(a), rankValue(b));
  const suited = suitOf(a) === suitOf(b);
  const gap = hi - lo;
  if (hi === lo) {
    if (hi >= 12) return "premium";
    if (hi >= 10) return "strong";
    return "playable";
  }
  if (hi === 14 && lo === 13) return "premium";
  if (hi === 14 && lo === 12) return "strong";
  if (hi === 14 && lo === 11) return suited ? "strong" : "playable";
  if (hi === 13 && lo === 12) return suited ? "strong" : "playable";
  if (hi === 14 && suited) return lo <= 10 ? "playable" : "strong";
  if (hi === 13 && lo === 11) return "playable";
  if (hi === 12 && lo === 11) return "playable";
  if (suited && gap === 1 && lo >= 4) return "playable";
  if (suited && gap === 1) return "speculative"; // 43s, 32s
  if (suited && gap === 2 && lo >= 4) return "speculative";
  if (suited && hi === 13) return "speculative"; // Kx suited
  if (hi === 14 && lo === 10) return "speculative"; // ATo
  return "weak";
}

/* ------------------------------------------------------------------- draws */

const NO_DRAWS: Draws = { flushDraw: false, openEnded: false, gutshot: false, outs: 0 };

export function findDraws(hole: Card[], board: Card[]): Draws {
  if (board.length < 3 || board.length > 4) return NO_DRAWS;
  const all = [...hole, ...board];
  if (madeWithHole(hole, all)) return NO_DRAWS; // already a straight or flush
  const seen = new Set<string>(all);
  const sc = suitCounts(all);
  const flushDraw = hole.some((c) => sc[suitOf(c)] === 4);
  const straightRanks = new Set<number>();
  let outs = 0;
  for (const c of freshDeck()) {
    if (seen.has(c)) continue;
    const next = [...all, c];
    const made = madeWithHole(hole, next);
    if (!made) continue;
    outs++;
    // does it complete a straight (as opposed to only a flush)?
    const hv = valSet(hole);
    const completesStraight = straightWindows(valSet(next)).some((low) => {
      for (let k = 0; k < 5; k++) if (hv.has(low + k)) return true;
      return false;
    });
    if (completesStraight) straightRanks.add(rankValue(c));
  }
  return {
    flushDraw,
    openEnded: straightRanks.size >= 2,
    gutshot: straightRanks.size === 1,
    outs: Math.min(15, outs),
  };
}

/** River only: did the hero hold a four-card flush or straight draw that did not arrive? */
function hadDrawOnRiver(hole: Card[], board: Card[]): boolean {
  const all = [...hole, ...board];
  const sc = suitCounts(all);
  if (hole.some((c) => sc[suitOf(c)] === 4)) return true;
  const vals = valSet(all);
  const hv = valSet(hole);
  for (let low = 1; low <= 10; low++) {
    let present = 0;
    let usesHole = false;
    for (let k = 0; k < 5; k++) {
      if (vals.has(low + k)) {
        present++;
        if (hv.has(low + k)) usesHole = true;
      }
    }
    if (present === 4 && usesHole) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ coach */

const potOdds = (toCall: number, pot: number): number | undefined =>
  toCall > 0 ? Math.round((toCall / (pot + toCall)) * 100) : undefined;

function preflopTip(inp: CoachInput, po: number | undefined): CoachTip {
  const cls = startingHandClass(inp.hole);
  const { toCall, bigBlind } = inp;
  const big = toCall > 4 * bigBlind;
  const free = toCall === 0;
  const base = { potOddsPct: po };
  switch (cls) {
    case "premium":
      return {
        ...base, tone: "strong", headline: "Premium starting hand", suggestion: "raise",
        body: "This is one of the best hands you can be dealt. Raising builds the pot while you are likely ahead.",
      };
    case "strong":
      return {
        ...base, tone: "good", headline: "Strong starting hand", suggestion: big ? "call" : "raise",
        body: big
          ? "A strong hand, but someone raised a lot. Calling is fine; just avoid putting in everything."
          : "A strong hand that wins often. Raising or calling are both sensible.",
      };
    case "playable":
      return {
        ...base, tone: big ? "careful" : "neutral", headline: big ? "Playable, but pricey" : "Playable hand",
        suggestion: big ? "fold" : free ? "check" : "call",
        body: big
          ? "This hand is okay but not worth a big raise. Folding is fine."
          : "A decent hand that can win with some help from the board. Calling a small bet is reasonable.",
      };
    case "speculative": {
      const cheap = toCall <= 2 * bigBlind;
      return {
        ...base, tone: "careful", headline: "Speculative hand",
        suggestion: free ? "check" : cheap ? "call" : "fold",
        body: free || cheap
          ? "This hand only wins big if the board helps it a lot. It is fine to see the flop when it is cheap."
          : "This hand needs lots of help from the board. It is not worth paying much for, so folding is fine.",
      };
    }
    default:
      return {
        ...base, tone: "weak", headline: "Weak starting hand", suggestion: free ? "check" : "fold",
        body: free
          ? "This hand rarely wins, but checking is free so you can see the flop."
          : "This hand rarely wins. Folding and waiting for a better one is a fine choice.",
      };
  }
}

interface Made {
  tip: CoachTip;
  weak: boolean; // weak enough that a draw should take over the headline
}

function madeHandTip(inp: CoachInput, po: number | undefined): Made {
  const { hole, board, toCall, pot } = inp;
  const all = [...hole, ...board];
  const cat = category(all);
  const bcat = category(board);
  const free = toCall === 0;
  const bvals = board.map(rankValue);
  const maxB = Math.max(...bvals);
  const minB = Math.min(...bvals);
  const pocket = rankValue(hole[0]) === rankValue(hole[1]);
  const mk = (tone: CoachTone, headline: string, body: string, suggestion: CoachTip["suggestion"], weak = false): Made => ({
    tip: { tone, headline, body, suggestion, potOddsPct: po },
    weak,
  });

  // Danger warning (at most one, appended as the second sentence).
  const bsc = suitCounts(board);
  const bcount = new Map<number, number>();
  for (const v of bvals) bcount.set(v, (bcount.get(v) ?? 0) + 1);
  const boardPaired = [...bcount.values()].some((n) => n >= 2);
  const bv = valSet(board);
  let boardFourStraight = false;
  for (let low = 1; low <= 10; low++) {
    let n = 0;
    for (let k = 0; k < 5; k++) if (bv.has(low + k)) n++;
    if (n >= 4) boardFourStraight = true;
  }
  let warning = "";
  if (boardPaired && (cat === 4 || cat === 5)) warning = "The board is paired, so a full house is possible.";
  else if (Math.max(bsc.s, bsc.h, bsc.d, bsc.c) >= 3 && cat < 5 && !findDraws(hole, board.slice(0, 4)).flushDraw)
    warning = "Three cards share a suit, so someone could have a flush.";
  else if (boardFourStraight && cat < 4) warning = "Four board cards are in a row, so someone may have a straight.";
  const join = (s: string) => (warning ? `${s.replace(/(?<=[.!?]) .*$/, "")} ${warning}` : s);

  if (cat >= 1 && cat === bcat) {
    const what = ["", "pair", "two pair", "three of a kind", "straight", "flush", "full house", "four of a kind", "straight flush"][cat];
    return mk(
      cat <= 1 ? "weak" : "neutral",
      "The board plays",
      `The board plays — everyone shares this ${what}. ${free ? "Checking is free." : "Your own cards add little, so be careful."}`,
      free ? "check" : cat <= 2 ? "fold" : "either",
      cat <= 2,
    );
  }

  switch (cat) {
    case 8:
      return mk("strong", "Straight flush!", join("You have a straight flush, one of the best hands there is. Bet to get paid."), "raise");
    case 7:
      return mk("strong", "Four of a kind", join("You hold four cards of one rank, which almost never loses. Bet to get paid."), "raise");
    case 6:
      return mk("strong", "Full house", join("You have three of one rank and a pair, a very strong hand. Bet to get paid."), "raise");
    case 5:
      return mk("strong", "You have a flush", join("Five cards of one suit is a strong hand. Betting is a good idea."), "raise");
    case 4:
      return mk("strong", "You have a straight", join("Five cards in a row is a strong hand. Betting is a good idea."), "raise");
    case 3: {
      const set = pocket && bvals.includes(rankValue(hole[0]));
      return set
        ? mk("strong", "Set, three of a kind", join("Your pocket pair matched a board card, which is well hidden and strong. Betting is a good idea."), "raise")
        : mk("good", "Three of a kind", join("You have three of one rank. Betting is a good idea."), "raise");
    }
    case 2:
      return mk("good", "Two pair", join("You have two pairs, a solid hand. Betting is reasonable."), "raise");
    case 1: {
      let p = 0;
      const counts = new Map<number, number>();
      for (const c of all) counts.set(rankValue(c), (counts.get(rankValue(c)) ?? 0) + 1);
      for (const [v, n] of counts) if (n >= 2) p = v;
      const strongBet = toCall <= pot / 2;
      if (pocket) {
        if (p > maxB)
          return mk("good", "Overpair", join("Your pocket pair is bigger than every board card. Betting is good, but stay careful if someone pushes back."), strongBet ? "raise" : "call");
        return mk("careful", "Pocket pair below board", join(`Your ${plural(p)} are lower than some board cards, so they may not be best. Checking or a small call is wiser.`), free ? "check" : toCall <= pot / 3 ? "call" : "fold", true);
      }
      const kicker = Math.max(...hole.map(rankValue).filter((v) => v !== p));
      if (p === maxB) {
        const good = kicker >= 10;
        return good
          ? mk("good", "Top pair, good kicker", join(`You paired the highest board card and your other card is high too. Betting is reasonable.`), strongBet ? "raise" : "call")
          : mk("neutral", "Top pair, weak kicker", join(`You paired the highest board card, but your other card is low. Calling is fine; avoid a big fight.`), free ? "check" : toCall <= pot / 2 ? "call" : "fold");
      }
      if (p === minB)
        return mk("careful", "Bottom pair", join("You paired the lowest board card, which is a small pair. Keep the pot small."), free ? "check" : toCall <= pot / 4 ? "call" : "fold", true);
      return mk("neutral", "Middle pair", join(`You paired a middle board card. It might be best, so a small call is okay.`), free ? "check" : toCall <= pot / 3 ? "call" : "fold", true);
    }
    default: {
      const hv = Math.max(...hole.map(rankValue));
      return mk("weak", "No pair yet", join(`You only have ${word(hv)} high so far. ${free ? "Checking is free." : "Folding to a bet is fine."}`), free ? "check" : "fold", true);
    }
  }
}

function drawTip(inp: CoachInput, d: Draws, po: number | undefined): CoachTip {
  const { toCall, street } = inp;
  const equity = Math.min(100, d.outs * (street === "flop" ? 4 : 2));
  const headline = d.flushDraw && (d.openEnded || d.gutshot)
    ? "Flush and straight draw"
    : d.flushDraw
      ? "Flush draw"
      : d.openEnded
        ? "Open-ended straight draw"
        : "Gutshot straight draw";
  const when = street === "flop" ? "by the river" : "on the river";
  const s1 = `You have ${d.outs} outs (cards that complete your hand), about ${equity}% to hit ${when}.`;
  let s2: string;
  let suggestion: CoachTip["suggestion"];
  let tone: CoachTone = d.outs >= 8 ? "good" : "neutral";
  if (toCall === 0) {
    s2 = "Checking is free, so see the next card.";
    suggestion = "check";
  } else if (po !== undefined && equity >= po) {
    s2 = `The bet needs ${po}% to break even, so calling is reasonable.`;
    suggestion = "call";
  } else {
    s2 = `The bet needs ${po}% to break even, so folding is fine.`;
    suggestion = "fold";
    tone = "careful";
  }
  return { tone, headline, body: `${s1} ${s2}`, suggestion, outs: d.outs, equityPct: equity, potOddsPct: po };
}

export function coachTip(input: CoachInput): CoachTip {
  const po = potOdds(input.toCall, input.pot);
  if (input.street === "preflop" || input.board.length < 3) return preflopTip(input, po);

  const { hole, board, street } = input;
  const all = [...hole, ...board];
  const made = madeHandTip(input, po);
  const cat = category(all);
  const usesHole = cat > category(board);

  if (street === "river") {
    if (!(usesHole && cat >= 1) && cat < 4 && hadDrawOnRiver(hole, board)) {
      const free = input.toCall === 0;
      return {
        tone: "weak",
        headline: "Your draw missed",
        body: free
          ? "The card you needed never came. Checking is free; don't pay to bluff unless you choose to."
          : "The card you needed never came. Folding to a bet is fine.",
        suggestion: free ? "check" : "fold",
        potOddsPct: po,
      };
    }
    return made.tip;
  }

  const d = findDraws(hole, board);
  if (d.outs > 0) {
    if (made.weak) return drawTip(input, d, po);
    // Strong made hand that also draws: keep the made-hand text, attach the numbers.
    return { ...made.tip, outs: d.outs, equityPct: Math.min(100, d.outs * (street === "flop" ? 4 : 2)) };
  }
  return made.tip;
}
