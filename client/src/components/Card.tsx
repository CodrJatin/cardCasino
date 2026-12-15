import type { CSSProperties } from "react";
import { RANK_WORD, SUIT_NAME, SUIT_SYMBOL, isRed, rankLabel, rankOf, suitOf, type Card as CardCode } from "../../../shared/cards";
import { FACE_ART } from "./faces";

const SuitSvg = ({ s }: { s: string }) => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <use href={`#s-${s}`} />
  </svg>
);

interface Props {
  code?: CardCode | string | null;
  /** Show the back (flipped). With a code, flipping later animates the reveal. */
  down?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Playing card with a 3D flip between face and back. `code` null/undefined = always a back. */
export function Card({ code, down, className = "", style }: Props) {
  if (!code) {
    return (
      <div className={`card down ${className}`} style={style} aria-label="Face-down card">
        <div className="face" />
        <div className="back" />
      </div>
    );
  }
  const c = code as CardCode;
  const r = rankOf(c);
  const s = suitOf(c);
  const label = rankLabel(r);
  const court = r === "J" || r === "Q" || r === "K";
  const cls = ["card", isRed(c) && "red", down && "down", court && "has-court", r === "A" && "ace", className].filter(Boolean).join(" ");
  return (
    <div className={cls} style={style} data-code={c} aria-label={down ? "Face-down card" : `${RANK_WORD[r]} of ${SUIT_NAME[s]}`}>
      <div className="face">
        <div className="idx">
          {label}
          <SuitSvg s={s} />
        </div>
        <div className="pip">
          <SuitSvg s={s} />
        </div>
        {court && <div className="court" dangerouslySetInnerHTML={{ __html: FACE_ART[r] }} />}
        {r === "A" && (
          <div className="ace-art">
            <span className="ring" />
            <SuitSvg s={s} />
          </div>
        )}
        <div className="idx br">
          {label}
          <SuitSvg s={s} />
        </div>
      </div>
      <div className="back" />
    </div>
  );
}

/** Inline text-sized card, for logs and lists. */
export function MiniCard({ code, dim }: { code: string; dim?: boolean }) {
  const c = code as CardCode;
  return (
    <span className={`mini-card${isRed(c) ? " red" : ""}${dim ? " dim" : ""}`}>
      {rankLabel(rankOf(c))}
      {SUIT_SYMBOL[suitOf(c)]}
    </span>
  );
}
