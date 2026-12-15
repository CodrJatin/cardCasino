/**
 * Bluff bot. Knows only what a person at the table knows: its own hand, how many cards each
 * play claimed, and cards turned face up by bluff calls. It lies sometimes, more when it has to,
 * and calls bluff when a claim looks impossible or suspicious, with some nerve and some fear.
 */
import { rankOf, type Card, type Rank } from "../../../shared/cards";
import type { BluffView } from "../../../shared/bluff/types";
import type { BotBrain, BotDecision } from "../types";

const rnd = Math.random;
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

interface Personality {
  /** How willing it is to lie. */
  liar: number;
  /** How quickly it calls bluff. */
  suspicious: number;
  pace: number;
}

function personality(mem: Record<string, any>): Personality {
  return (mem.p ??= { liar: between(0.2, 0.6), suspicious: between(0.25, 0.7), pace: between(1100, 2200) });
}

function byRank(hand: Card[]): Map<Rank, Card[]> {
  const m = new Map<Rank, Card[]>();
  for (const c of hand) {
    const r = rankOf(c);
    if (!m.has(r)) m.set(r, []);
    m.get(r)!.push(c);
  }
  return m;
}

/** Cards of a rank this bot has seen face up in this round's reveals (they are in someone's hand now, not the pile). */
function seenElsewhere(view: BluffView, rank: Rank): number {
  return view.reveal ? view.reveal.cards.filter((c) => rankOf(c) === rank).length : 0;
}

export const bluffBot: BotBrain = {
  decide(raw, meId, mem): BotDecision | null {
    const view = raw as BluffView;
    const me = personality(mem);
    const you = view.you;
    if (view.phase !== "playing" || view.turnId !== meId || !you) return null;
    const key = `${view.gameNo}-${view.log.length}`;
    const hand = you.hand;
    const groups = byRank(hand);
    const max = you.maxCards;
    const think = (extra = 0): number => me.pace * between(0.7, 1.5) + extra + (rnd() < 0.1 ? between(1000, 2500) : 0);
    const cap = (ms: number) => (view.settings.turnSeconds > 0 ? Math.min(ms, view.settings.turnSeconds * 600) : ms);
    const act = (payload: unknown, extra = 0): BotDecision => ({ move: { kind: "action", payload }, thinkMs: cap(think(extra)), key });

    // 1. Call bluff?
    if (you.canCall && view.lastPlay) {
      const { count, rank, playerId } = view.lastPlay;
      const total = view.decks * 4;
      const mine = groups.get(rank)?.length ?? 0;
      const target = view.players.find((p) => p.id === playerId);
      let p: number;
      if (mine + count + seenElsewhere(view, rank) > total) p = 1; // impossible claim
      else {
        p = 0.12 + me.suspicious * 0.25;
        p += (count - 1) * 0.1; // big claims are suspicious
        p += (mine / total) * 0.5; // I hold many of that rank
        if (target && target.count === 0) p += 0.45; // they'd win: worth the risk
        else if (target && target.count <= 2) p += 0.15;
        p -= Math.min(0.25, view.pileCount * 0.015); // a big pile is a big risk
        if (mine + count === total && mine > 0) p += 0.2;
      }
      if (rnd() < p) return act({ type: "call" }, 400);
    }

    // 2. Lead a round: usually the rank it holds most of, honestly; sometimes slip in an extra card.
    if (you.mustLead) {
      const ranks = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || rnd() - 0.5);
      const [rank, cards] = rnd() < 0.7 ? ranks[0] : pick(ranks);
      let play = cards.slice(0, max);
      const others = hand.filter((c) => rankOf(c) !== rank);
      if (others.length && play.length < max && rnd() < me.liar * 0.5) play = [...play, pick(others)];
      return act({ type: "play", cards: play, rank });
    }

    // 3. Follow the claimed rank.
    const claim = view.claim!;
    const real = groups.get(claim) ?? [];
    const others = hand.filter((c) => rankOf(c) !== claim);
    const nearlyOut = hand.length <= 3;
    if (real.length) {
      let play = real.slice(0, max);
      // Pad with a lie now and then, especially to dump cards when close to winning.
      if (others.length && play.length < max && rnd() < me.liar * (nearlyOut ? 0.8 : 0.35)) play = [...play, pick(others)];
      return act({ type: "play", cards: play });
    }
    // Nothing of that rank: lie or pass. Lying is riskier when the pile is big.
    const lieChance = me.liar * (nearlyOut ? 1.2 : 0.8) - Math.min(0.35, view.pileCount * 0.02);
    if (others.length && rnd() < lieChance) {
      const n = Math.min(max, others.length, rnd() < 0.7 ? 1 : 2);
      // Get rid of lonely cards first (ranks it holds only one of).
      const lonely = others.filter((c) => (groups.get(rankOf(c))?.length ?? 0) === 1);
      const pool = lonely.length >= n ? lonely : others;
      const play: Card[] = [];
      while (play.length < n) {
        const c = pick(pool.filter((x) => !play.includes(x)));
        if (!c) break;
        play.push(c);
      }
      return act({ type: "play", cards: play }, 300);
    }
    return act({ type: "pass" });
  },
};

