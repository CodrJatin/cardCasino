import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Card as CardCode } from "../../../../shared/cards";
import { evaluate } from "../../../../shared/evaluator";
import type { HandPlayerView, HandView, HoldemView } from "../../../../shared/holdem/types";
import type { RoomPlayer, RoomView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { Card } from "../../components/Card";
import { Brand, Icon } from "../../components/Icons";
import { SettingsModal } from "../../components/SettingsModal";
import { Shuffle } from "../../components/Shuffle";
import { pct, seatPoint, visualIndex } from "../../lib/geometry";
import { usePortrait, useTicker } from "../../lib/hooks";
import { inviteUrl, navigate } from "../../lib/router";
import { sfx } from "../../lib/sound";
import { actions, leaveTable, setPrefs, useStore } from "../../lib/store";
import { copyText, openModal, toast, useUI } from "../../lib/ui";
import { ActionBar } from "./ActionBar";
import { coachTip, type CoachTip } from "./coach";
import { badgeFor, fmt, STREET_LABEL } from "./format";
import { Rail } from "./Rail";

/* =====================================================================
   Texas Hold'em table
   ===================================================================== */

interface Flight {
  id: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  delay: number;
  dark?: boolean;
}

let flightId = 0;

export function HoldemTable({ room }: { room: RoomView }) {
  const view = useStore((s) => s.game) as HoldemView | null;
  const meId = useStore((s) => s.me?.playerId) ?? "";
  const skew = useStore((s) => s.skew);
  const prefs = useStore((s) => s.prefs);
  const settingsOpen = useUI((s) => s.modal === "settings");
  const portrait = usePortrait();
  const [railOpen, setRailOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const myCardsRef = useRef<HTMLDivElement>(null);
  const [tableSize, setTableSize] = useState({ w: 900, h: 470 });

  const hand = view?.game === "holdem" ? view.hand : null;
  const settings = view?.settings;
  const me = room.players.find((p) => p.id === meId);
  const total = room.maxPlayers;
  const mySeat = me?.seat ?? 0;
  const isHost = room.hostId === meId;
  const helpers = prefs.helpers && (settings?.beginnerHelp ?? true);

  /* ---------- geometry ---------- */
  useLayoutEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTableSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!view]);

  const posOf = (seat: number, kind: "seat" | "bet" | "dealer") => seatPoint(visualIndex(seat, mySeat, total), total, kind, portrait);
  const potPoint = { x: 50, y: portrait ? 38 : 34 };
  const seatOfId = (id: string) => room.players.find((p) => p.id === id)?.seat ?? hand?.players.find((p) => p.id === id)?.seat;
  const nameOf = (id: string) => (id === meId ? "You" : room.players.find((p) => p.id === id)?.name ?? "A player who left");

  /* ---------- derived hand state ---------- */
  const hp = (id: string) => hand?.players.find((p) => p.id === id);
  const myHP = hp(meId);
  const myCards = (hand?.you?.cards ?? null) as CardCode[] | null;
  const board = (hand?.board ?? []) as CardCode[];
  const inHand = !!myHP && !myHP.folded;
  const handLive = !!hand && hand.street !== "complete";
  const legal = hand?.you?.legal ?? null;
  const myTurn = !!hand && hand.toActId === meId && !!legal;
  const betsTotal = hand ? hand.players.reduce((a, p) => a + p.bet, 0) : 0;
  const potNow = (hand?.potTotal ?? 0) + betsTotal;
  const result = hand?.result ?? null;
  const showdown = !!result && !result.uncontested;

  const myEval = useMemo(() => {
    if (!myCards || !inHand) return null;
    const e = evaluate([...myCards, ...board]);
    // Beginners read "Queen high, kickers…" as a hand; say plainly that nothing has connected yet.
    if (e.category === 0 && board.length) return { ...e, name: "No pair yet", detail: `${e.name}: nothing matches so far.` };
    return e;
  }, [myCards?.join(), board.join(), inHand]);

  const winningCards = useMemo(() => {
    const s = new Set<string>();
    if (showdown) result!.winners.forEach((w) => w.best?.forEach((c) => s.add(c)));
    return s;
  }, [result, showdown]);
  const keyCards = useMemo(() => new Set<string>(helpers && myEval && board.length && handLive ? myEval.key : []), [helpers, myEval, board.length, handLive]);

  const tip: CoachTip | null = useMemo(() => {
    if (!helpers || !myCards || !inHand || !hand || !handLive || hand.street === "showdown") return null;
    try {
      return coachTip({
        hole: myCards,
        board,
        street: hand.street as "preflop" | "flop" | "turn" | "river",
        toCall: legal?.callAmount ?? 0,
        pot: potNow,
        bigBlind: settings!.bigBlind,
        playersInHand: hand.players.filter((p) => !p.folded).length,
      });
    } catch {
      return null;
    }
  }, [helpers, myCards?.join(), board.join(), inHand, hand?.street, legal?.callAmount, potNow, handLive]);

  /* ---------- effects: chips flying + sounds, driven by new log entries ---------- */
  const [flights, setFlights] = useState<Flight[]>([]);
  const seen = useRef<{ handNo: number; seq: number } | null>(null);
  const prevHand = useRef<HandView | null>(null);
  useEffect(() => {
    if (!hand) return;
    const maxSeq = hand.log.reduce((m, e) => Math.max(m, e.seq), -1);
    const prev = prevHand.current;
    prevHand.current = hand;
    if (!seen.current) {
      seen.current = { handNo: hand.handNo, seq: maxSeq }; // first view (fresh load / reconnect): no replay
      return;
    }
    const sameHand = seen.current.handNo === hand.handNo;
    const fromSeq = sameHand ? seen.current.seq : -Infinity;
    seen.current = { handNo: hand.handNo, seq: maxSeq };
    const fresh = hand.log.filter((e) => e.seq > fromSeq);
    const add: Flight[] = [];
    const returned = new Set<string>();
    let winDelay = 0;

    for (const e of fresh) {
      if (e.kind === "hand-start") {
        const n = hand.players.length * 2;
        for (let i = 0; i < n; i++) sfx.card(0.35 + i * 0.09);
      } else if (e.kind === "blind" || (e.kind === "action" && e.amount && e.action !== "fold" && e.action !== "check")) {
        const seat = seatOfId(e.playerId);
        if (seat !== undefined) {
          add.push({ id: ++flightId, from: posOf(seat, "seat"), to: posOf(seat, "bet"), delay: 0 });
          sfx.chip();
        }
      } else if (e.kind === "action" && e.action === "fold") sfx.fold();
      else if (e.kind === "action" && e.action === "check") sfx.card();
      else if (e.kind === "street") e.cards.forEach((_, i) => sfx.card(0.25 + i * 0.14));
      else if (e.kind === "return") {
        const seat = seatOfId(e.playerId);
        returned.add(e.playerId);
        if (seat !== undefined) add.push({ id: ++flightId, from: posOf(seat, "bet"), to: posOf(seat, "seat"), delay: 0 });
      } else if (e.kind === "win") {
        const seat = seatOfId(e.playerId);
        if (seat !== undefined)
          for (let i = 0; i < 4; i++) add.push({ id: ++flightId, from: potPoint, to: posOf(seat, "seat"), delay: 450 + winDelay + i * 70, dark: i % 2 === 1 });
        winDelay += 250;
        if (e.playerId === meId) setTimeout(() => sfx.win(), 500);
        else setTimeout(() => sfx.chip(), 500);
      }
    }
    // Bets swept into the pot when a street closes
    if (sameHand && prev) {
      for (const p of prev.players) {
        const now = hand.players.find((x) => x.id === p.id);
        if (p.bet > 0 && now && now.bet === 0 && !returned.has(p.id)) {
          add.push({ id: ++flightId, from: posOf(p.seat, "bet"), to: potPoint, delay: 0 });
          add.push({ id: ++flightId, from: posOf(p.seat, "bet"), to: potPoint, delay: 60, dark: true });
        }
      }
    }
    if (hand.toActId === meId && prev?.toActId !== meId) {
      sfx.turn();
      if (document.hidden) flashTitle();
    }
    if (add.length) {
      setFlights((f) => [...f, ...add]);
      const ids = new Set(add.map((a) => a.id));
      const longest = Math.max(...add.map((a) => a.delay)) + 800;
      setTimeout(() => setFlights((f) => f.filter((x) => !ids.has(x.id))), longest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand]);

  /* ---------- hero card dealing / reveal ---------- */
  const [revealedHand, setRevealedHand] = useState<number | null>(null);
  const [dealVec, setDealVec] = useState({ x: 0, y: -260 });
  const dealOrder = useMemo(() => {
    if (!hand) return new Map<string, number>();
    const ps = [...hand.players].sort((a, b) => ((a.seat - hand.buttonSeat + 9) % 10) - ((b.seat - hand.buttonSeat + 9) % 10));
    return new Map(ps.map((p, i) => [p.id, i]));
  }, [hand?.handNo, hand?.buttonSeat]);
  const nDealt = hand?.players.length ?? 0;
  const freshDeal = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!hand) return;
    if (freshDeal.current === null) {
      // First render: no deal animation, cards already face-up
      freshDeal.current = hand.handNo;
      setRevealedHand(hand.handNo);
      return;
    }
    if (freshDeal.current === hand.handNo) return;
    freshDeal.current = hand.handNo;
    const t = tableRef.current?.getBoundingClientRect();
    const m = myCardsRef.current?.getBoundingClientRect();
    if (t && m) setDealVec({ x: t.left + t.width / 2 - (m.left + m.width / 2), y: t.top + t.height * 0.3 - (m.top + m.height / 2) });
    const myIdx = dealOrder.get(meId) ?? 0;
    const delay = (nDealt + myIdx) * 90 + 750;
    const timer = setTimeout(() => setRevealedHand(hand.handNo), delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand?.handNo]);
  const myRevealed = revealedHand === hand?.handNo;

  /* ---------- turn timer ---------- */
  useTicker(view?.phase === "between", 500);
  const deadline = view?.turnDeadline ?? null;

  if (!view || !settings) return <Shuffle label="Taking your seat" sub={room.tableName} />;

  const toActName = hand?.toActId ? nameOf(hand.toActId) : null;
  const myStatus = view.status[meId];
  const myStack = view.stacks[meId] ?? 0;
  const nextIn = view.nextHandAt ? Math.max(0, Math.ceil((view.nextHandAt - (Date.now() + skew)) / 1000)) : null;
  const dealtIdx = (id: string) => dealOrder.get(id) ?? 0;

  const leave = () => {
    if (inHand && handLive && !confirm("Leave the table? You'll fold this hand and your chips leave with you.")) return;
    leaveTable();
    navigate("/");
  };

  /* ---------- center of the dock ---------- */
  let center: JSX.Element;
  if (view.phase === "between" && result) {
    center = <ResultCard hand={hand!} meId={meId} nameOf={nameOf} nextIn={nextIn} />;
  } else if (inHand && handLive) {
    center = (
      <ActionBar
        legal={legal}
        myTurn={myTurn}
        currentBet={hand!.currentBet}
        potNow={potNow}
        bigBlind={settings.bigBlind}
        waitingFor={toActName}
        deadline={myTurn ? deadline : null}
        skew={skew}
        helpers={helpers}
        turnKey={`${hand!.handNo}-${hand!.street}-${hand!.log.length}-${myTurn}`}
        myStack={myHP?.stack ?? 0}
      />
    );
  } else {
    center = <StatusCard view={view} room={room} meId={meId} folded={!!myHP?.folded && handLive} toActName={toActName} />;
  }

  return (
    <section className="screen is-active" id="screen-table" aria-label="Poker table">
      <div className={"game" + (railOpen ? "" : " rail-closed")}>
        <header className="gbar">
          <button className="plain" onClick={leave} aria-label="Leave table"><Brand /></button>
          <span className="div" />
          <div className="room-chip">
            <span className="hide-sm">Table</span> <b>{room.code}</b>
            <button onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}>Invite</button>
          </div>
          <div className="blind-info">
            <span>Blinds <b>{settings.smallBlind}/{settings.bigBlind}</b></span>
            {hand && <span>Hand <b>#{hand.handNo}</b></span>}
            <span><b>{room.players.length}</b>/{room.maxPlayers} seated</span>
          </div>
          <div className="spacer" />
          <button className="icon-btn" title="Hand rankings" aria-label="Hand rankings" onClick={() => openModal("ranks")}><Icon name="book" /></button>
          <button className="icon-btn hide-sm" title={prefs.sound ? "Mute sounds" : "Turn sounds on"} aria-label="Toggle sound" onClick={() => setPrefs({ sound: !prefs.sound })}>
            <Icon name={prefs.sound ? "sound" : "mute"} />
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" title="Settings" aria-label="Table menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}><Icon name="gear" /></button>
            {menuOpen && (
              <TableMenu
                onClose={() => setMenuOpen(false)}
                isHost={isHost}
                helpers={prefs.helpers}
                sound={prefs.sound}
                status={myStatus}
                canRebuy={settings.allowRebuy && myStatus === "busted"}
                startingStack={settings.startingStack}
              />
            )}
          </div>
          <button className="icon-btn hide-sm" title="Show or hide side panel" aria-label="Toggle side panel" onClick={() => setRailOpen((o) => !o)}><Icon name="panel" /></button>
          <button className="icon-btn" title="Leave table" aria-label="Leave table" onClick={leave}><Icon name="leave" /></button>
        </header>

        <div className="stage">
          <div className="table-wrap" ref={tableRef}>
            <div className="felt"><div className="felt-mark">Deckhouse</div></div>

            {/* pot + board */}
            <div className={"pot" + (potNow ? "" : " empty")} key={`pot-${hand?.potTotal}`}>
              <span className="stack"><i className="chip" style={{ top: 4 }} /><i className="chip k" style={{ top: 0 }} /></span>
              Pot <b>{fmt(potNow)}</b>
            </div>
            {hand && hand.pots.length > 1 && (
              <div className="side-pots">
                {hand.pots.map((p, i) => (
                  <span key={i}>{i === 0 ? "Main" : `Side ${i}`} {fmt(p.amount)}</span>
                ))}
              </div>
            )}
            <div className="board">
              {Array.from({ length: 5 }, (_, i) => {
                const c = board[i];
                if (!c) return <div key={`slot-${i}`} className="slot" />;
                const batchStart = i < 3 ? 0 : i;
                const cls = showdown ? (winningCards.has(c) ? "win" : "dim") : keyCards.has(c) ? "key" : "";
                return <Card key={`${hand!.handNo}-${c}`} code={c} className={`deal-board ${cls}`} style={{ ["--d" as string]: `${(i - batchStart) * 130}ms` }} />;
              })}
            </div>
            <div className="street-label">{hand ? STREET_LABEL[hand.street] : view.phase === "idle" ? "Waiting for players" : ""}</div>

            {/* dealer + blinds */}
            {hand && (
              <>
                <div className="pos-tag dealer" style={pct(posOf(hand.buttonSeat, "dealer"))} title="Dealer button">D</div>
                {hand.sbSeat !== hand.buttonSeat && <BlindTag seat={hand.sbSeat} label="SB" posOf={posOf} title="Small blind" />}
                <BlindTag seat={hand.bbSeat} label="BB" posOf={posOf} title="Big blind" />
              </>
            )}

            {/* seats */}
            {Array.from({ length: total }, (_, seat) => {
              const p = room.players.find((x) => x.seat === seat);
              const pos = posOf(seat, "seat");
              if (!p) {
                return (
                  <button key={`open-${seat}`} className="open-seat" style={pct(pos)} onClick={() => copyText(inviteUrl(room.code), "Invite link copied")} title="Invite a friend to this seat">
                    <i>+</i>Open seat
                  </button>
                );
              }
              const h = hp(p.id);
              return (
                <Seat
                  key={p.id}
                  p={p}
                  h={h}
                  isMe={p.id === meId}
                  pos={pos}
                  stack={view.stacks[p.id] ?? h?.stack ?? 0}
                  status={view.status[p.id]}
                  turn={hand?.toActId === p.id}
                  deadline={hand?.toActId === p.id ? deadline : null}
                  turnSeconds={p.connected ? settings.turnSeconds : 20}
                  skew={skew}
                  timerKey={`${hand?.handNo}-${hand?.log.length}`}
                  handNo={hand?.handNo ?? 0}
                  winner={!!result?.winners.some((w) => w.id === p.id)}
                  winningCards={winningCards}
                  showdown={showdown}
                  deal={{ i: dealtIdx(p.id), n: nDealt, dx: ((50 - pos.x) / 100) * tableSize.w, dy: ((30 - pos.y) / 100) * tableSize.h }}
                  leftSide={pos.x < 50}
                />
              );
            })}

            {/* bets */}
            {hand?.players.map((p) =>
              p.bet > 0 ? (
                <div key={`bet-${p.id}`} className="bet" style={pct(posOf(p.seat, "bet"))}>
                  <i className="chip" />
                  <span key={p.bet} className="bet-amt">{fmt(p.bet)}</span>
                </div>
              ) : null,
            )}

            {/* flying chips */}
            {flights.map((f) => (
              <i
                key={f.id}
                className={"chip flight" + (f.dark ? " k" : "")}
                style={{ ["--fx" as string]: f.from.x + "%", ["--fy" as string]: f.from.y + "%", ["--tx" as string]: f.to.x + "%", ["--ty" as string]: f.to.y + "%", animationDelay: f.delay + "ms" } as CSSProperties}
              />
            ))}

            {/* winnings floaters */}
            {view.phase === "between" &&
              result &&
              [...new Set(result.winners.map((w) => w.id))].map((id) => {
                const seat = seatOfId(id);
                if (seat === undefined) return null;
                const amt = result.winners.filter((w) => w.id === id).reduce((a, w) => a + w.amount, 0);
                return (
                  <div key={`${hand!.handNo}-${id}`} className="win-plus" style={pct(posOf(seat, "seat"))}>
                    +{fmt(amt)}
                  </div>
                );
              })}
          </div>
        </div>

        <div className={"dock" + (view.phase === "between" && result ? " show-result" : "")}>
          <div className="my-hand">
            <div className="my-cards" ref={myCardsRef} style={{ ["--dx" as string]: dealVec.x + "px", ["--dy" as string]: dealVec.y + "px" } as CSSProperties}>
              {myCards ? (
                myCards.map((c, i) => {
                  const cls = [
                    !myRevealed && "down",
                    myHP?.folded && "dim",
                    showdown && (winningCards.has(c) ? "win" : result!.winners.some((w) => w.id === meId) ? "dim" : ""),
                    !showdown && keyCards.has(c) && "key",
                  ].filter(Boolean).join(" ");
                  return (
                    <div key={`${hand!.handNo}-${c}`} className="deal-hero" style={{ ["--i" as string]: dealtIdx(meId) + i * nDealt } as CSSProperties}>
                      <Card code={c} className={cls} />
                    </div>
                  );
                })
              ) : (
                <>
                  <div className="slot hero-slot" />
                  <div className="slot hero-slot" />
                </>
              )}
            </div>
            <div className="coach">
              <span className="now">{myCards ? "Your best hand" : "Your hand"}</span>
              <div className={"hand-name" + (myEval && board.length ? " up" : "")} key={myEval?.name ?? "none"}>
                {myHP?.folded ? "Folded" : myEval && myRevealed ? myEval.name : myCards ? "…" : "—"}
              </div>
              <div className="hand-sub">
                {myHP?.folded
                  ? "Watch how the hand plays out. Cards still in play are shown at the end."
                  : myEval && myRevealed
                    ? myEval.detail
                    : myCards
                      ? "Dealing…"
                      : "You'll get cards when the next hand starts."}
              </div>
              {helpers && (
                <div className="ladder" title="Where your hand ranks among the 10 poker hands" aria-label={myEval ? `Rank ${myEval.category + 1} of 10` : undefined}>
                  {Array.from({ length: 10 }, (_, k) => (
                    <i key={k} style={{ height: 6 + k * 1.7 }} className={myEval && myRevealed && !myHP?.folded ? (k < myEval.category ? "on" : k === myEval.category ? "cur" : "") : ""} />
                  ))}
                </div>
              )}
              <div className="links">
                <button className="link-btn" onClick={() => openModal("ranks")}><Icon name="book" />Which hands win?</button>
              </div>
            </div>
          </div>

          {center}

          <div className="odds">
            {tip && myRevealed && <CoachCard tip={tip} myTurn={myTurn} />}
            {helpers && inHand && handLive && (
              <div className="odds-card">
                {myTurn && legal && legal.callAmount > 0 ? (
                  <>
                    <div className="row"><span>To call</span><b>{fmt(legal.callAmount)}</b></div>
                    <div className="row"><span>Pot if you call</span><b>{fmt(potNow + legal.callAmount)}</b></div>
                    <div className="meter"><i style={{ ["--v" as string]: Math.round((legal.callAmount / (potNow + legal.callAmount)) * 100) + "%" } as CSSProperties} /></div>
                    <p>
                      You risk <em>{fmt(legal.callAmount)}</em> to win <em>{fmt(potNow)}</em>. Calling pays off if you win more than{" "}
                      <em>{Math.round((legal.callAmount / (potNow + legal.callAmount)) * 100)}%</em> of the time
                      {tip?.equityPct !== undefined && <> — your draw hits about <em>{tip.equityPct}%</em></>}.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="row"><span>Pot</span><b>{fmt(potNow)}</b></div>
                    <div className="row"><span>Your chips</span><b>{fmt(myHP?.stack ?? myStack)}</b></div>
                    <p>{myTurn ? "No bet to call. Checking is free." : "Pot odds show up here when you face a bet."}</p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <Rail room={room} hand={hand} myCat={myEval && myRevealed ? myEval.category : -1} />
      </div>
      {settingsOpen && <SettingsModal room={room} />}
    </section>
  );
}

/* ---------------------------------------------------------------- */

function BlindTag({ seat, label, posOf, title }: { seat: number; label: string; posOf: (s: number, k: "seat") => { x: number; y: number }; title: string }) {
  const p = posOf(seat, "seat");
  return (
    <div className={"pos-tag " + label.toLowerCase()} style={{ left: p.x + "%", top: `calc(${p.y}% + 30px)` }} title={title}>
      {label}
    </div>
  );
}

interface SeatProps {
  p: RoomPlayer;
  h: HandPlayerView | undefined;
  isMe: boolean;
  pos: { x: number; y: number };
  stack: number;
  status: string | undefined;
  turn: boolean;
  deadline: number | null;
  turnSeconds: number;
  skew: number;
  timerKey: string;
  handNo: number;
  winner: boolean;
  winningCards: Set<string>;
  showdown: boolean;
  deal: { i: number; n: number; dx: number; dy: number };
  leftSide: boolean;
}

function Seat({ p, h, isMe, pos, stack, status, turn, deadline, turnSeconds, skew, timerKey, handNo, winner, winningCards, showdown, deal, leftSide }: SeatProps) {
  const folded = !!h?.folded;
  const badge = h && !h.folded ? badgeFor(h.lastAction) : h?.folded ? { text: "Fold", cls: "fold" } : null;
  const statusBadge =
    !p.connected ? "Away" : status === "sitting-out" ? "Sitting out" : status === "busted" ? "Out of chips" : status === "waiting" ? "Next hand" : null;

  // Sync the countdown ring with the server deadline
  let ringStyle: CSSProperties | undefined;
  if (turn && deadline) {
    const remaining = Math.max(0, (deadline - (Date.now() + skew)) / 1000);
    const totalS = Math.max(remaining, turnSeconds || remaining);
    ringStyle = { animation: `timer ${totalS}s linear forwards`, animationDelay: `-${totalS - remaining}s` };
  }

  const cls = ["seat", leftSide && "left-side", turn && "turn", folded && "folded", winner && "winner", !h && status !== "playing" && "idle", !p.connected && "away"].filter(Boolean).join(" ");
  const showCards = !isMe && h && !folded;
  const shown = h?.cards && !isMe;
  return (
    <div className={cls} style={pct(pos)}>
      <div className="pod">
        {showCards && (
          <div className={"hole" + (shown ? " shown" : "")} key={`h-${handNo}`}>
            {[0, 1].map((k) => {
              const c = shown ? h!.cards![k] : null;
              const wc = showdown && c ? (winningCards.has(c) ? " win" : winner ? " dim" : "") : "";
              return (
                <div
                  key={k}
                  className="deal-seat"
                  style={{ ["--dx" as string]: deal.dx + "px", ["--dy" as string]: deal.dy + "px", ["--i" as string]: deal.i + k * deal.n } as CSSProperties}
                >
                  <Card code={c} down={!c} className={wc} />
                </div>
              );
            })}
          </div>
        )}
        <Avatar name={p.name} avatar={p.avatar}>
          <svg className="ring" viewBox="0 0 44 44" aria-hidden="true">
            <circle key={timerKey} cx="22" cy="22" r="20" pathLength={100} style={ringStyle} />
          </svg>
        </Avatar>
        <div className="info">
          <b>{isMe ? "You" : p.name}</b>
          <span>{h?.allIn && h.stack === 0 ? "All-in" : fmt(stack)}</span>
        </div>
        {badge ? (
          <span className={"badge " + badge.cls} key={`${badge.text}-${handNo}`}>{badge.text}</span>
        ) : statusBadge ? (
          <span className="badge status">{statusBadge}</span>
        ) : null}
      </div>
    </div>
  );
}

function CoachCard({ tip, myTurn }: { tip: CoachTip; myTurn: boolean }) {
  return (
    <div className={`coach-pop tone-${tip.tone}${myTurn ? " live" : ""}`} role="note">
      <span className="ic"><Icon name="spark" /></span>
      <span>
        <b>{tip.headline}.</b> {tip.body}
        {tip.outs ? <span className="outs"> {tip.outs} cards help you{tip.equityPct !== undefined ? ` (≈${tip.equityPct}%)` : ""}.</span> : null}
      </span>
    </div>
  );
}

function ResultCard({ hand, meId, nameOf, nextIn }: { hand: HandView; meId: string; nameOf: (id: string) => string; nextIn: number | null }) {
  const r = hand.result!;
  const totals = new Map<string, number>();
  r.winners.forEach((w) => totals.set(w.id, (totals.get(w.id) ?? 0) + w.amount));
  const iWon = totals.has(meId);
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const lead = r.winners.find((w) => w.id === top[0][0]);
  const split = totals.size > 1;
  return (
    <div className="result" aria-live="polite">
      <div>
        <span className="eyebrow">{iWon ? (split ? "Split pot" : "You win") : "Hand over"}</span>
        <h3>{iWon && !split ? "Nicely played." : split ? top.map(([id]) => nameOf(id)).join(" & ") + " split it" : `${nameOf(top[0][0])} takes it`}</h3>
        <p>
          {top.map(([id, amt], i) => (
            <span key={id}>
              {i > 0 && " · "}
              {split && <>{nameOf(id)} </>}
              <b>+{fmt(amt)}</b>
            </span>
          ))}
          {" · "}
          {r.uncontested ? "everyone else folded" : lead?.handName ?? ""}
        </p>
      </div>
      <div className="next">
        <small>Next hand</small>
        <b>{nextIn ?? "…"}</b>
      </div>
    </div>
  );
}

function StatusCard({ view, room, meId, folded, toActName }: { view: HoldemView; room: RoomView; meId: string; folded: boolean; toActName: string | null }) {
  const status = view.status[meId];
  const s = view.settings;
  const run = (cmd: string) => actions.command({ type: cmd }).catch((e: Error) => toast(e.message));
  let title = "";
  let body = "";
  let btn: JSX.Element | null = null;
  if (folded) {
    title = "You folded";
    body = toActName ? `Waiting for ${toActName}. You'll be dealt in next hand.` : "You'll be dealt in next hand.";
  } else if (status === "busted") {
    title = "You're out of chips";
    body = s.allowRebuy ? `Take a fresh ${fmt(s.startingStack)} chips to keep playing.` : "Rebuys are off at this table. You can stay and watch.";
    if (s.allowRebuy) btn = <button className="btn gold" onClick={() => run("rebuy")}>Rebuy {fmt(s.startingStack)}</button>;
  } else if (status === "sitting-out") {
    title = "You're sitting out";
    body = "You won't be dealt in until you come back.";
    btn = <button className="btn gold" onClick={() => run("sit-in")}>I'm back</button>;
  } else if (view.phase === "idle") {
    title = "Waiting for players";
    body = "A hand starts as soon as two or more players are ready.";
    btn = <button className="btn" onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}><Icon name="link" />Copy invite link</button>;
  } else {
    title = "You're in next hand";
    body = toActName ? `This hand is in progress. Waiting for ${toActName}.` : "This hand is in progress.";
  }
  return (
    <div className="status-card" role="status">
      <div>
        <b>{title}</b>
        <p>{body}</p>
      </div>
      {btn}
    </div>
  );
}

function TableMenu({ onClose, isHost, helpers, sound, status, canRebuy, startingStack }: { onClose: () => void; isHost: boolean; helpers: boolean; sound: boolean; status: string | undefined; canRebuy: boolean; startingStack: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest(".menu-wrap") && onClose();
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [onClose]);
  const run = (cmd: string) => {
    onClose();
    actions.command({ type: cmd }).then(() => toast(cmd === "sit-out" ? "You'll sit out from the next hand" : cmd === "sit-in" ? "You're back in" : "Chips added")).catch((e: Error) => toast(e.message));
  };
  return (
    <div className="menu" ref={ref} role="menu">
      <button role="menuitemcheckbox" aria-checked={helpers} onClick={() => setPrefs({ helpers: !helpers })}>
        <span>Beginner help</span>
        <span className={"mini-switch" + (helpers ? " on" : "")} />
      </button>
      <button role="menuitemcheckbox" aria-checked={sound} onClick={() => setPrefs({ sound: !sound })}>
        <span>Sounds</span>
        <span className={"mini-switch" + (sound ? " on" : "")} />
      </button>
      <hr />
      {status === "sitting-out" ? (
        <button role="menuitem" onClick={() => run("sit-in")}>I'm back — deal me in</button>
      ) : (
        <button role="menuitem" onClick={() => run("sit-out")}>Sit out next hand</button>
      )}
      {canRebuy && <button role="menuitem" onClick={() => run("rebuy")}>Rebuy {fmt(startingStack)} chips</button>}
      {isHost && (
        <>
          <hr />
          <span className="menu-label">Host</span>
          <button role="menuitem" onClick={() => { onClose(); openModal("settings"); }}>Table settings</button>
          <button
            role="menuitem"
            className="danger"
            onClick={() => {
              onClose();
              if (confirm("End the game for everyone and go back to the waiting room? Chip counts will reset.")) actions.end().catch((e: Error) => toast(e.message));
            }}
          >
            End game
          </button>
        </>
      )}
    </div>
  );
}

let titleTimer: ReturnType<typeof setInterval> | undefined;
function flashTitle() {
  const base = document.title;
  let on = false;
  clearInterval(titleTimer);
  titleTimer = setInterval(() => {
    document.title = (on = !on) ? "● Your turn" : base;
  }, 900);
  const stop = () => {
    clearInterval(titleTimer);
    document.title = base;
    window.removeEventListener("focus", stop);
  };
  window.addEventListener("focus", stop);
}
