import type { ReactNode } from "react";
import type { LastAction, LogEntry } from "../../../../shared/holdem/types";
import { MiniCard } from "../../components/Card";

export const fmt = (n: number) => n.toLocaleString("en-US");

/** Conjugate for "You" vs others: verb("call", isMe) → "call" / "calls". */
const v = (base: string, me: boolean) => (me ? base : base + "s");

export function logLine(e: LogEntry, name: (id: string) => string, meId: string | undefined): ReactNode {
  const who = (id: string) => <b>{id === meId ? "You" : name(id)}</b>;
  switch (e.kind) {
    case "hand-start":
      return <>Hand #{e.handNo}</>;
    case "blind":
      return <>{who(e.playerId)} {v("post", e.playerId === meId)} the {e.blind === "sb" ? "small" : "big"} blind <em>{fmt(e.amount)}</em></>;
    case "action": {
      const me = e.playerId === meId;
      const all = e.allIn ? " (all-in)" : "";
      switch (e.action) {
        case "fold": return <>{who(e.playerId)} {v("fold", me)}</>;
        case "check": return <>{who(e.playerId)} {v("check", me)}</>;
        case "call": return <>{who(e.playerId)} {v("call", me)} <em>{fmt(e.amount ?? 0)}</em>{all}</>;
        case "bet": return <>{who(e.playerId)} {v("bet", me)} <em>{fmt(e.amount ?? 0)}</em>{all}</>;
        case "raise": return <>{who(e.playerId)} {me ? "raise" : "raises"} to <em>{fmt(e.amount ?? 0)}</em>{all}</>;
      }
      return null;
    }
    case "street":
      return null; // rendered as a divider
    case "return":
      return <>{fmt(e.amount)} returned to {who(e.playerId)} (nobody called it)</>;
    case "show":
      return (
        <>
          {who(e.playerId)} {me(e.playerId, meId) ? "show" : "shows"} {e.cards.map((c) => <MiniCard key={c} code={c} />)} <em>{e.handName}</em>
        </>
      );
    case "win":
      return (
        <>
          {who(e.playerId)} {v("win", e.playerId === meId)} <em>{fmt(e.amount)}</em>
          {e.potIndex > 0 ? ` from side pot ${e.potIndex}` : ""}
          {e.handName ? ` with ${e.handName}` : ""}
        </>
      );
  }
}
const me = (id: string, meId?: string) => id === meId;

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
