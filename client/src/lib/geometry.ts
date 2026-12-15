/**
 * Oval-table seat geometry. Seats are laid out clockwise starting at the
 * bottom-centre; the viewer's own seat is rotated to the bottom.
 * All coordinates are percentages of the table box.
 */
export type SeatKind = "seat" | "bet" | "dealer";

export function seatPoint(visual: number, total: number, kind: SeatKind, portrait: boolean) {
  const deg = 90 + (visual * 360) / total + (kind === "dealer" ? 360 / total / 2.6 : 0);
  const a = (deg * Math.PI) / 180;
  const R = {
    seat: portrait ? [41, 46] : [45, 45],
    bet: portrait ? [25, 28] : [30, 27],
    dealer: portrait ? [31, 34] : [36, 33],
  }[kind];
  return { x: 50 + R[0] * Math.cos(a), y: 50 + R[1] * Math.sin(a) };
}

/** Map a real seat number to its on-screen position index so `mySeat` sits at the bottom. */
export const visualIndex = (seat: number, mySeat: number | null, total: number) => (((seat - (mySeat ?? 0)) % total) + total) % total;

export const pct = (p: { x: number; y: number }) => ({ left: `${p.x}%`, top: `${p.y}%` });
