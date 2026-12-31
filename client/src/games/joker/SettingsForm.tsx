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

/** Joker table settings. */
export function JokerSettingsForm({ value, onChange }: { value: JokerSettings; onChange: (s: JokerSettings) => void; minSeats?: number }) {
  const set = (p: Partial<JokerSettings>) => onChange({ ...value, ...p });
  // Keep a non-standard saved value selectable rather than showing nothing picked.
  const times = TIMES.some((t) => t.v === value.turnSeconds) ? TIMES : [...TIMES, { v: value.turnSeconds, label: `${value.turnSeconds}s` }];
  return (
    <>
      <div className="field">
        <div className="lbl"><b>Time to pick</b><small>When time runs out, a card is taken at random</small></div>
        <Seg label="Time to pick" value={value.turnSeconds} onChange={(v) => set({ turnSeconds: v })} options={times} />
      </div>
      <div className="field">
        <div className="lbl"><b>Next game</b><small>Auto-deals after a game unless someone pauses</small></div>
        <Seg label="Next game" value={value.autoDealSeconds} onChange={(v) => set({ autoDealSeconds: v })} options={[{ v: 5, label: "5s" }, { v: 10, label: "10s" }, { v: 15, label: "15s" }, { v: 0, label: "Manual" }]} />
      </div>
    </>
  );
}

export function jokerSummary(s: JokerSettings): [string, string][] {
  return [
    ["Game", "Joker · Old Maid"],
    ["Time to pick", s.turnSeconds ? `${s.turnSeconds} seconds` : "No limit"],
    ["Next game", s.autoDealSeconds ? `Auto (${s.autoDealSeconds}s)` : "Manual"],
  ];
}
