import type { HoldemSettings } from "../../../../shared/holdem/types";

const fmt = (n: number) => n.toLocaleString("en-US");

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

const BLINDS: { sb: number; bb: number; sub: string }[] = [
  { sb: 5, bb: 10, sub: "Slow" },
  { sb: 10, bb: 20, sub: "Standard" },
  { sb: 25, bb: 50, sub: "Fast" },
];

/** Hold'em table settings. `minSeats` stops the host shrinking the table below its current players. */
export function HoldemSettingsForm({ value, onChange, minSeats = 2 }: { value: HoldemSettings; onChange: (s: HoldemSettings) => void; minSeats?: number }) {
  const set = (p: Partial<HoldemSettings>) => onChange({ ...value, ...p });
  const seatPct = ((value.maxPlayers - 2) / 8) * 100;
  return (
    <>
      <div className="field">
        <div className="lbl"><b>Starting chips</b><small>Everyone starts with the same amount</small></div>
        <Seg label="Starting chips" value={value.startingStack} onChange={(v) => set({ startingStack: v })} options={[1000, 2000, 5000, 10000].map((v) => ({ v, label: fmt(v) }))} />
      </div>
      <div className="field">
        <div className="lbl"><b>Blinds</b><small>Forced bets that start each hand</small></div>
        <Seg
          label="Blinds"
          value={value.bigBlind}
          onChange={(bb) => set({ bigBlind: bb, smallBlind: BLINDS.find((b) => b.bb === bb)!.sb })}
          options={BLINDS.map((b) => ({ v: b.bb, label: `${b.sb} / ${b.bb}`, sub: b.sub }))}
        />
      </div>
      <div className="field">
        <div className="lbl"><b>Time to act</b><small>When time runs out you check, or fold if you can't check</small></div>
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
      <div className="toggle-row">
        <div>
          <b>Rebuys</b>
          <small>A player who runs out of chips can take a fresh stack and keep playing.</small>
        </div>
        <button type="button" className="switch" role="switch" aria-checked={value.allowRebuy} aria-label="Allow rebuys" onClick={() => set({ allowRebuy: !value.allowRebuy })} />
      </div>
      <div className="toggle-row">
        <div>
          <b>Beginner help</b>
          <small>Shows your hand's name, how strong it is, and tips for each choice. Each player can switch it off for themselves.</small>
        </div>
        <button type="button" className="switch" role="switch" aria-checked={value.beginnerHelp} aria-label="Beginner help" onClick={() => set({ beginnerHelp: !value.beginnerHelp })} />
      </div>
    </>
  );
}

export function holdemSummary(s: HoldemSettings): [string, string][] {
  return [
    ["Game", "Texas Hold'em · No-limit"],
    ["Starting chips", fmt(s.startingStack)],
    ["Blinds", `${s.smallBlind} / ${s.bigBlind}`],
    ["Time to act", s.turnSeconds ? `${s.turnSeconds} seconds` : "No limit"],
    ["Rebuys", s.allowRebuy ? "Allowed" : "Off"],
    ["Beginner help", s.beginnerHelp ? "On" : "Off"],
  ];
}
