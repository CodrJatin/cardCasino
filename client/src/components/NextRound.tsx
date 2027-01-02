import { useEffect, useState } from "react";
import type { AutoDealView, TableView } from "../../../shared/protocol";
import { useTicker } from "../lib/hooks";
import { actions, useStore } from "../lib/store";
import { toast } from "../lib/ui";

const MIN_RESUME_SECS = 5;

/**
 * Between hands/games:
 * - In auto mode, shows the live countdown with Pause/Resume for every player.
 * - Resuming waits the remaining time or at least 5 seconds.
 * - The host (or anyone, if the host is away) always has Deal now / Deal next hand.
 */
export function NextRound({
  table,
  canDeal,
  autoDeal,
  label = "Deal next hand",
  blocked,
}: {
  table: TableView;
  canDeal: boolean;
  autoDeal?: AutoDealView | null;
  label?: string;
  blocked?: string;
}) {
  const meId = useStore((s) => s.me?.playerId);
  const skew = useStore((s) => s.skew);
  const [busy, setBusy] = useState(false);
  const host = table.players.find((p) => p.id === table.hostId);
  const iDeal = table.hostId === meId || !host?.connected;

  const running = !!autoDeal && !autoDeal.paused && autoDeal.at !== null;
  const paused = !!autoDeal?.paused;
  const now = Date.now() + skew;
  const resumeLockSecs = paused && autoDeal?.resumeAt ? Math.max(0, Math.ceil((autoDeal.resumeAt - now) / 1000)) : 0;
  const resumeLocked = resumeLockSecs > 0;
  useTicker(running || resumeLocked, 250);

  const secsLeft = running && autoDeal?.at ? Math.max(0, Math.ceil((autoDeal.at - now) / 1000)) : 0;
  const resumeSecs = paused ? Math.max(MIN_RESUME_SECS, Math.ceil((autoDeal?.remainingMs ?? 0) / 1000)) : 0;
  const pausedName = autoDeal?.pausedBy === meId ? "you" : table.players.find((p) => p.id === autoDeal?.pausedBy)?.name ?? "someone";
  const roundWord = table.gameId === "holdem" ? "hand" : "game";

  const sendCmd = async (type: "deal" | "pause" | "resume") => {
    if (busy || (type === "deal" && !canDeal) || (type === "resume" && resumeLocked)) return;
    setBusy(true);
    try {
      await actions.command({ type });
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
        sendCmd("deal");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (running || paused) {
    return (
      <div className={"next-round auto" + (paused ? " is-paused" : "")} role="status" aria-live="polite">
        <div className="nr-status">
          <span className={"nr-dot" + (paused ? " paused" : "")} />
          {paused ? (
            <span className="nr-txt">
              Paused by <b>{pausedName}</b>
              <small>Resumes at {resumeSecs}s</small>
            </span>
          ) : (
            <span className="nr-txt">
              Next {roundWord} in <b>{secsLeft}s</b>
            </span>
          )}
        </div>
        <div className="nr-actions">
          <button
            type="button"
            className={"btn sm " + (paused ? "nr-resume" : "ghost")}
            onClick={() => sendCmd(paused ? "resume" : "pause")}
            disabled={busy || (paused && resumeLocked)}
          >
            {paused ? (resumeLocked ? `Resume (${resumeLockSecs}s)` : "Resume") : "Pause"}
          </button>
          {iDeal && (
            <button type="button" className="btn sm gold" onClick={() => sendCmd("deal")} disabled={!canDeal || busy}>
              {busy ? "Dealing…" : "Deal now"}
              <kbd>Enter</kbd>
            </button>
          )}
        </div>
      </div>
    );
  }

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
      <button className="btn gold" onClick={() => sendCmd("deal")} disabled={!canDeal || busy}>
        {busy ? "Dealing…" : label}
        <kbd>Enter</kbd>
      </button>
      {!canDeal && blocked && <small>{blocked}</small>}
    </div>
  );
}
