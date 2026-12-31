import type { BluffSettings } from "../../../../shared/bluff/types";

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; label: string; sub?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? "is-on" : ""} onClick={() => onChange(o.v)}>
          {o.label}
          {o.sub && <small>{o.sub}</small>}
        </button>
      ))}
    </div>
  );
}

/** Bluff table settings. */
export function BluffSettingsForm({ value, onChange }: { value: BluffSettings; onChange: (s: BluffSettings) => void; minSeats?: number }) {
  const set = (p: Partial<BluffSettings>) => onChange({ ...value, ...p });
  return (
    <>
      <div className="field">
        <div className="lbl"><b>Decks</b><small>All cards are dealt out, so more decks means bigger hands</small></div>
        <Seg
          label="Decks"
          value={value.decks}
          onChange={(v) => set({ decks: v })}
          options={[
            { v: 0, label: "Auto", sub: "2 above 6 players" },
            { v: 1, label: "1 deck", sub: "52 cards" },
            { v: 2, label: "2 decks", sub: "104 cards" },
          ]}
        />
      </div>
      <div className="field">
        <div className="lbl"><b>Time to act</b><small>When time runs out you pass, or play your lowest card to start a round</small></div>
        <Seg label="Time to act" value={value.turnSeconds} onChange={(v) => set({ turnSeconds: v })} options={[{ v: 15, label: "15s" }, { v: 30, label: "30s" }, { v: 60, label: "60s" }, { v: 0, label: "No limit" }]} />
      </div>
      <div className="field">
        <div className="lbl"><b>Next game</b><small>Auto-deals after a game unless someone pauses</small></div>
        <Seg label="Next game" value={value.autoDealSeconds} onChange={(v) => set({ autoDealSeconds: v })} options={[{ v: 5, label: "5s" }, { v: 10, label: "10s" }, { v: 15, label: "15s" }, { v: 0, label: "Manual" }]} />
      </div>
    </>
  );
}

export function bluffSummary(s: BluffSettings): [string, string][] {
  return [
    ["Game", "Bluff"],
    ["Decks", s.decks === 0 ? "Auto" : s.decks === 1 ? "1 deck" : "2 decks"],
    ["Time to act", s.turnSeconds ? `${s.turnSeconds} seconds` : "No limit"],
    ["Next game", s.autoDealSeconds ? `Auto (${s.autoDealSeconds}s)` : "Manual"],
  ];
}
