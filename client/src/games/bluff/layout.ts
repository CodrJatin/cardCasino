/**
 * Hand layout for Bluff: big hands (26+ cards) on small screens.
 * Cards overlap more as the hand grows, ranks get a small gap between them, and when one row
 * would make the corner index unreadable the hand splits into tiers (each row overlapping the
 * lower half of the one above). Past `maxRows` the hand scrolls sideways.
 */
export interface HandSlot {
  x: number;
  y: number;
  row: number;
}

export interface HandLayout {
  slots: HandSlot[];
  /** Content width (may exceed the available width when it has to scroll). */
  width: number;
  height: number;
  rows: number;
  scroll: boolean;
}

/** Split [0, n) into `r` rows of similar size, nudging breaks onto rank changes when one is close. */
export function splitRows(ranks: string[], r: number): [number, number][] {
  const n = ranks.length;
  const out: [number, number][] = [];
  let s = 0;
  for (let k = 1; k <= r; k++) {
    if (k === r) {
      out.push([s, n]);
      break;
    }
    const target = Math.round((n * k) / r);
    let cut = target;
    for (let d = 0; d <= 2; d++) {
      const a = target + d;
      const b = target - d;
      if (a > s && a < n && ranks[a] !== ranks[a - 1]) { cut = a; break; }
      if (b > s && b < n && ranks[b] !== ranks[b - 1]) { cut = b; break; }
    }
    cut = Math.max(s + 1, Math.min(n - 1, cut));
    out.push([s, cut]);
    s = cut;
  }
  return out.filter(([a, b]) => b > a);
}

/** `ranks` = rank of each card in hand order; `avail` = width to fit into; `cw` = card width. */
export function layoutHand(ranks: string[], avail: number, cw: number, maxRows = 3): HandLayout {
  const n = ranks.length;
  const h = cw * 1.4;
  const lift = Math.round(cw * 0.24); // table for the selected card to rise
  const tiny = cw <= 54; // cards.css switches to one big corner index at this size
  const minStep = cw * (tiny ? 0.42 : 0.34);
  const natStep = cw * 0.62;
  const natGap = cw * 0.18;
  const minGap = cw * 0.06;
  const rowOff = h * 0.5;
  const W = Math.max(avail, cw);
  if (!n) return { slots: [], width: W, height: h + lift, rows: 1, scroll: false };

  const groupsIn = (s: number, e: number) => {
    let g = 1;
    for (let i = s + 1; i < e; i++) if (ranks[i] !== ranks[i - 1]) g++;
    return g;
  };
  const stepFor = (s: number, e: number, gap: number) => {
    const m = e - s;
    if (m <= 1) return natStep;
    return Math.min(natStep, (W - cw - (groupsIn(s, e) - 1) * gap) / (m - 1));
  };

  for (let r = 1; r <= maxRows; r++) {
    const rows = splitRows(ranks, Math.min(r, n));
    const plans = rows.map(([s, e]) => {
      let gap = natGap;
      let step = stepFor(s, e, gap);
      if (step < natStep * 0.92) {
        gap = minGap;
        step = stepFor(s, e, gap);
      }
      if (step < minStep * 1.15) gap = 0;
      if (gap === 0) step = stepFor(s, e, 0);
      return { s, e, gap, step };
    });
    if (!plans.every((p) => p.step >= minStep) && r < maxRows && r < n) continue;

    const slots: HandSlot[] = [];
    const rowXs: number[][] = [];
    const rowW: number[] = [];
    plans.forEach((p) => {
      const step = Math.max(p.step, minStep);
      const xs: number[] = [];
      let x = 0;
      for (let i = p.s; i < p.e; i++) {
        if (i > p.s) x += step + (ranks[i] !== ranks[i - 1] ? p.gap : 0);
        xs.push(x);
      }
      rowXs.push(xs);
      rowW.push(x + cw);
    });
    const contentW = Math.max(...rowW);
    const width = Math.max(W, contentW);
    plans.forEach((p, ri) => {
      const off = (width - rowW[ri]) / 2;
      rowXs[ri].forEach((x) => slots.push({ x: Math.round(off + x), y: Math.round(lift + ri * rowOff), row: ri }));
    });
    return { slots, width, height: Math.round(lift + h + (plans.length - 1) * rowOff), rows: plans.length, scroll: contentW > W + 1 };
  }
  /* istanbul ignore next */
  return { slots: [], width: W, height: h + lift, rows: 1, scroll: false };
}
