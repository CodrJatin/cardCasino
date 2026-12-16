import { useState, type ReactNode } from "react";
import type { RoomPlayer, RoomView } from "../../../shared/protocol";
import { actions, useStore } from "../lib/store";
import { askConfirm, toast } from "../lib/ui";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";

export interface PlayersPanelProps {
  room: RoomView;
  /** Game-specific second line (chips, cards left…). Falls back to the player's role. */
  meta?: (p: RoomPlayer) => ReactNode;
  /** Shown under the list (add a bot, host notes). */
  footer?: ReactNode;
}

/** Everyone at the table, with rename for yourself and remove / ban for the host. */
export function PlayersPanel({ room, meta, footer }: PlayersPanelProps) {
  const meId = useStore((s) => s.me?.playerId);
  const isHost = room.hostId === meId;
  const players = room.players.slice().sort((a, b) => a.seat - b.seat);

  const remove = async (p: RoomPlayer, ban: boolean) => {
    const ok = await askConfirm(
      ban
        ? {
            title: `Ban ${p.name}?`,
            body: `${p.name} leaves the table now and can't join it again, even with the invite link.`,
            confirmLabel: "Ban player",
            danger: true,
          }
        : {
            title: `Remove ${p.name}?`,
            body: p.bot ? "The bot leaves the table." : `${p.name} leaves the table. They can come back with the invite link.`,
            confirmLabel: "Remove",
            danger: true,
          },
    );
    if (ok) actions.kick(p.id, ban).then(() => toast(ban ? `${p.name} is banned` : `${p.name} was removed`)).catch((e: Error) => toast(e.message));
  };

  return (
    <div className="players-panel">
      <ul className="plist">
        {players.map((p) => {
          const mine = p.id === meId;
          const role = mine ? "You" : p.bot ? "Computer player" : p.connected ? "At the table" : "Away";
          return (
            <li key={p.id} className={"enter" + (p.connected ? "" : " away")}>
              <Avatar name={p.name} avatar={p.avatar}>
                {p.bot && <span className="bot-tag" title="Computer player">BOT</span>}
              </Avatar>
              <div className="nm">
                <b>
                  <span className="nm-text">{p.name}</span>
                  {p.isHost && <svg className="crown" aria-label="Host"><use href="#i-crown" /></svg>}
                </b>
                <small>
                  {meta ? meta(p) ?? role : role}
                  {!p.connected && meta && <> · Away</>}
                </small>
              </div>
              {mine ? (
                <RenameButton current={p.name} />
              ) : isHost ? (
                <div className="p-actions">
                  <button className="kick" onClick={() => remove(p, false)} title={`Remove ${p.name} from the table`}>
                    Remove
                  </button>
                  {!p.bot && (
                    <button className="kick ban" onClick={() => remove(p, true)} title={`Ban ${p.name} from this table`}>
                      Ban
                    </button>
                  )}
                </div>
              ) : (
                <span className={"ready" + (p.connected ? "" : " no")}>{p.connected ? "Here" : "Away"}</span>
              )}
            </li>
          );
        })}
      </ul>
      {footer}
    </div>
  );
}

function RenameButton({ current }: { current: string }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(current);
  if (!editing)
    return (
      <button
        className="kick"
        onClick={() => {
          setV(current);
          setEditing(true);
        }}
        title="Change your name"
      >
        <Icon name="pencil" size={13} /> Rename
      </button>
    );
  const save = () => {
    setEditing(false);
    if (v.trim() && v.trim() !== current) actions.rename(v.trim()).catch((e: Error) => toast(e.message));
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        className="rename-input"
        autoFocus
        maxLength={16}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        aria-label="Your name"
      />
    </form>
  );
}
