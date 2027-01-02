import { GAMES } from "../../../shared/games";
import { MAX_TABLES } from "../../../shared/protocol";
import { openTable } from "../lib/moves";
import { useStore } from "../lib/store";
import { closeModal, useUI } from "../lib/ui";
import { MiniCard } from "./Card";
import { Icon } from "./Icons";

/** Pick a game, get a table. Settings can wait until you're sitting at it. */
export function OpenTable() {
  const count = useStore((s) => s.room?.tables.length ?? 0);
  const full = count >= MAX_TABLES;
  return (
    <div className="open-games">
      {GAMES.filter((g) => g.available).map((g) => (
        <button key={g.id} type="button" className="open-game" data-game={g.id} disabled={full} onClick={() => openTable(g.id)}>
          <span className="open-art" aria-hidden="true">{g.art.slice(0, 2).map((c) => <MiniCard key={c} code={c} />)}</span>
          <b>{g.name}</b>
          <Icon name="plus" size={18} />
        </button>
      ))}
      {full && <p className="hint">That's all {MAX_TABLES} tables. Close one to open another.</p>}
    </div>
  );
}

export function OpenTableModal() {
  const open = useUI((s) => s.modal === "open");
  if (!open) return null;
  return (
    <div className="overlay is-on" role="dialog" aria-modal="true" aria-label="Open a table" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="modal narrow">
        <div className="modal-head">
          <div>
            <h2>Open a table</h2>
            <p>Pick a game. You'll sit down first, and others can join or watch.</p>
          </div>
          <button className="icon-btn" onClick={closeModal} aria-label="Close"><Icon name="close" /></button>
        </div>
        <OpenTable />
      </div>
    </div>
  );
}
