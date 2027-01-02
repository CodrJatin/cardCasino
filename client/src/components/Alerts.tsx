import { useEffect, useRef } from "react";
import { look, sitAt } from "../lib/moves";
import { sfx } from "../lib/sound";
import { clearNudge, useMe, useMyTable, useShownTable, useStore } from "../lib/store";
import { flashTitle } from "../lib/title";

/** "It's your turn" while you're looking somewhere else. Outranks everything on screen. */
export function TurnAlert() {
  const me = useMe();
  const mine = useMyTable();
  const shown = useShownTable();
  const calling = !!me && !!mine && mine.live?.turnId === me.id && shown?.id !== mine.id;
  const was = useRef(false);
  useEffect(() => {
    if (calling && !was.current) {
      sfx.turn();
      if (document.hidden) flashTitle();
    }
    was.current = calling;
  }, [calling]);
  if (!calling) return null;
  return (
    <button type="button" className="turn-alert" role="alert" onClick={() => look(mine.id)}>
      It's your turn at {mine.tableName} <span>Go there</span>
    </button>
  );
}

/** Someone wants you at a table, or your chips are back. Waits for an answer. */
export function NudgeCard() {
  const nudge = useStore((s) => s.nudge);
  const table = useStore((s) => s.room?.tables.find((t) => t.id === s.nudge?.tableId));
  if (!nudge || !table) return null;
  return (
    <div className="nudge" data-game={table.gameId} role="alertdialog" aria-label="Invitation to a table">
      <i className="tno">{table.no}</i>
      <p>{nudge.text}</p>
      <button className="btn sm" onClick={clearNudge}>Not now</button>
      <button className="btn sm gold" onClick={() => sitAt(table)}>{nudge.kind === "chips" ? "Take my seat" : "Sit down"}</button>
    </div>
  );
}
