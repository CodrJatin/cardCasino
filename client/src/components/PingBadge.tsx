import { useStore } from "../lib/store";

/** Compact latency badge for the top bar (green < 100ms, gold < 250ms, red >= 250ms). */
export function PingBadge() {
  const connected = useStore((s) => s.connected);
  const pingMs = useStore((s) => s.pingMs);

  const tone =
    !connected || pingMs === null
      ? "idle"
      : pingMs < 100
        ? "good"
        : pingMs < 250
          ? "fair"
          : "poor";
  const label = !connected ? "Offline" : pingMs === null ? "—" : `${pingMs}ms`;
  const title = !connected ? "Disconnected" : pingMs === null ? "Measuring ping…" : `Ping: ${pingMs} ms`;

  return (
    <span className={`ping-badge is-${tone}`} title={title} aria-label={title}>
      <i className="ping-dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
