import { useMemo } from "react";
import { evaluate } from "../../../shared/evaluator";
import type { HoldemView } from "../../../shared/holdem/types";
import type { Card as CardCode } from "../../../shared/cards";
import { GLOSSARY, HAND_RANKS } from "../games/holdem/ranks";
import { useStore } from "../lib/store";
import { closeModal, useUI } from "../lib/ui";
import { Card } from "./Card";
import { Icon } from "./Icons";

/** "Which hands win" — reference sheet; highlights the viewer's current hand when at a table. */
export function RankingsModal() {
  const open = useUI((s) => s.modal === "ranks");
  const game = useStore((s) => s.game) as HoldemView | null;
  const myCat = useMemo(() => {
    const h = game?.hand;
    const cards = h?.you?.cards;
    if (!h || !cards || h.players.find((p) => p.id === h.you?.id)?.folded) return -1;
    return evaluate([...cards, ...h.board] as CardCode[]).category;
  }, [game]);
  if (!open) return null;
  return (
    <div className="overlay is-on" role="dialog" aria-modal="true" aria-label="Poker hand rankings" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="modal">
        <div className="modal-head">
          <div>
            <span className="eyebrow">Learn</span>
            <h2>Which hands win</h2>
            <p>Make the best five-card hand from your 2 cards plus the 5 shared cards. A hand higher on this list always wins. Suits never break ties.</p>
          </div>
          <button className="icon-btn" onClick={closeModal} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="ranks-grid">
          {HAND_RANKS.map((r, i) => ({ ...r, i }))
            .reverse()
            .map((r) => (
              <div key={r.name} className={"rank-card" + (r.i === myCat ? " is-me" : "")}>
                <span className="n">{10 - r.i}</span>
                <b>{r.name}</b>
                <p>{r.blurb}</p>
                <div className="ex">
                  {r.ex.map((c, j) => (
                    <Card key={c} code={c} className={j >= r.used ? "dim" : ""} />
                  ))}
                </div>
              </div>
            ))}
        </div>
        <div className="glossary">
          {GLOSSARY.map((g) => (
            <div key={g.term}>
              <b>{g.term}</b>
              {g.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
