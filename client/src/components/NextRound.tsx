import { useEffect, useState } from "react";
import type { RoomView } from "../../../shared/protocol";
import { actions, useStore } from "../lib/store";
import { toast } from "../lib/ui";

/**
 * Between hands/games: the host (or anyone, if the host is away) confirms the next deal.
 * Everyone else sees who they're waiting for. Enter deals for the host.
 */
export function NextRound({ room, canDeal, label = "Deal next hand", blocked }: { room: RoomView; canDeal: boolean; label?: string; blocked?: string }) {
  const meId = useStore((s) => s.me?.playerId);
  const [busy, setBusy] = useState(false);
  const host = room.players.find((p) => p.id === room.hostId);
  const iDeal = room.hostId === meId || !host?.connected;

  const deal = async () => {
    if (busy || !canDeal) return;
    setBusy(true);
    try {
      await actions.command({ type: "deal" });
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!iDeal || !canDeal) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "Enter" && !t.closest("input, textarea, button, [role=dialog], [role=alertdialog]")) {
        e.preventDefault(); // Enter deals here, so it doesn't also jump to the chat box
        deal();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!iDeal) {
    return (
      <div className="next-round waiting" role="status">
        <span className="pulse" />
        Waiting for <b>{host?.name ?? "the host"}</b> to deal
      </div>
    );
  }
  return (
    <div className="next-round">
      <button className="btn gold" onClick={deal} disabled={!canDeal || busy}>
        {busy ? "Dealing…" : label}
        <kbd>Enter</kbd>
      </button>
      {!canDeal && blocked && <small>{blocked}</small>}
    </div>
  );
}
