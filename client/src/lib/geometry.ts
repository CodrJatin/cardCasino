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

/**
 * Seats spread by how many people are actually sitting, not by the table's maximum:
 * three players sit at even thirds of the oval instead of in three of ten fixed spots.
 * Returns each used seat number's on-screen index (viewer's seat at 0, at the bottom) and the slot count.
 */
export function compactSeats(seats: number[], mySeat: number | null, extraSlots = 0): { index: Map<number, number>; total: number } {
  const used = [...new Set(seats)].sort((a, b) => a - b);
  const n = used.length;
  const me = mySeat === null ? -1 : used.indexOf(mySeat);
  const start = me < 0 ? 0 : me;
  const index = new Map(used.map((seat, i) => [seat, (i - start + n) % n]));
  return { index, total: Math.max(2, n + extraSlots) };
}
