import { forwardRef, useEffect, useState, type CSSProperties } from "react";
import { rankOf, type Card as CardCode, type Rank } from "../../../../shared/cards";
import { Card } from "../../components/Card";
import { sfx } from "../../lib/sound";
import { cardsWord, countOf, rankGlyph, rankName } from "./format";

type Plays = { playerId: string; count: number }[];
export type Pt = { x: number; y: number };
export type PileSeat = { pos: Pt; isMe?: boolean };
export interface PileOptions {
  infoSize?: { w: number; h: number };
  count?: number;
  isMe?: boolean;
  seats?: PileSeat[];
}

type Box = { l: number; r: number; t: number; b: number };

const PILE_SPREAD = 0.54;
const PILE_CAP = 8;

/** Deterministic jitter so the pile looks tossed but doesn't reshuffle on every render. */
export function pileJitter(seed: number) {
  const f = (k: number) => {
    const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x) - 0.5;
  };
  return { r: f(1) * 50, x: f(2) * 34, y: f(3) * 20 };
}

/** Cluster card width in px, matching `.bf-centre` `--card-w` in bluff.css. */
export function clusterCardWidth(size: { w: number; h: number }): number {
  const portrait = size.w <= size.h;
  return portrait
    ? Math.max(19, Math.min(28, size.w * 0.056))
    : Math.max(24, Math.min(44, size.h * 0.072));
}

function hitsBox(x: number, y: number, hw: number, hh: number, b: Box): boolean {
  return x + hw > b.l && x - hw < b.r && y + hh > b.t && y - hh < b.b;
}

function overlapArea(x: number, y: number, hw: number, hh: number, b: Box): number {
  const ox = Math.max(0, Math.min(x + hw, b.r) - Math.max(x - hw, b.l));
  const oy = Math.max(0, Math.min(y + hh, b.b) - Math.max(y - hh, b.t));
  return ox * oy;
}

function boxDistance(x: number, y: number, hw: number, hh: number, b: Box): number {
  const dx = Math.max(0, b.l - (x + hw), x - hw - b.r);
  const dy = Math.max(0, b.t - (y + hh), y - hh - b.b);
  return Math.hypot(dx, dy);
}

function pushOutAlongRay(x: number, y: number, ux: number, uy: number, b: Box, hw: number, hh: number): Pt {
  if (!hitsBox(x, y, hw, hh, b)) return { x, y };
  const tx = ux > 1e-6 ? (b.r + hw + 0.5 - x) / ux : ux < -1e-6 ? (b.l - hw - 0.5 - x) / ux : Infinity;
  const ty = uy > 1e-6 ? (b.b + hh + 0.5 - y) / uy : uy < -1e-6 ? (b.t - hh - 0.5 - y) / uy : Infinity;
  const t = Math.min(Math.max(0, tx), Math.max(0, ty));
  return Number.isFinite(t) ? { x: x + ux * t, y: y + uy * t } : { x, y };
}

function seatObstacles(seat: Pt, isMe: boolean, W: number, H: number, portrait: boolean) {
  const sx = ((seat.x - 50) / 100) * W;
  const sy = ((seat.y - 50) / 100) * H;
  const podHW = portrait ? 37 : 72;
  const podHH = portrait ? 34 : 26;
  const pod: Box = { l: sx - podHW, r: sx + podHW, t: sy - podHH, b: sy + podHH };
  if (isMe) return { sx, sy, podHW, podHH, boxes: [pod] };
  const fanW = portrait ? 24 : 30;
  const fanH = portrait ? 28 : 34;
  const fanTop = portrait ? 14 : 22;
  const fanSide = portrait ? 12 : 4;
  const fan: Box = sx < 0
    ? { l: pod.l - fanSide, r: pod.l - fanSide + fanW, t: pod.t - fanTop, b: pod.t - fanTop + fanH }
    : { l: pod.r + fanSide - fanW, r: pod.r + fanSide, t: pod.t - fanTop, b: pod.t - fanTop + fanH };
  return { sx, sy, podHW, podHH, boxes: [pod, fan] };
}

