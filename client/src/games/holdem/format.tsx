import type { LastAction } from "../../../../shared/holdem/types";

export const fmt = (n: number) => n.toLocaleString("en-US");

export function badgeFor(a: LastAction): { text: string; cls: string } | null {
  if (!a) return null;
  switch (a.type) {
    case "fold": return { text: "Fold", cls: "fold" };
    case "check": return { text: "Check", cls: "check" };
    case "call": return { text: "Call", cls: "call" };
    case "bet": return { text: "Bet", cls: "bet" };
    case "raise": return { text: "Raise", cls: "raise" };
    case "all-in": return { text: "All-in", cls: "allin" };
    default: return null; // blinds are shown with SB/BB tags
  }
}

export const STREET_LABEL: Record<string, string> = {
  preflop: "Pre-flop",
  flop: "Flop",
  turn: "Turn",
  river: "River",
  showdown: "Showdown",
  complete: "",
};
