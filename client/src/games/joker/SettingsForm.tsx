import type { JokerSettings } from "../../../../shared/joker/types";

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

const TIMES = [
  { v: 10, label: "10s", sub: "Quick" },
  { v: 20, label: "20s", sub: "Standard" },
  { v: 40, label: "40s", sub: "Relaxed" },
  { v: 0, label: "No limit" },
];

/** Joker table settings. `minSeats` stops the host shrinking the table below its current players. */
export function JokerSettingsForm({ value, onChange, minSeats = 2 }: { value: JokerSettings; onChange: (s: JokerSettings) => void; minSeats?: number }) {
  const set = (p: Partial<JokerSettings>) => onChange({ ...value, ...p });
  const seatPct = ((value.maxPlayers - 2) / 8) * 100;
  // Keep a non-standard saved value selectable rather than showing nothing picked.
  const times = TIMES.some((t) => t.v === value.turnSeconds) ? TIMES : [...TIMES, { v: value.turnSeconds, label: `${value.turnSeconds}s` }];
  return (
    <>
      <div className="field">
        <div className="lbl"><b>Time to pick</b><small>When time runs out, a card is taken at random</small></div>
        <Seg label="Time to pick" value={value.turnSeconds} onChange={(v) => set({ turnSeconds: v })} options={times} />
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

export function jokerSummary(s: JokerSettings): [string, string][] {
  return [
    ["Game", "Joker · Old Maid"],
    ["Seats", String(s.maxPlayers)],
    ["Time to pick", s.turnSeconds ? `${s.turnSeconds} seconds` : "No limit"],
  ];
}
