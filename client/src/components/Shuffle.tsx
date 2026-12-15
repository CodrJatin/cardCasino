import { Card } from "./Card";

/** Full-screen riffle-shuffle loader. */
export function Shuffle({ label, sub }: { label: string; sub?: string }) {
  return (
    <div className="shuffle is-on" role="status" aria-live="polite">
      <div>
        <div className="rig">
          <svg className="track" viewBox="0 0 300 300" aria-hidden="true">
            <circle cx="150" cy="150" r="140" fill="none" stroke="rgba(255,255,255,.05)" />
            <circle cx="150" cy="150" r="140" fill="none" stroke="#e0b062" strokeWidth="1.5" strokeDasharray="120 760" strokeLinecap="round" />
            <circle cx="150" cy="150" r="118" fill="none" stroke="rgba(224,176,98,.18)" strokeDasharray="1 6" />
          </svg>
          <div className="deck">
            {Array.from({ length: 10 }, (_, i) => (
              <Card key={i} className={i % 2 ? "l" : "r"} style={{ ["--i" as string]: i, animationDelay: `${i * 0.035}s`, zIndex: i }} />
            ))}
          </div>
        </div>
        <div className="label">
          <span>{label}</span>
          {sub && <small>{sub}</small>}
        </div>
      </div>
    </div>
  );
}
