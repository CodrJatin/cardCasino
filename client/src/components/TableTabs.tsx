import { useEffect, useRef, useState } from "react";
import { gameInfo } from "../../../shared/games";
import type { RoomView, TableView } from "../../../shared/protocol";
import { look } from "../lib/moves";
import { useMe, useShownTable } from "../lib/store";
import { openModal } from "../lib/ui";
import { Icon } from "./Icons";

/** Where you are in the room and how to get elsewhere: tabs on wide screens, one button with a list on small ones. */
export function TableTabs({ room, compact }: { room: RoomView; compact: boolean }) {
  const me = useMe();
  const shown = useShownTable();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const myTurnElsewhere = (t: TableView) => !!me && t.live?.turnId === me.id && t.id !== shown?.id;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const go = (id: string | null) => {
    setOpen(false);
    if ((shown?.id ?? null) !== id) void look(id);
  };
  const items = (
    <>
      <button type="button" className={"ttab to-room" + (shown ? "" : " is-on")} aria-current={shown ? undefined : "page"} onClick={() => go(null)}>
        <Icon name="floor" size={18} /> Room
      </button>
      {room.tables.map((t) => (
        <button
          key={t.id}
          type="button"
          data-game={t.gameId}
          className={"ttab" + (shown?.id === t.id ? " is-on" : "") + (myTurnElsewhere(t) ? " is-calling" : "")}
          aria-current={shown?.id === t.id ? "page" : undefined}
          title={`${t.tableName} · ${gameInfo(t.gameId).name}`}
          onClick={() => go(t.id)}
        >
          <i className="tno">{t.no}</i>
          <span className="tname">{t.tableName}</span>
          <small>{myTurnElsewhere(t) ? "Your turn" : compact ? `${gameInfo(t.gameId).name} · ${t.players.length} playing` : me?.playing === t.id ? "You" : null}</small>
        </button>
      ))}
      <button type="button" className="ttab add" aria-label="Open a table" title="Open a table" onClick={() => { setOpen(false); openModal("open"); }}>
        <Icon name="plus" size={18} /> {compact && "Open a table"}
      </button>
    </>
  );

  if (!compact) return <nav className="ttabs" aria-label="Tables">{items}</nav>;
  return (
    <div className="tpick" ref={ref}>
      <button type="button" className={"tpick-btn" + (room.tables.some(myTurnElsewhere) ? " is-calling" : "")} data-game={shown?.gameId} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        {shown ? <i className="tno">{shown.no}</i> : <Icon name="floor" size={18} />}
        <span className="tname">{shown ? shown.tableName : "Room"}</span>
        <Icon name="chevron" size={14} />
      </button>
      {open && <nav className="tpick-list" aria-label="Tables">{items}</nav>}
    </div>
  );
}
