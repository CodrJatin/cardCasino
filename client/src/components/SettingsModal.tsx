import { useState } from "react";
import type { RoomView } from "../../../shared/protocol";
import { CLIENT_GAMES } from "../games/registry";
import { actions } from "../lib/store";
import { closeModal, toast } from "../lib/ui";
import { Icon } from "./Icons";

/** Host-only table settings editor (lobby or between hands). */
export function SettingsModal({ room }: { room: RoomView }) {
  const game = CLIENT_GAMES[room.gameId]!;
  const [settings, setSettings] = useState<unknown>(room.settings);
  const [tableName, setTableName] = useState(room.tableName);
  const [busy, setBusy] = useState(false);
  const playing = room.status === "playing";

  const save = async () => {
    setBusy(true);
    try {
      await actions.settings(settings, tableName.trim() || undefined);
      toast(playing ? `Saved. Changes apply from the next ${room.gameId === "holdem" ? "hand" : "round"}.` : "Settings saved");
      closeModal();
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="overlay is-on" role="dialog" aria-modal="true" aria-label="Table settings" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="modal settings-modal">
        <div className="modal-head">
          <div>
            <span className="eyebrow">Host</span>
            <h2>Table settings</h2>
            <p>
              {!playing
                ? "Everyone at the table will see the new settings."
                : room.gameId === "holdem"
                  ? "Blinds and the timer change from the next hand. Starting chips only affect new players and rebuys."
                  : "Changes apply from the next round."}
            </p>
          </div>
          <button className="icon-btn" onClick={closeModal} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="sheet-main flat">
          <label className="field">
            <div className="lbl"><b>Table name</b></div>
            <input className="text-input" value={tableName} maxLength={32} onChange={(e) => setTableName(e.target.value)} />
          </label>
          <game.SettingsForm value={settings} onChange={setSettings} minSeats={Math.max(2, room.players.length)} />
          <div className="sheet-foot">
            <button className="btn ghost" onClick={closeModal}>Cancel</button>
            <button className="btn gold" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
