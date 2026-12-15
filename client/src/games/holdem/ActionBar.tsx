import { useEffect, useRef, useState } from "react";
import type { HoldemAction, LegalActions } from "../../../../shared/holdem/types";
import { useTicker } from "../../lib/hooks";
import { actions } from "../../lib/store";
import { toast } from "../../lib/ui";
import { fmt } from "./format";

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
  helpers: boolean;
  /** Changes every turn so local state resets. */
  turnKey: string;
  /** Chips behind for the viewer. */
  myStack: number;
}

const round = (v: number, step: number) => Math.round(v / step) * step;

export function ActionBar({ legal, myTurn, currentBet, potNow, bigBlind, waitingFor, deadline, skew, helpers, turnKey, myStack }: Props) {
  const active = myTurn && !!legal;
  const L = legal;
  const toCall = L?.callAmount ?? 0;
  const step = Math.max(1, bigBlind >= 10 ? 10 : 1);
  const minTo = L?.minRaiseTo ?? 0;
  const maxTo = L?.maxRaiseTo ?? 0;
  const clamp = (v: number) => Math.max(minTo, Math.min(maxTo, v === maxTo ? v : round(v, step) || minTo));
  const potSized = (f: number) => clamp(currentBet + f * (potNow + toCall));
  const defaultAmt = () => (L ? (currentBet ? clamp(Math.max(minTo, currentBet * 3)) : potSized(0.5)) : 0);

  const [amt, setAmt] = useState(defaultAmt);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmFold, setConfirmFold] = useState(false);
  const foldTimer = useRef<ReturnType<typeof setTimeout>>();

  // Reset when a new decision starts
  useEffect(() => {
    setAmt(defaultAmt());
    setTyped(null);
    setConfirmFold(false);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  useTicker(active && deadline !== null, 500);
  const secsLeft = deadline ? Math.max(0, Math.ceil((deadline - (Date.now() + skew)) / 1000)) : null;

  const send = async (a: HoldemAction) => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.game(a);
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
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

  // Keyboard: F fold, C check/call, R bet/raise
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "f") fold();
      else if (k === "c" || k === "k") call();
      else if (k === "r" || k === "b") raise();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const isAllIn = amt >= maxTo;
  const raiseVerb = isAllIn ? "All-in" : L?.raiseKind === "bet" ? "Bet" : "Raise to";
  const callLabel = !L || L.canCheck ? "Check" : toCall >= myStack ? `All-in ${fmt(toCall)}` : `Call ${fmt(toCall)}`;
  const presets: { label: string; v: number }[] = L
    ? [
        { label: "Min", v: minTo },
        { label: "½ Pot", v: potSized(0.5) },
        { label: "¾ Pot", v: potSized(0.75) },
        { label: "Pot", v: potSized(1) },
        { label: "All-in", v: maxTo },
      ]
    : [];
  const pctOf = maxTo > minTo ? ((amt - minTo) / (maxTo - minTo)) * 100 : 100;

  return (
    <div className={"actions" + (active ? " my-turn" : " idle")} aria-label="Your actions">
      {!active && (
        <div className="waiting-msg">
          {waitingFor ? (
            <>
              Waiting for <b>{waitingFor}</b>
              <span className="waiting-dots"><i /><i /><i /></span>
            </>
          ) : (
            "Hand in progress"
          )}
        </div>
      )}
      {active && (
        <div className="turn-line">
          <span className="your-turn">Your turn</span>
          {secsLeft !== null && <span className={"secs" + (secsLeft <= 8 ? " low" : "")}>{secsLeft}s</span>}
        </div>
      )}
      <div className="sizing" style={{ visibility: active && L?.canRaise ? "visible" : "hidden" }}>
        {presets.slice(0, 4).map((p) => (
          <button key={p.label} type="button" className={"preset" + (p.v === amt ? " is-on" : "")} onClick={() => { setAmt(p.v); setTyped(null); }} disabled={!active}>
            {p.label}
          </button>
        ))}
        <input
          type="range"
          min={minTo}
          max={maxTo}
          step={step}
          value={amt}
          style={{ ["--p" as string]: pctOf + "%" }}
          onChange={(e) => { setAmt(clamp(Number(e.target.value))); setTyped(null); }}
          aria-label="Bet amount"
          disabled={!active}
        />
        <input
          className="amt"
          inputMode="numeric"
          value={typed ?? String(amt)}
          onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))}
          onBlur={() => { if (typed !== null) setAmt(clamp(Number(typed) || minTo)); setTyped(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          aria-label="Bet amount"
          disabled={!active}
        />
      </div>
      <div className="act-row">
        <button className={"act fold" + (confirmFold ? " confirm" : "")} onClick={fold} disabled={!active || busy}>
          <kbd>F</kbd>
          {confirmFold ? <>Fold anyway?<small>Checking is free</small></> : "Fold"}
          {helpers && <span className="tip"><b>Fold</b>Give up this hand. You lose nothing more, but you can't win the pot.</span>}
        </button>
        <button className="act call" onClick={call} disabled={!active || busy}>
          <kbd>C</kbd>
          {callLabel}
          {helpers && (
            <span className="tip">
              {L && !L.canCheck ? (
                <><b>Call {fmt(toCall)}</b>Match the current bet to stay in and see what happens next.</>
              ) : (
                <><b>Check</b>Pass without betting. Nobody has bet yet, so staying in is free.</>
              )}
            </span>
          )}
        </button>
        <button className="act raise" onClick={raise} disabled={!active || busy || !L?.canRaise}>
          <kbd>R</kbd>
          {L?.canRaise ? `${raiseVerb} ${fmt(amt)}` : L?.raiseKind === "bet" ? "Bet" : "Raise"}
          {helpers && (
            <span className="tip">
              {L?.raiseKind === "bet" ? (
                <><b>Bet</b>Put chips in first. Everyone else has to match your bet or fold.</>
              ) : (
                <><b>Raise</b>Put in more than the current bet. Everyone else has to match it or fold.</>
              )}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
