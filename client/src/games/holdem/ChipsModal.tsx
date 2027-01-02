import { useState } from "react";
import type { ChipChange, HoldemView } from "../../../../shared/holdem/types";
import type { TableView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icons";
import { actions, useStore } from "../../lib/store";
import { closeModal, toast } from "../../lib/ui";
import { fmt } from "./format";

const PRESETS = [500, 1000, 2000, 5000, 10000];
const MAX_ADJUST = 1_000_000;

const short = (c: ChipChange) => (c.mode === "add" ? `+${fmt(c.amount)}` : c.mode === "deduct" ? `−${fmt(c.amount)}` : `Set to ${fmt(c.amount)}`);

/** Host-only: change chips for everyone or one player. During a hand, changes are saved and land when it ends. */
export function ChipsModal({ table, view }: { table: TableView; view: HoldemView }) {
  const meId = useStore((s) => s.me?.playerId);
  const [target, setTarget] = useState<"all" | string>("all");
  const [mode, setMode] = useState<ChipChange["mode"]>("add");
  const [rawAmt, setRawAmt] = useState("2000");
  const [busy, setBusy] = useState(false);

  const midHand = view.phase === "hand";
  const amount = Math.min(MAX_ADJUST, Math.max(0, Math.round(Number(rawAmt) || 0)));
  const validAmt = mode === "set" ? rawAmt.trim() !== "" && amount >= 0 : amount >= 1;
  const players = table.players.slice().sort((a, b) => a.seat - b.seat);
  const selected = target === "all" ? null : players.find((p) => p.id === target) ?? null;
  const effectiveTarget = target === "all" || selected ? target : "all";

  const curStack = selected ? (view.stacks[selected.id] ?? 0) : 0;
  const nextStack =
    mode === "add"
      ? curStack + amount
      : mode === "deduct"
        ? Math.max(0, curStack - amount)
        : amount;

  const queue = view.chipQueue;
  const pending = queue.find((c) => c.target === effectiveTarget);
  const nameFor = (id: string) => (id === "all" ? "Everyone" : id === meId ? "You" : (players.find((p) => p.id === id)?.name ?? "Someone who left their seat"));

  /** Choosing someone with a saved change loads it, so saving again edits it. */
  const choose = (id: string) => {
    setTarget(id);
    const saved = queue.find((c) => c.target === id);
    if (!saved) return;
    setMode(saved.mode);
    setRawAmt(String(saved.amount));
  };

  const preview = (() => {
    if (!validAmt) return "Enter a chip amount.";
    const who = nameFor(effectiveTarget);
    const verb = mode === "add" ? `+${fmt(amount)} chips` : mode === "deduct" ? `−${fmt(amount)} chips` : `${fmt(amount)} chips`;
    if (midHand) return `${who}: ${verb} when this hand ends.`;
    if (!selected) return `${who}: ${verb}.`;
    return `${who}: ${fmt(curStack)} → ${fmt(nextStack)} chips${nextStack === 0 ? " (out of chips)" : ""}`;
  })();

  const apply = async () => {
    if (busy || !validAmt) return;
    setBusy(true);
    try {
      await actions.command({ type: "adjust-chips", target: effectiveTarget, mode, amount });
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  const cancel = (id?: string) => actions.command({ type: "cancel-chips", target: id }).catch((e: Error) => toast(e.message));

  const applyLabel = midHand ? (pending ? "Update saved change" : "Save for after this hand") : mode === "add" ? `Add ${fmt(amount)} chips` : mode === "deduct" ? `Deduct ${fmt(amount)} chips` : `Set to ${fmt(amount)} chips`;

  return (
    <div className="overlay is-on" role="dialog" aria-modal="true" aria-label="Manage chips" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="modal settings-modal chips-modal">
        <div className="modal-head">
          <div>
            <h2>Manage chips</h2>
            <p>
              {midHand
                ? "A hand is being played. Save your changes now and they happen as soon as it ends."
                : "Adjust stacks for everyone at once or pick a single player. Changes are announced in chat."}
            </p>
          </div>
          <button className="icon-btn" onClick={closeModal} aria-label="Close"><Icon name="close" /></button>
        </div>

        <div className="sheet-main flat">
          {queue.length > 0 && (
            <section className="chip-queue" aria-label="Saved changes">
              <header>
                <b>After this hand</b>
                {queue.length > 1 && <button type="button" onClick={() => cancel()}>Remove all</button>}
              </header>
              <ul>
                {queue.map((c) => (
                  <li key={c.target}>
                    <span>{nameFor(c.target)}</span>
                    <b>{short(c)}</b>
                    <button type="button" className="icon-btn" aria-label={`Edit change for ${nameFor(c.target)}`} title="Edit" onClick={() => choose(c.target)}><Icon name="pencil" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label={`Remove change for ${nameFor(c.target)}`} title="Remove" onClick={() => cancel(c.target)}><Icon name="close" size={16} /></button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="field">
            <div className="lbl"><b>Who</b><small>Select everyone or one player</small></div>
            <div className="chip-targets" role="radiogroup" aria-label="Select player">
              <button
                type="button"
                role="radio"
                aria-checked={effectiveTarget === "all"}
                className={"chip-target all" + (effectiveTarget === "all" ? " is-on" : "")}
                onClick={() => choose("all")}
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
                    onClick={() => choose(p.id)}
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

          <div className="chip-preview" role="status">{preview}</div>

          <div className="sheet-foot">
            <button type="button" className="btn ghost" onClick={closeModal}>Done</button>
            <button type="button" className="btn gold" onClick={apply} disabled={busy || !validAmt}>
              {busy ? "Saving…" : applyLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
