import { useState } from "react";
import type { HoldemView } from "../../../../shared/holdem/types";
import type { RoomView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icons";
import { actions, useStore } from "../../lib/store";
import { closeModal, toast } from "../../lib/ui";
import { fmt } from "./format";

type Mode = "add" | "deduct" | "set";
const PRESETS = [500, 1000, 2000, 5000, 10000];
const MAX_ADJUST = 1_000_000;

/** Host-only dynamic chip adjustment modal (all players or one selected player, between hands). */
export function ChipsModal({ room, view }: { room: RoomView; view: HoldemView }) {
  const meId = useStore((s) => s.me?.playerId);
  const [target, setTarget] = useState<"all" | string>("all");
  const [mode, setMode] = useState<Mode>("add");
  const [rawAmt, setRawAmt] = useState("2000");
  const [busy, setBusy] = useState(false);

  const midHand = view.phase === "hand";
  const amount = Math.min(MAX_ADJUST, Math.max(0, Math.round(Number(rawAmt) || 0)));
  const validAmt = mode === "set" ? rawAmt.trim() !== "" && amount >= 0 : amount >= 1;
  const players = room.players.slice().sort((a, b) => a.seat - b.seat);
  const selected = target === "all" ? null : players.find((p) => p.id === target) ?? null;
  const effectiveTarget = target === "all" || selected ? target : "all";

  const curStack = selected ? (view.stacks[selected.id] ?? 0) : 0;
  const nextStack =
    mode === "add"
      ? curStack + amount
      : mode === "deduct"
        ? Math.max(0, curStack - amount)
        : amount;

  const preview = (() => {
    if (!validAmt) return "Enter a valid chip amount.";
    if (effectiveTarget === "all") {
      if (mode === "add") return `Give +${fmt(amount)} chips to everyone (${players.length} players).`;
      if (mode === "deduct") return `Deduct ${fmt(amount)} chips from everyone (minimum 0).`;
      return `Set everyone's stack to ${fmt(amount)} chips.`;
    }
    const name = selected!.id === meId ? "You" : selected!.name;
    return `${name}: ${fmt(curStack)} → ${fmt(nextStack)} chips${nextStack === 0 ? " (out of chips)" : ""}`;
  })();

  const apply = async () => {
    if (busy || midHand || !validAmt) return;
    setBusy(true);
    try {
      await actions.command({ type: "adjust-chips", target: effectiveTarget, mode, amount });
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };

  const applyLabel =
    mode === "add"
      ? `Add ${fmt(amount)} chips`
      : mode === "deduct"
        ? `Deduct ${fmt(amount)} chips`
        : `Set to ${fmt(amount)} chips`;

  return (
    <div className="overlay is-on" role="dialog" aria-modal="true" aria-label="Manage chips" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="modal settings-modal chips-modal">
        <div className="modal-head">
          <div>
            <span className="eyebrow">Host</span>
            <h2>Manage chips</h2>
            <p>
              {midHand
                ? "Finish this hand first — chip changes apply between hands."
                : "Adjust stacks for everyone at once or pick a single player. Changes are announced in chat."}
            </p>
          </div>
          <button className="icon-btn" onClick={closeModal} aria-label="Close"><Icon name="close" /></button>
        </div>

        <div className="sheet-main flat">
          <div className="field">
            <div className="lbl"><b>Who</b><small>Select everyone or one player</small></div>
            <div className="chip-targets" role="radiogroup" aria-label="Select player">
              <button
                type="button"
                role="radio"
                aria-checked={effectiveTarget === "all"}
                className={"chip-target all" + (effectiveTarget === "all" ? " is-on" : "")}
                onClick={() => setTarget("all")}
              >
                <span className="ct-all-icon" aria-hidden="true">ALL</span>
                <span className="ct-info">
                  <b>Everyone</b>
                  <small>{players.length} players</small>
                </span>
              </button>
              {players.map((p) => {
                const st = view.stacks[p.id] ?? 0;
                const active = effectiveTarget === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"chip-target" + (active ? " is-on" : "")}
                    onClick={() => setTarget(p.id)}
                  >
                    <Avatar name={p.name} avatar={p.avatar} />
                    <span className="ct-info">
                      <b>{p.id === meId ? `${p.name} (you)` : p.name}</b>
                      <small>{fmt(st)} chips</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <div className="lbl"><b>Action</b></div>
            <div className="seg" role="radiogroup" aria-label="Chip action">
              {([
                { v: "add", label: "Add +" },
                { v: "deduct", label: "Deduct −" },
                { v: "set", label: "Set =" },
              ] as const).map((m) => (
                <button
                  key={m.v}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.v}
                  className={mode === m.v ? "is-on" : ""}
                  onClick={() => setMode(m.v)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="lbl"><b>Amount</b><small>Pick a preset or type any number</small></div>
            <div className="chip-presets">
              {PRESETS.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={"btn sm" + (amount === v && validAmt ? " is-on" : "")}
                  onClick={() => setRawAmt(String(v))}
                >
                  {mode === "add" ? `+${fmt(v)}` : mode === "deduct" ? `−${fmt(v)}` : fmt(v)}
                </button>
              ))}
            </div>
            <input
              className="text-input chip-amt-input"
              inputMode="numeric"
              value={rawAmt}
              onChange={(e) => setRawAmt(e.target.value.replace(/\D/g, "").slice(0, 7))}
              onKeyDown={(e) => e.key === "Enter" && apply()}
              placeholder="Custom chip amount"
              aria-label="Custom chip amount"
            />
          </div>

          <div className={"chip-preview" + (midHand ? " is-warn" : "")} role="status">
            {midHand ? "Hand in progress — wait until it ends or pause between hands to apply." : preview}
          </div>

          <div className="sheet-foot">
            <button type="button" className="btn ghost" onClick={closeModal}>Done</button>
            <button type="button" className="btn gold" onClick={apply} disabled={busy || midHand || !validAmt}>
              {busy ? "Applying…" : applyLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
