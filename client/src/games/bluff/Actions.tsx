import type { Rank } from "../../../../shared/cards";
import { RANKS } from "../../../../shared/cards";
import type { BluffView } from "../../../../shared/bluff/types";
import { asClaim, countOf, rankGlyph, rankName } from "./format";

interface Props {
  view: BluffView;
  you: NonNullable<BluffView["you"]>;
  picked: number;
  claimRank: Rank | null;
  onRank: (r: Rank) => void;
  busy: boolean;
  nameOf: (id: string) => string;
  turnName: string | null;
  onPlay: () => void;
  onPass: () => void;
  onCall: () => void;
}

/** Your moves: lead (rank + play), follow (pass / call bluff / play), or a quiet waiting bar. */
export function Actions({ view, you, picked, claimRank, onRank, busy, nameOf, turnName, onPlay, onPass, onCall }: Props) {
  const myTurn = view.phase === "playing" && view.turnId === you.id;
  const max = you.maxCards;

  if (!myTurn) {
    return (
      <div className="bf-actions waiting" role="status">
        <span className="pulse" />
        <span>
          {view.phase === "dealing" ? (
            "Dealing…"
          ) : turnName ? (
            <>
              Waiting for <b>{turnName}</b>
            </>
          ) : (
            "Waiting…"
          )}
          {picked > 0 && view.phase !== "dealing" && <em> · {picked} picked, ready for your turn</em>}
        </span>
      </div>
    );
  }

  if (you.mustLead) {
    const ready = picked > 0 && !!claimRank;
    const label = !picked ? `Pick 1–${max} cards` : !claimRank ? "Choose a rank" : `Play ${picked} ${asClaim(picked, claimRank)}`;
    return (
      <div className="bf-actions lead">
        <div className={"bf-ranks" + (picked && !claimRank ? " ask" : "")} role="radiogroup" aria-label="Rank you're claiming">
          {RANKS.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={claimRank === r} aria-label={rankName(r)} className={claimRank === r ? "is-on" : ""} onClick={() => onRank(r)}>
              {rankGlyph(r)}
            </button>
          ))}
        </div>
        <button className="act bf-play-btn" disabled={!ready || busy} onClick={onPlay}>
          {label}
          <small>{ready ? "face down" : !picked ? "then say what they are" : "tap the rank you're claiming"}</small>
          <kbd>Enter</kbd>
        </button>
      </div>
    );
  }

  const claim = view.claim as Rank;
  const last = view.lastPlay;
  const lastBy = last ? nameOf(last.playerId) : null;
  const pending = !!last && (view.players.find((p) => p.id === last.playerId)?.count ?? 1) === 0;
  return (
    <div className="bf-actions follow">
      <button className="act bf-pass" disabled={!you.canPass || busy} onClick={onPass}>
        Pass
        <small>{pending ? `${lastBy} wins` : "play nothing"}</small>
        <kbd>P</kbd>
      </button>
      <button className={"act bf-call" + (pending ? " urgent" : "")} disabled={!you.canCall || busy} onClick={onCall}>
        Call bluff
        <small>{last && you.canCall ? `${lastBy}'s ${countOf(last.count, last.rank)}` : "nothing to call"}</small>
        <kbd>B</kbd>
      </button>
      <button className="act bf-play-btn" disabled={!you.canPlay || !picked || busy} onClick={onPlay}>
        {picked ? `Play ${picked}` : "Play"}
        <small>{picked ? asClaim(picked, claim) : `pick 1–${max} cards`}</small>
        <kbd>Enter</kbd>
      </button>
    </div>
  );
}
