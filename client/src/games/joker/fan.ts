/**
 * Fan layout for a row of overlapping cards (your hand, the hand you pick from).
 * Pure math so positions are known without measuring the DOM (flights start from them).
 */
export interface FanSlot {
  /** Centre x relative to the fan box, px. */
  x: number;
  /** Extra drop from the top edge (cards at the ends sit lower), px. */
  y: number;
  /** Rotation, degrees. */
  rot: number;
}

export interface FanLayout {
  w: number;
  step: number;
  slots: FanSlot[];
  /** Height the fan needs: card + arc drop. */
  height: number;
}

/**
 * @param n        number of cards
 * @param avail    available width, px
 * @param maxW     largest card width allowed
 * @param minStepK smallest overlap step as a share of the card width before the cards shrink
 * @param maxStepK largest step as a share of the card width (cards never spread further apart)
 */
export function fanLayout(n: number, avail: number, maxW: number, minStepK: number, maxStepK = 0.72, arc = 1): FanLayout {
  if (n <= 0) return { w: maxW, step: 0, slots: [], height: maxW * 1.4 };
  let w = maxW;
  // Shrink cards until the whole fan fits with at least `minStepK` of each card showing.
  if (n > 1 && w + (n - 1) * w * minStepK > avail) w = avail / (1 + (n - 1) * minStepK);
  w = Math.max(30, Math.min(w, avail));
  const step = n > 1 ? Math.min(w * maxStepK, (avail - w) / (n - 1)) : 0;
  const total = w + step * (n - 1);
  const x0 = (avail - total) / 2 + w / 2;
  const mid = (n - 1) / 2;
  const spread = Math.min(2.6, 22 / Math.max(n, 1)) * arc;
  const drop = w * 0.1 * arc;
  const slots = Array.from({ length: n }, (_, i) => {
    const t = mid ? (i - mid) / mid : 0;
    return { x: x0 + i * step, y: t * t * drop, rot: (i - mid) * spread };
  });
  return { w, step, slots, height: w * 1.4 + drop };
}

/** Index of the card under `x` (relative to the fan box): the visible strip of each card. */
export function indexAt(l: FanLayout, x: number): number {
  const n = l.slots.length;
  if (!n) return -1;
  const left0 = l.slots[0].x - l.w / 2;
  if (l.step <= 0) return 0;
  const i = Math.floor((x - left0) / l.step);
  return Math.max(0, Math.min(n - 1, i));
}

export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/** Small deterministic hash → [0, 1). Used to scatter the discard heap the same way on every render. */
export function hash01(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