function bubbleObstacle(seat: Pt, sx: number, sy: number, podHW: number, podHH: number, portrait: boolean): Box {
  if (seat.y > 85) {
    const bhw = portrait ? 33 : 38;
    const bh = portrait ? 25 : 27;
    const gap = portrait ? 9 : 12;
    return { l: sx - bhw - 4, r: sx + bhw + 4, t: sy - podHH - gap - bh - 4, b: sy - podHH - gap + 4 };
  }
  if (seat.y < 16) {
    const bhw = portrait ? 33 : 38;
    const bh = portrait ? 25 : 27;
    const gap = portrait ? 6 : 8;
    return { l: sx - bhw - 4, r: sx + bhw + 4, t: sy + podHH + gap - 4, b: sy + podHH + gap + bh + 4 };
  }
  const bw = portrait ? 58 : 70;
  const bhh = portrait ? 13 : 14;
  const gap = portrait ? 6 : 8;
  return seat.x < 50
    ? { l: sx + podHW + gap - 4, r: sx + podHW + gap + bw + 4, t: sy - bhh - 4, b: sy + bhh + 4 }
    : { l: sx - podHW - gap - bw - 4, r: sx - podHW - gap + 4, t: sy - bhh - 4, b: sy + bhh + 4 };
}

function pileClusterBase(seat: Pt, gameNo: number, idx: number, size: { w: number; h: number }, opts?: PileOptions) {
  const W = Math.max(size.w, 1);
  const H = Math.max(size.h, 1);
  const portrait = W <= H;
  const cardW = clusterCardWidth({ w: W, h: H });
  const j = pileJitter(gameNo * 97 + idx);
  const jScale = cardW / 32;
  const n = Math.min(Math.max(opts?.count ?? 2, 1), 4);
  const rad = (j.r * Math.PI) / 180;
  const w0 = cardW + (n - 1) * 3;
  const h0 = cardW * 1.4 + (n - 1) * 2;
  const chw = 0.5 * (w0 * Math.abs(Math.cos(rad)) + h0 * Math.abs(Math.sin(rad))) + 2;
  const chh = 0.5 * (w0 * Math.abs(Math.sin(rad)) + h0 * Math.abs(Math.cos(rad))) + 2;

  // Protected centre-info zone (with floor covering the last-play chip even before first play settles).
  const infoW = Math.max(opts?.infoSize?.w ?? 0, portrait ? 116 : 128);
  const infoH = Math.max(opts?.infoSize?.h ?? 0, portrait ? 144 : Math.max(148, H * 0.36));
  const infoPad = portrait ? 5 : 7;
  const infoBox: Box = {
    l: -(infoW / 2 + infoPad),
    r: infoW / 2 + infoPad,
    t: -(infoH / 2 + infoPad),
    b: infoH / 2 + infoPad,
  };

  const isMe = opts?.isMe ?? seat.y > 85;
  const own = seatObstacles(seat, isMe, W, H, portrait);
  const bubBox = bubbleObstacle(seat, own.sx, own.sy, own.podHW, own.podHH, portrait);
  const otherBoxes = (opts?.seats ?? [])
    .filter((s) => Math.abs(s.pos.x - seat.x) > 0.5 || Math.abs(s.pos.y - seat.y) > 0.5)
    .flatMap((s) => seatObstacles(s.pos, !!s.isMe, W, H, portrait).boxes);

  const dist = Math.hypot(own.sx, own.sy) || 1;
  const ux = own.sx / dist;
  const uy = own.sy / dist;
  const ix = own.sx * PILE_SPREAD + j.x * jScale;
  const iy = own.sy * PILE_SPREAD + j.y * jScale;
  const p1 = pushOutAlongRay(ix, iy, ux, uy, infoBox, chw, chh);
  const maxX = Math.max(1, W / 2 - chw - 6);
  const maxY = Math.max(1, H / 2 - chh - 6);

  const sameSector = (x: number, y: number) => {
    const cd = Math.hypot(x, y) || 1;
    if ((x * ux + y * uy) / cd < 0.85) return false;
    if (Math.abs(own.sx) > 20 && x * own.sx <= 0) return false;
    if (Math.abs(own.sy) > 20 && y * own.sy <= 0) return false;
    return true;
  };
  const minOwnDist = (x: number, y: number) => Math.min(...own.boxes.map((b) => boxDistance(x, y, chw, chh, b)));
  const isHardOk = (x: number, y: number) =>
    Math.abs(x) <= maxX &&
    Math.abs(y) <= maxY &&
    Math.hypot(x, y) <= dist * 0.78 &&
    sameSector(x, y) &&
    !hitsBox(x, y, chw, chh, infoBox) &&
    !hitsBox(x, y, chw, chh, bubBox) &&
    own.boxes.every((b) => !hitsBox(x, y, chw, chh, b)) &&
    otherBoxes.every((b) => !hitsBox(x, y, chw, chh, b));

  let best = p1;
  if (!isHardOk(p1.x, p1.y) || minOwnDist(p1.x, p1.y) < cardW * 0.85) {
    const cands: Pt[] = [p1];
    for (let dx = -96; dx <= 96; dx += 6) {
      for (let dy = -96; dy <= 96; dy += 6) {
        cands.push({ x: p1.x + dx, y: p1.y + dy });
      }
    }
    const xs = [p1.x, ix, bubBox.l - chw - 0.5, bubBox.r + chw + 0.5, infoBox.l - chw - 0.5, infoBox.r + chw + 0.5];
    const ys = [p1.y, iy, bubBox.t - chh - 0.5, bubBox.b + chh + 0.5, infoBox.t - chh - 0.5, infoBox.b + chh + 0.5];
    for (const op of otherBoxes) {
      xs.push(op.l - chw - 0.5, op.r + chw + 0.5);
      ys.push(op.t - chh - 0.5, op.b + chh + 0.5);
    }
    for (const bx of xs) {
      for (const by of ys) cands.push({ x: bx, y: by });
    }
    let bestScore = Infinity;
    for (const c of cands) {
      if (!isHardOk(c.x, c.y)) continue;
      const deficit = Math.max(0, cardW - minOwnDist(c.x, c.y));
      const cd = Math.hypot(c.x, c.y) || 1;
      const angDrift = (1 - (c.x * ux + c.y * uy) / cd) * 120;
      const sideBias = j.x >= 0 ? (c.x < p1.x ? 4 : 0) : (c.x > p1.x ? 4 : 0);
      const score = deficit * 4 + Math.hypot(c.x - p1.x, c.y - p1.y) + angDrift + sideBias;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (bestScore === Infinity) {
      for (const c of cands) {
        if (Math.abs(c.x) > maxX || Math.abs(c.y) > maxY || !sameSector(c.x, c.y) || hitsBox(c.x, c.y, chw, chh, infoBox)) continue;
        const ov =
          overlapArea(c.x, c.y, chw, chh, bubBox) +
          own.boxes.reduce((s, b) => s + overlapArea(c.x, c.y, chw, chh, b), 0) +
          otherBoxes.reduce((s, b) => s + overlapArea(c.x, c.y, chw, chh, b), 0);
        const cd = Math.hypot(c.x, c.y) || 1;
        const angDrift = (1 - (c.x * ux + c.y * uy) / cd) * 180;
        const score = ov * 100 + Math.hypot(c.x - p1.x, c.y - p1.y) + angDrift;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }
  }

  return {
    bx: 50 + (best.x / W) * 100,
    by: 50 + (best.y / H) * 100,
    r: j.r,
  };
}

/** Exact landing point (in % of the table box) for a play cluster at `idx`. */
export function pileClusterTarget(seat: Pt, gameNo: number, idx: number, size: { w: number; h: number }, opts?: PileOptions): Pt {
  const c = pileClusterBase(seat, gameNo, idx, size, opts);
  return { x: c.bx, y: c.by };
}

/** The centre pile: clusters spread from the centre toward each player's seat, newest raised on top. */
export const Pile = forwardRef<
  HTMLDivElement,
  {
    plays: Plays;
    gameNo: number;
    live: boolean;
    posOf: (id: string) => Pt;
    size?: { w: number; h: number };
    infoSize?: { w: number; h: number };
    meId?: string;
    seats?: PileSeat[];
    className?: string;
  }
>(function Pile({ plays, gameNo, live, posOf, size = { w: 900, h: 470 }, infoSize, meId, seats, className = "" }, ref) {
  const shown = plays.slice(-PILE_CAP);
  const hidden = plays.length - shown.length;
  return (
    <div className={"bf-pile " + (plays.length ? "" : "empty ") + className} ref={ref} aria-hidden="true">
      {hidden > 0 &&
        [0, 1, 2].map((k) => (
          <div
            key={`base-${k}`}
            className="bf-play base"
            style={{ left: "50%", top: "50%", ["--r" as string]: `${(k - 1) * 14}deg`, ["--x" as string]: `${(k - 1) * 4}px`, ["--y" as string]: `${4 - k * 2}px` } as CSSProperties}
          >
            <span className="bf-pc" style={{ ["--k" as string]: 0 } as CSSProperties}><Card code={null} /></span>
          </div>
        ))}
      {shown.map((p, j) => {
        const idx = hidden + j;
        const age = shown.length - 1 - j;
        const c = pileClusterBase(posOf(p.playerId), gameNo, idx, size, {
          infoSize,
          count: p.count,
          isMe: meId ? p.playerId === meId : undefined,
          seats,
        });
        const top = age === 0;
        const scale = top ? 1 : Math.max(0.72, 1 - age * 0.04);
        const dim = top ? 1 : Math.max(0.46, 0.9 - (age - 1) * 0.073);
        const fade = age <= 2 ? 1 : Math.max(0.58, 1 - (age - 2) * 0.084);
        return (
          <div
            key={idx}
            className={"bf-play" + (top ? " top" : "") + (top && live ? " live" : "")}
            style={
              {
                left: `${c.bx}%`,
                top: `${c.by}%`,
                zIndex: idx + 1,
                ["--r" as string]: `${c.r}deg`,
                ["--s" as string]: scale,
                ["--dim" as string]: dim,
                ["--o" as string]: fade,
              } as CSSProperties
            }
          >
            {Array.from({ length: Math.min(p.count, 4) }, (_, k) => (
              <span key={k} className="bf-pc" style={{ ["--k" as string]: k } as CSSProperties}><Card code={null} /></span>
            ))}
          </div>
        );
      })}
    </div>
  );
});

/** The claim plaque: what rank this round is about. */
export function Claim({ rank, eyebrow, sub, dealing }: { rank: Rank | null; eyebrow: string; sub: string; dealing?: boolean }) {
  return (
    <div className={"bf-claim" + (rank ? "" : " open") + (dealing ? " dealing" : "")} key={rank ?? (dealing ? "deal" : "open")}>
      <span className="eyebrow">{eyebrow}</span>
      <div className="glyph" aria-hidden="true">{rank ? rankGlyph(rank) : dealing ? "" : "?"}</div>
      <b className="word">{rank ? rankName(rank) : dealing ? "Dealing" : "Any rank"}</b>
      <span className="sub">{sub}</span>
    </div>
  );
}

export interface RevealMomentData {
  key: string;
  callerId: string;
  playerId: string;
  cards: CardCode[];
  rank: Rank;
  truthful: boolean;
  pickedUpBy: string;
  count: number;
}

/**
 * A bluff call, played out: the called cards flip face up, the verdict lands, then the whole
 * pile sweeps to whoever picks it up. Runs on its own clock so it stays readable even if the
 * next player moves straight away.
 */
export function RevealMoment({ m, to, nameOf, meId, onDone }: { m: RevealMomentData; to: { x: number; y: number }; nameOf: (id: string) => string; meId: string; onDone: () => void }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
    const t = [
      setTimeout(() => {
        setStep(1);
        m.cards.forEach((_, i) => sfx.card(i * 0.09));
      }, 420),
      setTimeout(() => setStep(2), 1150),
      setTimeout(() => setStep(3), 3100),
      setTimeout(onDone, 3800),
    ];
    return () => t.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.key]);

  const rest = Math.min(Math.max(0, m.count - m.cards.length), 8);
  const liar = m.playerId === meId ? "You" : nameOf(m.playerId);
  const picker = m.pickedUpBy === meId ? "You pick" : `${nameOf(m.pickedUpBy)} picks`;
  return (
    <div
      className={`bf-reveal step-${step} ${m.truthful ? "true" : "lie"}`}
      style={{ ["--sx" as string]: to.x + "px", ["--sy" as string]: to.y + "px" } as CSSProperties}
      role="status"
      aria-live="assertive"
    >
      <div className="bf-reveal-main">
      <div className="bf-reveal-cards">
        {Array.from({ length: rest }, (_, k) => {
          const a = pileJitter(k + 3);
          return (
            <span key={`r${k}`} className="bf-rest" style={{ ["--r" as string]: `${a.r}deg`, ["--x" as string]: `${a.x * 2}px`, ["--y" as string]: `${a.y}px` } as CSSProperties}>
              <Card code={null} />
            </span>
          );
        })}
        {m.cards.map((c, i) => {
          const match = rankOf(c) === m.rank;
          const mark = step >= 2 ? (m.truthful ? " right" : match ? "" : " wrong") : "";
          return (
            <span key={i} className={"bf-rv" + mark} style={{ ["--i" as string]: i, ["--n" as string]: m.cards.length } as CSSProperties}>
              <Card code={c} down={step < 1} className={step >= 2 && m.truthful ? "win" : ""} />
            </span>
          );
        })}
      </div>
      <div className="bf-verdict" aria-hidden={step < 2}>
        <span className="stamp">{m.truthful ? "Honest" : "Bluff!"}</span>
      </div>
      </div>
      <p className="bf-reveal-cap">
        <span>{liar} claimed {countOf(m.cards.length, m.rank)}</span>
        <b>{picker} up {cardsWord(m.count)}</b>
      </p>
    </div>
  );
}

