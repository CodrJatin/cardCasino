import type { HandResult, PotWinner } from "../../../../shared/holdem/types";

export interface PotSummary {
  potIndex: number;
  label: string;
  winners: PotWinner[];
  /** True when two or more players tied for this specific pot. */
  split: boolean;
  /** True when only one player was eligible for this pot. */
  uncontested: boolean;
}

export interface ResultSummary {
  pots: PotSummary[];
  /** Player id -> total chips won across all pots, sorted highest total first. */
  totals: [string, number][];
  /** True when every pot was won by the exact same single player. */
  swept: boolean;
  /** True when every pot was tied by the exact same set of players. */
  split: boolean;
  /** True when different players won different pots (main vs side pot). */
  sidePotSplit: boolean;
  /** Set of pot indices that had a tie. */
  splitPotIndices: Set<number>;
}

export function potLabel(potIndex: number, potCount: number): string {
  if (potCount <= 1) return "Pot";
  return potIndex === 0 ? "Main" : `Side ${potIndex}`;
}

export function summarizeResult(r: HandResult): ResultSummary {
  const byPot = new Map<number, PotWinner[]>();
  const totalMap = new Map<string, number>();

  for (const w of r.winners) {
    if (!byPot.has(w.potIndex)) byPot.set(w.potIndex, []);
    byPot.get(w.potIndex)!.push(w);
    totalMap.set(w.id, (totalMap.get(w.id) ?? 0) + w.amount);
  }

  const potCount = Math.max(r.pots.length, byPot.size);
  const splitPotIndices = new Set<number>();
  const pots: PotSummary[] = [...byPot.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([potIndex, winners]) => {
      const split = winners.length > 1;
      if (split) splitPotIndices.add(potIndex);
      const uncontested = r.uncontested || (r.pots[potIndex]?.eligible.length ?? 0) === 1;
      return { potIndex, label: potLabel(potIndex, potCount), winners, split, uncontested };
    });

  const totals = [...totalMap.entries()].sort((a, b) => b[1] - a[1]);
  const winnerSets = pots.map((p) =>
    p.winners
      .map((w) => w.id)
      .sort()
      .join(","),
  );
  const allSameWinnerSet = winnerSets.length > 0 && winnerSets.every((s) => s === winnerSets[0]);
  const swept = allSameWinnerSet && (pots[0]?.winners.length ?? 0) === 1;
  const split = allSameWinnerSet && (pots[0]?.winners.length ?? 0) > 1;
  const sidePotSplit = !allSameWinnerSet;

  return { pots, totals, swept, split, sidePotSplit, splitPotIndices };
}
