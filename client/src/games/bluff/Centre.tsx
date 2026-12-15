import { forwardRef, useEffect, useState, type CSSProperties } from "react";
import { rankOf, type Card as CardCode, type Rank } from "../../../../shared/cards";
import { Card } from "../../components/Card";
import { sfx } from "../../lib/sound";
import { cardsWord, countOf, rankGlyph, rankName } from "./format";

type Plays = { playerId: string; count: number }[];

/** Deterministic jitter so the pile looks tossed but doesn't reshuffle on every render. */
function jitter(seed: number) {
  const f = (k: number) => {
    const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x) - 0.5;
  };
  return { r: f(1) * 50, x: f(2) * 34, y: f(3) * 20 };
}

/** The centre pile: one small cluster of backs per play, newest on top. */
export const Pile = forwardRef<HTMLDivElement, { plays: Plays; gameNo: number; live: boolean; className?: string }>(function Pile(
  { plays, gameNo, live, className = "" },
  ref,
) {
  const shown = plays.slice(-7);
  const hidden = plays.length - shown.length;
  return (
    <div className={"bf-pile " + (plays.length ? "" : "empty ") + className} ref={ref} aria-hidden="true">
      {hidden > 0 &&
        [0, 1, 2].map((k) => (
          <div key={`base-${k}`} className="bf-play base" style={{ ["--r" as string]: `${(k - 1) * 14}deg`, ["--x" as string]: `${(k - 1) * 4}px`, ["--y" as string]: `${4 - k * 2}px` } as CSSProperties}>
            <span className="bf-pc" style={{ ["--k" as string]: 0 } as CSSProperties}><Card code={null} /></span>
          </div>
        ))}
      {shown.map((p, j) => {
        const idx = hidden + j;
        const a = jitter(gameNo * 97 + idx);
        const top = idx === plays.length - 1;
        return (
          <div
            key={idx}
            className={"bf-play" + (top ? " top" : "") + (top && live ? " live" : "")}
            style={{ ["--r" as string]: `${a.r}deg`, ["--x" as string]: `${a.x}px`, ["--y" as string]: `${a.y}px` } as CSSProperties}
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
          const a = jitter(k + 3);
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
        <span className="stamp">{m.truthful ? "True" : "Lie!"}</span>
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
export function BurnMoment({ plays, gameNo, count, leader, onDone }: { plays: Plays; gameNo: number; count: number; leader: string; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="bf-burn" role="status">
      <Pile plays={plays} gameNo={gameNo} live={false} className="burning" />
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