/** Everyone passed: the pile slides off the felt. */
export function BurnMoment({
  plays,
  gameNo,
  count,
  leader,
  posOf,
  size,
  infoSize,
  meId,
  seats,
  onDone,
}: {
  plays: Plays;
  gameNo: number;
  count: number;
  leader: string;
  posOf: (id: string) => Pt;
  size?: { w: number; h: number };
  infoSize?: { w: number; h: number };
  meId?: string;
  seats?: PileSeat[];
  onDone: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onDone, 2300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="bf-burn" role="status">
      <Pile plays={plays} gameNo={gameNo} live={false} posOf={posOf} size={size} infoSize={infoSize} meId={meId} seats={seats} className="burning" />
      <p className="bf-burn-cap">
        <b>Everyone passed</b>
        <span>{cardsWord(count)} set aside · {leader}</span>
      </p>
    </div>
  );
}

/** Game over: the winner's moment in the middle of the felt. */
export function WinBurst({ name, me, gameNo }: { name: string; me: boolean; gameNo: number }) {
  return (
    <div className={"bf-win" + (me ? " me" : "")} role="status">
      <div className="rays" aria-hidden="true">
        <i /><i /><i />
      </div>
      <span className="eyebrow">Game #{gameNo}</span>
      <b>{me ? "You win!" : `${name} wins`}</b>
      <span className="sub">{me ? "Your hand is empty. Nicely played." : "Their hand is empty."}</span>
    </div>
  );
}
