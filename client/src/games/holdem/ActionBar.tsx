import { useEffect, useRef, useState } from "react";
import type { HoldemAction, LegalActions } from "../../../../shared/holdem/types";
import { useTicker } from "../../lib/hooks";
import { actions } from "../../lib/store";
import { toast } from "../../lib/ui";
import { fmt } from "./format";
import { preMoveOptions, reconcilePreMove, resolvePreMove, samePreMove, type PreMove } from "./preMove";

interface Props {
  legal: LegalActions | null;
  myTurn: boolean;
  /** Current highest bet this street and the pot including all bets. */
  currentBet: number;
  potNow: number;
  bigBlind: number;
  waitingFor: string | null;
  deadline: number | null;
  skew: number;
  /** Changes every turn so local state resets. */
  turnKey: string;
  /** Changes on each new hand or street so pre-moves reset. */
  handKey: string;
  /** Chips behind for the viewer. */
  myStack: number;
  /** Viewer's bet already put in on the current street. */
  myBet: number;
  /** True when the viewer is all-in and has no more decisions this hand. */
  myAllIn: boolean;
}

const round = (v: number, step: number) => Math.round(v / step) * step;

/** Brief visual pause before firing a queued pre-move so the turn transition is readable. */
const PREMOVE_FIRE_MS = 160;

