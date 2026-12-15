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

/** Bluff table settings. `minSeats` stops the host shrinking the table below its current players. */
export function BluffSettingsForm({ value, onChange, minSeats = 2 }: { value: BluffSettings; onChange: (s: BluffSettings) => void; minSeats?: number }) {
  const set = (p: Partial<BluffSettings>) => onChange({ ...value, ...p });
  const seatPct = ((value.maxPlayers - 2) / 8) * 100;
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
        <div className="lbl"><b>Seats</b><small>Maximum players</small></div>
        <div className="range">
          <input
            type="range"
            min={2}
            max={10}
            value={value.maxPlayers}
            style={{ ["--p" as string]: seatPct + "%" }}
            onChange={(e) => set({ maxPlayers: Math.max(minSeats, Number(e.target.value)) })}
            aria-label="Maximum players"
          />
          <output>{value.maxPlayers}</output>
        </div>
      </div>
    </>
  );
}

export function bluffSummary(s: BluffSettings): [string, string][] {
  return [
    ["Game", "Bluff"],
    ["Decks", s.decks === 0 ? "Auto" : s.decks === 1 ? "1 deck" : "2 decks"],
    ["Time to act", s.turnSeconds ? `${s.turnSeconds} seconds` : "No limit"],
    ["Seats", String(s.maxPlayers)],
  ];
}
