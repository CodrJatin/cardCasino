import type { CSSProperties, KeyboardEvent, MouseEvent } from "react";
import { RANK_WORD, SUIT_NAME, isJoker, isRed, rankLabel, rankOf, suitOf, type Card as CardCode } from "../../../shared/cards";
import { ensureArt, ensureDeck } from "./deck/sheet";
import { STAR_PATH, SUIT_PATH } from "./deck/suits";

/** Inline suit (or joker star) glyph in currentColor; shapes come from deck/suits.ts. */
function Glyph({ s, className }: { s: string; className?: string }) {
  const d = s === "x" ? STAR_PATH : SUIT_PATH[s as keyof typeof SUIT_PATH];
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

interface Props {
  code?: CardCode | string | null;
  /** Show the back (flipped). With a code, flipping later animates the reveal. */
  down?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Lifted with a gold outline (cards picked to play). */
  selected?: boolean;
  /** Can be clicked: hover lift + pointer. Implied by onClick unless `disabled`. */
  playable?: boolean;
  /** Muted, not clickable. */
  disabled?: boolean;
  title?: string;
  onClick?: (e: MouseEvent<HTMLDivElement>) => void;
}

function describe(code: string) {
  if (code === "XR") return "Red joker";
  if (code === "XB") return "Black joker";
  const c = code as CardCode;
  return `${RANK_WORD[rankOf(c)]} of ${SUIT_NAME[suitOf(c)]}`;
}

/**
 * Playing card with a 3D flip between face and back. `code` null/undefined = always a back.
 * Size comes from `--card-w` (height = 1.4 × width); state classes: win, dim, key, selected, playable, disabled.
 */
export function Card({ code, down, className = "", style, selected, playable, disabled, title, onClick }: Props) {
  const clickable = !!onClick && !disabled;
  const interactive = {
    onClick: clickable ? onClick : undefined,
    role: clickable ? "button" : "img",
    tabIndex: clickable ? 0 : undefined,
    "aria-pressed": clickable && selected !== undefined ? selected : undefined,
    "aria-disabled": disabled || undefined,
    onKeyDown: clickable
      ? (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            (e.currentTarget as HTMLDivElement).click();
          }
        }
      : undefined,
    title,
  };
  const states = [selected && "selected", (playable || clickable) && !disabled && "playable", disabled && "disabled"];

  if (!code) {
    ensureDeck();
    const cls = ["card", "down", ...states, className].filter(Boolean).join(" ");
    return (
      <div className={cls} style={style} aria-label="Face-down card" {...interactive}>
        <div className="face" />
        <div className="back">
          <i className="bk" />
        </div>
      </div>
    );
  }

  ensureArt(code);
  const joker = isJoker(code);
  const c = code as CardCode;
  const r = joker ? null : rankOf(c);
  const s = joker ? "x" : suitOf(c);
  const kind = joker ? "joker" : r === "A" ? "ace" : r === "J" || r === "Q" || r === "K" ? "court" : "pips";
  const cls = ["card", isRed(c) && "red", down && "down", kind, ...states, className].filter(Boolean).join(" ");

  const index = (pos: string) => (
    <div className={`ix ${pos}`} aria-hidden="true">
      {joker ? (
        <span className="jk">Joker</span>
      ) : (
        <span className={r === "T" ? "r ten" : "r"}>{rankLabel(r!)}</span>
      )}
      <Glyph s={s} className="s" />
    </div>
  );

  return (
    <div
      className={cls}
      style={style}
      data-art={code}
      data-suit={joker ? undefined : s}
      aria-label={down ? "Face-down card" : describe(code)}
      {...interactive}
    >
      <div className="face">
        <i className="art" />
        {index("tl")}
        {index("br")}
      </div>
      <div className="back">
        <i className="bk" />
      </div>
    </div>
  );
}

/** Inline text-sized card, for logs and lists: rank + suit glyph (a star for jokers). */
export function MiniCard({ code, dim }: { code: string; dim?: boolean }) {
  const joker = isJoker(code);
  const c = code as CardCode;
  const label = describe(code);
  const cls = `mini-card${isRed(c) ? " red" : ""}${dim ? " dim" : ""}${joker ? " joker" : ""}`;
  return (
    <span className={cls} role="img" aria-label={label} title={label}>
      {joker ? (
        <>
          <b>JKR</b>
          <Glyph s="x" />
        </>
      ) : (
        <>
          <b>{rankLabel(rankOf(c))}</b>
          <Glyph s={suitOf(c)} />
        </>
      )}
    </span>
  );
}
