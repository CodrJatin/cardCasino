import type { ReactNode } from "react";
import { look, sitAt } from "../lib/moves";
import { actions, useMe, useMyTable, useStore } from "../lib/store";
import { toast } from "../lib/ui";
import { Icon } from "./Icons";
import { RoomShell, type RoomShellProps } from "./RoomShell";
import type { TableView } from "../../../shared/protocol";

export interface TableShellProps extends Omit<RoomShellProps, "table" | "dock"> {
  table: TableView;
  /** Bottom area: your cards and actions. Watchers get the watch bar instead. */
  dock: ReactNode;
  /** Whether this game supports bots (shows "Add a bot" to the host). */
  bots?: boolean;
}

/** Shared frame for every running game. */
export function TableShell({ table, dock, bots, playersFooter, ...rest }: TableShellProps) {
  const meId = useStore((s) => s.me?.playerId);
  const seated = table.players.some((p) => p.id === meId);
  const isHost = table.hostId === meId;
  const full = table.players.length >= table.maxPlayers;
  return (
    <RoomShell
      table={table}
      dock={seated ? dock : <WatchBar table={table} />}
      playersFooter={
        isHost && (bots || playersFooter) ? (
          <div className="players-footer">
            {bots && (
              <button className="btn sm" disabled={full} onClick={() => actions.addBot(table.id).catch((e: Error) => toast(e.message))}>
                <Icon name="bot" size={16} /> Add a bot
              </button>
            )}
            {playersFooter}
          </div>
        ) : null
      }
      {...rest}
      menu={seated ? rest.menu : undefined}
      className={rest.className + (seated ? "" : " is-watching")}
    />
  );
}

/** Dock for people without a seat here. */
export function WatchBar({ table }: { table: TableView }) {
  const me = useMe();
  const mine = useMyTable();
  const full = table.players.length >= table.maxPlayers;
  const kept = !!me && table.kept.includes(me.id);
  return (
    <div className="watch-bar" role="status">
      <p>
        <b>You're watching {table.tableName}</b>
        <span>{kept ? "Your chips here are kept for you." : table.status === "playing" ? "Sit down and you'll be dealt in next round." : "Hands stay hidden from people watching."}</span>
      </p>
      {mine ? <button className="btn" onClick={() => look(mine.id)}>Back to {mine.tableName}</button> : <button className="btn" onClick={() => look(null)}>Back to the room</button>}
      <button className="btn" disabled={full} onClick={() => sitAt(table)}>{full ? "Table is full" : kept ? "Take my seat back" : "Sit down"}</button>
    </div>
  );
}