export function ActionBar({
  legal,
  myTurn,
  currentBet,
  bigBlind,
  waitingFor,
  deadline,
  skew,
  turnKey,
  handKey,
  myStack,
  myBet,
  myAllIn,
}: Props) {
  const active = myTurn && !!legal;
  const L = legal;
  const toCall = L?.callAmount ?? 0;
  const toCallNow = Math.max(0, currentBet - myBet);
  const canPreMove = !active && !myAllIn && myStack > 0;
  const step = Math.max(1, bigBlind >= 10 ? 10 : 1);
  const minTo = L?.minRaiseTo ?? 0;
  const maxTo = L?.maxRaiseTo ?? 0;
  const clamp = (v: number) => Math.max(minTo, Math.min(maxTo, v === maxTo ? v : round(v, step) || minTo));
  /** Start from the smallest legal bet; players build up from there with the + chips or by typing. */
  const defaultAmt = () => (L ? minTo : 0);
  /** "+" chips in big-blind multiples, nothing bigger than what's left behind. */
  const slabs = [1, 2, 5, 10, 25, 50, 100]
    .map((k) => k * bigBlind)
    .filter((v) => v <= Math.max(bigBlind, maxTo - minTo))
    .slice(0, 4);

  const [amt, setAmt] = useState(defaultAmt);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmFold, setConfirmFold] = useState(false);
  const [preMove, setPreMove] = useState<PreMove | null>(null);
  const foldTimer = useRef<ReturnType<typeof setTimeout>>();
  const preTimer = useRef<ReturnType<typeof setTimeout>>();
  const firedFor = useRef<string | null>(null);
  const prevHandKey = useRef(handKey);

  // Clear any armed pre-move when a new hand or street starts.
  useEffect(() => {
    if (prevHandKey.current !== handKey) {
      prevHandKey.current = handKey;
      clearTimeout(preTimer.current);
      setPreMove(null);
      firedFor.current = null;
    }
  }, [handKey]);

  // Reset per-turn sizing & confirmation state.
  useEffect(() => {
    setAmt(defaultAmt());
    setTyped(null);
    setConfirmFold(false);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  // Clean up timers on unmount.
  useEffect(() => {
    return () => {
      clearTimeout(foldTimer.current);
      clearTimeout(preTimer.current);
    };
  }, []);

  // Reconcile armed pre-move if the bet changes before our turn arrives.
  useEffect(() => {
    if (!canPreMove || !preMove) return;
    const { next, notice } = reconcilePreMove(preMove, toCallNow, myStack);
    if (!samePreMove(preMove, next)) {
      setPreMove(next);
      if (notice) toast(notice);
    }
  }, [canPreMove, preMove, toCallNow, myStack]);

  // Clear pre-move if player becomes all-in while waiting.
  useEffect(() => {
    if (myAllIn || myStack <= 0) {
      clearTimeout(preTimer.current);
      setPreMove(null);
    }
  }, [myAllIn, myStack]);

  useTicker(active && deadline !== null, 500);
  const secsLeft = deadline ? Math.max(0, Math.ceil((deadline - (Date.now() + skew)) / 1000)) : null;

  const send = async (a: HoldemAction) => {
    clearTimeout(preTimer.current);
    if (busy) return;
    setBusy(true);
    try {
      await actions.game(a);
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  // Cancel any pending auto-send if it's no longer our turn.
  useEffect(() => {
    if (!active) clearTimeout(preTimer.current);
  }, [active]);

  // Fire or safely cancel the armed pre-move as soon as it becomes our turn.
  useEffect(() => {
    if (!active || !L || !preMove) return;
    if (firedFor.current === turnKey) return;
    firedFor.current = turnKey;
    const res = resolvePreMove(preMove, L);
    setPreMove(null);
    if ("cancel" in res) {
      toast(res.cancel);
      return;
    }
    clearTimeout(preTimer.current);
    const pendingKey = turnKey;
    preTimer.current = setTimeout(() => {
      if (firedFor.current !== pendingKey) return;
      setBusy(true);
      actions.game(res.action).catch((e: Error) => {
        toast(e.message);
        setBusy(false);
      });
    }, PREMOVE_FIRE_MS);
    // Intentionally omit cleanup here: setPreMove(null) re-runs this effect immediately.
    // Pending timer is cancelled on !active, handKey change, manual send(), or unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, turnKey, preMove]);

  const togglePreMove = (move: PreMove) => {
    if (!canPreMove) return;
    setPreMove((cur) => (samePreMove(cur, move) ? null : move));
  };

  const fold = () => {
    if (!L) return;
    if (L.canCheck && !confirmFold) {
      setConfirmFold(true);
      clearTimeout(foldTimer.current);
      foldTimer.current = setTimeout(() => setConfirmFold(false), 3500);
      return;
    }
    send({ type: "fold" });
  };
  const call = () => L && send({ type: L.canCheck ? "check" : "call" });
  const raise = () => L?.canRaise && send({ type: L.raiseKind, amount: clamp(amt) });

  // Keyboard: active turn (F fold, C check/call, R bet/raise, arrows adjust); waiting (F/C toggle pre-moves).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], .menu")) return;
      const k = e.key.toLowerCase();
      if (active) {
        if (k === "f") fold();
        else if (k === "c" || k === "k") call();
        else if (k === "r" || k === "b") raise();
        else if ((k === "arrowup" || k === "arrowdown") && L?.canRaise) {
          e.preventDefault();
          setAmt((a) => clamp(a + (k === "arrowup" ? 1 : -1) * bigBlind));
          setTyped(null);
        }
      } else if (canPreMove) {
        const opts = preMoveOptions(toCallNow, myStack, preMove);
        if (k === "f" && opts[0]) togglePreMove(opts[0].move);
        else if ((k === "c" || k === "k") && opts[1]) togglePreMove(opts[1].move);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const isAllIn = amt >= maxTo;
  const raiseVerb = isAllIn ? "All-in" : L?.raiseKind === "bet" ? "Bet" : "Raise to";
  const callLabel = !L || L.canCheck ? "Check" : toCall >= myStack ? `All-in ${fmt(toCall)}` : `Call ${fmt(toCall)}`;
  const set = (v: number) => {
    setAmt(clamp(v));
    setTyped(null);
  };
  const canAdjust = active && !!L?.canRaise;
  const bump = step * Math.max(1, Math.round(bigBlind / step));
  const preOpts = canPreMove ? preMoveOptions(toCallNow, myStack, preMove) : [];

  return (
    <div className={"actions" + (active ? " my-turn" : canPreMove ? " premove-mode" : " idle")} aria-label={active ? "Your actions" : "Pre-move options"}>
      {!active && (
        <div className="waiting-msg">
          <span>
            {waitingFor ? (
              <>
                Waiting for <b>{waitingFor}</b>
                <span className="waiting-dots"><i /><i /><i /></span>
              </>
            ) : (
              "Hand in progress"
            )}
          </span>
          {canPreMove && (
            <span className={"premove-hint" + (preMove ? " is-armed" : "")}>
              {preMove ? "Pre-move set" : "Pick next move"}
            </span>
          )}
        </div>
      )}
      {active && (
        <div className="turn-line">
          <span className="your-turn">Your turn</span>
          {secsLeft !== null && <span className={"secs" + (secsLeft <= 8 ? " low" : "")}>{secsLeft}s</span>}
        </div>
      )}
      <div className="sizing" style={{ visibility: canAdjust ? "visible" : "hidden" }}>
        <div className="amt-box">
          <button type="button" className="step" onClick={() => set(amt - bump)} disabled={!canAdjust || amt <= minTo} aria-label={`Lower by ${fmt(bigBlind)}`}>
            −
          </button>
          <label className="amt-field">
            <span>{L?.raiseKind === "bet" ? "Bet" : "Raise to"}</span>
            <input
              className="amt"
              inputMode="numeric"
              value={typed ?? fmt(amt)}
              onFocus={(e) => {
                setTyped(String(amt));
                requestAnimationFrame(() => e.target.select());
              }}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))}
              onBlur={() => {
                if (typed !== null) setAmt(clamp(Number(typed) || minTo));
                setTyped(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") {
                  setTyped(null);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label="Bet amount"
              disabled={!canAdjust}
            />
          </label>
          <button type="button" className="step" onClick={() => set(amt + bump)} disabled={!canAdjust || amt >= maxTo} aria-label={`Raise by ${fmt(bigBlind)}`}>
            +
          </button>
        </div>
        <div className="slabs">
          <button type="button" className={"preset" + (amt === minTo ? " is-on" : "")} onClick={() => set(minTo)} disabled={!canAdjust}>
            Min
          </button>
          {slabs.map((v) => (
            <button key={v} type="button" className="preset" onClick={() => set(amt + v)} disabled={!canAdjust || amt >= maxTo}>
              +{fmt(v)}
            </button>
          ))}
          <button type="button" className={"preset allin" + (amt >= maxTo ? " is-on" : "")} onClick={() => set(maxTo)} disabled={!canAdjust}>
            All-in
          </button>
        </div>
      </div>
      {canPreMove ? (
        <div className={"premove-row" + (preOpts.length === 2 ? " two" : "")} role="group" aria-label="Pre-moves">
          {preOpts.map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={o.active}
              className={`act premove tone-${o.tone}${o.active ? " is-on" : ""}`}
              onClick={() => togglePreMove(o.move)}
            >
              <span className="pm-txt">
                <span>{o.label}</span>
                {o.sub && <small>{o.sub}</small>}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="act-row">
          <button className={"act fold" + (confirmFold ? " is-confirming" : "")} onClick={fold} disabled={!active || busy}>
            <kbd>F</kbd>
            {confirmFold ? <>Fold anyway?<small>Checking is free</small></> : "Fold"}
          </button>
          <button className="act call" onClick={call} disabled={!active || busy}>
            <kbd>C</kbd>
            {callLabel}
          </button>
          <button className="act raise" onClick={raise} disabled={!active || busy || !L?.canRaise}>
            <kbd>R</kbd>
            {L?.canRaise ? `${raiseVerb} ${fmt(amt)}` : L?.raiseKind === "bet" ? "Bet" : "Raise"}
          </button>
        </div>
      )}
    </div>
  );
}
