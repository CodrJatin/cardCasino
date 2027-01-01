import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Card as CardCode } from "../../../../shared/cards";
import { evaluate } from "../../../../shared/evaluator";
import type { HandView, HoldemView, LogEntry } from "../../../../shared/holdem/types";
import type { RoomPlayer, RoomView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { Card, MiniCard } from "../../components/Card";
import type { FeedItem } from "../../components/Feed";
import { Icon } from "../../components/Icons";
import { NextRound } from "../../components/NextRound";
import { SeatPod } from "../../components/SeatPod";
import { Shuffle } from "../../components/Shuffle";
import { TableShell } from "../../components/TableShell";
import { compactSeats, pct, seatPoint } from "../../lib/geometry";
import { usePortrait } from "../../lib/hooks";
import { inviteUrl } from "../../lib/router";
import { sfx } from "../../lib/sound";
import { actions, setPrefs, useStore } from "../../lib/store";
import { copyText, openModal, toast, useUI } from "../../lib/ui";
import { ActionBar } from "./ActionBar";
import { ChipsModal } from "./ChipsModal";
import { badgeFor, fmt, STREET_LABEL } from "./format";
import { summarizeResult } from "./results";
import "./holdem.css";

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
  const chipsOpen = useUI((s) => s.modal === "chips");
  const isHost = room.hostId === meId;
  const portrait = usePortrait();
  const tableRef = useRef<HTMLDivElement>(null);
  const myCardsRef = useRef<HTMLDivElement>(null);
  const [tableSize, setTableSize] = useState({ w: 900, h: 470 });

  const hand = view?.game === "holdem" ? view.hand : null;
  const settings = view?.settings;
  const me = room.players.find((p) => p.id === meId);
  const mySeat = me?.seat ?? null;
  /** Hand names are the only in-game help: on when the table allows it and the player hasn't hidden them. */
  const showNames = prefs.helpers && (settings?.beginnerHelp ?? true);

  /* ---------- geometry ---------- */
  useLayoutEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTableSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!view]);

  // Only seats in use, spread evenly (players who left mid-hand keep their spot until it ends).
  const layout = useMemo(
    () => compactSeats([...room.players.map((p) => p.seat), ...(hand?.players.map((p) => p.seat) ?? [])], mySeat),
    [room.players, hand?.players.map((p) => p.seat).join(), mySeat],
  );
  const posOf = (seat: number, kind: "seat" | "bet" | "dealer") => seatPoint(layout.index.get(seat) ?? 0, layout.total, kind, portrait);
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
    if (e.category === 0 && board.length) return { ...e, name: "No pair yet", detail: `${e.name}.` };
    return e;
  }, [myCards?.join(), board.join(), inHand]);

  const winningCards = useMemo(() => {
    const s = new Set<string>();
    if (showdown) result!.winners.forEach((w) => w.best?.forEach((c) => s.add(c)));
    return s;
  }, [result, showdown]);
  const keyCards = useMemo(() => new Set<string>(showNames && myEval && board.length && handLive ? myEval.key : []), [showNames, myEval, board.length, handLive]);

  /* ---------- feed: every hand's log, kept across hands ---------- */
  const feedStore = useRef(new Map<string, FeedItem & { sig: string }>());
  const [feed, setFeed] = useState<FeedItem[]>([]);
  useEffect(() => {
    if (!hand?.result) return;
    const m = feedStore.current;
    let changed = false;
    for (const item of winFeed(hand, nameOf, meId)) {
      const old = m.get(item.key);
      if (old && old.sig === item.sig) continue;
      m.set(item.key, item);
      changed = true;
    }
    if (!changed) return;
    const all = [...m.values()];
    if (all.length > 300) for (const it of all.slice(0, all.length - 300)) m.delete(it.key);
    setFeed([...m.values()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand]);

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
      else if (e.kind === "action" && e.action === "check") sfx.place();
      else if (e.kind === "street") e.cards.forEach((_, i) => sfx.place(0.25 + i * 0.14));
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
    const ps = [...hand.players].sort((a, b) => ((a.seat - hand.buttonSeat + 14) % 15) - ((b.seat - hand.buttonSeat + 14) % 15));
    return new Map(ps.map((p, i) => [p.id, i]));
  }, [hand?.handNo, hand?.buttonSeat]);
  const nDealt = hand?.players.length ?? 0;
  const freshDeal = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!hand) return;
    if (freshDeal.current === null) {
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

  if (!view || !settings) return <Shuffle label="Taking your seat" sub={room.tableName} />;

  const deadline = view.turnDeadline ?? null;
  const toActName = hand?.toActId ? nameOf(hand.toActId) : null;
  const myStatus = view.status[meId];
  const dealtIdx = (id: string) => dealOrder.get(id) ?? 0;
  const run = (type: string, done: string) => actions.command({ type }).then(() => toast(done)).catch((e: Error) => toast(e.message));
  const handOver = !!hand && hand.street === "complete";
  const iShowed = !!result?.shown[meId];
  const canShow = handOver && !!myHP && !!myCards && !iShowed;

  const showCrest = view.phase !== "hand" && !!result && !!hand;

  /* ---------- centre of the dock ---------- */
  let center: JSX.Element;
  if (view.phase !== "hand" && (result || view.phase === "between")) {
    center = (
      <div className="between">
        <SelfStatus view={view} meId={meId} />
        <NextRound room={room} canDeal={view.canDeal} autoDeal={view.autoDeal} label="Deal next hand" blocked="You need at least two players with chips." />
      </div>
    );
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
        turnKey={`${hand!.handNo}-${hand!.street}-${hand!.log.length}-${myTurn}`}
        handKey={`${hand!.handNo}-${hand!.street}`}
        myStack={myHP?.stack ?? 0}
        myBet={myHP?.bet ?? 0}
        myAllIn={!!myHP?.allIn}
      />
    );
  } else {
    center = <StatusCard view={view} room={room} meId={meId} folded={!!myHP?.folded && handLive} toActName={toActName} />;
  }

  const stage = (
    <div className={"table-wrap" + (showCrest ? " has-result" : "")} ref={tableRef}>
      <div className="felt"><div className="felt-mark">cardCasino</div></div>

      {showCrest && <ResultCard hand={hand!} meId={meId} players={room.players} nameOf={nameOf} />}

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

      {hand && (
        <>
          {[...new Set([hand.buttonSeat, hand.sbSeat, hand.bbSeat])].map((seat) => (
            <SeatTags
              key={`tags-${seat}`}
              pos={posOf(seat, "seat")}
              dealer={seat === hand.buttonSeat}
              sb={seat === hand.sbSeat && seat !== hand.buttonSeat}
              bb={seat === hand.bbSeat}
            />
          ))}
        </>
      )}

      {room.players.map((p) => {
        const pos = posOf(p.seat, "seat");
        const h = hp(p.id);
        const isMe = p.id === meId;
        const folded = !!h?.folded;
        const winner = !!result?.winners.some((w) => w.id === p.id);
        const status = view.status[p.id];
        const statusBadge =
          status === "sitting-out" ? "Sitting out" : status === "busted" ? "Out of chips" : status === "waiting" && !h ? "Next hand" : null;
        // After a showdown, name every hand that was turned face up (yours too) instead of the last action.
        const shownCards = (isMe ? (result?.shown[meId] ?? null) : h?.cards) ?? null;
        const shownName = shownCards && (board.length >= 3 || handOver) ? evaluate([...shownCards, ...board] as CardCode[]).name : null;
        const actionBadge = shownName
          ? { text: shownName, cls: "hand" + (winner ? " win" : "") }
          : h && !folded ? badgeFor(h.lastAction) : folded ? { text: "Fold", cls: "fold" } : null;
        const shown = !!h?.cards && !isMe;
        const showHole = !isMe && !!h && (!folded || shown);
        const deal = { i: dealtIdx(p.id), n: nDealt, dx: ((50 - pos.x) / 100) * tableSize.w, dy: ((30 - pos.y) / 100) * tableSize.h };
        return (
          <SeatPod
            key={p.id}
            player={p}
            isMe={isMe}
            pos={pos}
            sub={h?.allIn && h.stack === 0 ? "All-in" : fmt(view.stacks[p.id] ?? h?.stack ?? 0)}
            badge={actionBadge ?? (statusBadge ? { text: statusBadge, cls: "status" } : null)}
            turn={hand?.toActId === p.id}
            deadline={hand?.toActId === p.id ? deadline : null}
            turnSeconds={p.connected ? settings.turnSeconds : 20}
            skew={skew}
            timerKey={`${hand?.handNo}-${hand?.log.length}`}
            className={[folded && !shown && "folded", folded && shown && "folded-shown", winner && "winner", !h && status !== "playing" && "idle"].filter(Boolean).join(" ")}
          >
            {showHole && h && (
              <div className={"hole" + (shown ? " shown" : "")} key={`h-${hand!.handNo}`}>
                {[0, 1].map((k) => {
                  const c = shown ? h.cards![k] : null;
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
          </SeatPod>
        );
      })}

      {hand?.players.map((p) =>
        p.bet > 0 ? (
          <div key={`bet-${p.id}`} className="bet" style={pct(posOf(p.seat, "bet"))}>
            <i className="chip" />
            <span key={p.bet} className="bet-amt">{fmt(p.bet)}</span>
          </div>
        ) : null,
      )}

      {flights.map((f) => (
        <i
          key={f.id}
          className={"chip flight" + (f.dark ? " k" : "")}
          style={{ ["--fx" as string]: f.from.x + "%", ["--fy" as string]: f.from.y + "%", ["--tx" as string]: f.to.x + "%", ["--ty" as string]: f.to.y + "%", animationDelay: f.delay + "ms" } as CSSProperties}
        />
      ))}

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
  );

  const dock = (
    <>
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
          <span className="now">{myCards ? "Your hand" : "Your seat"}</span>
          {(canShow || (handOver && iShowed && !showdown)) && (
            <button className="show-btn" disabled={!canShow} onClick={() => run("show", "Your cards are face up")} title="Turn your cards face up for everyone">
              <Icon name="eye" size={13} />
              {canShow ? "Show my cards" : "Shown to the table"}
            </button>
          )}
          <div className="hand-name" key={myEval?.name ?? "none"}>
            {myHP?.folded ? "Folded" : myEval && myRevealed && showNames ? myEval.name : myCards ? (myRevealed ? " " : "…") : "—"}
          </div>
          {showNames && myEval && myRevealed && !myHP?.folded && <div className="hand-sub">{myEval.detail}</div>}
        </div>
      </div>
      {center}
      <div className="dock-spacer" />
    </>
  );

  return (
    <>
      <TableShell
        room={room}
        className="holdem-table"
        bots
        info={
          <>
            <span>Blinds <b>{settings.smallBlind}/{settings.bigBlind}</b></span>
            {hand && <span>Hand <b>#{hand.handNo}</b></span>}
          </>
        }
        tools={<button className="icon-btn" title="Hand rankings" aria-label="Hand rankings" onClick={() => openModal("ranks")}><Icon name="book" /></button>}
        leaveWarning={inHand && handLive ? "You'll fold this hand and your chips leave with you." : "Your chips leave with you."}
        feed={feed}
        playerMeta={(p) => {
          const st = view.status[p.id];
          const chips = fmt(view.stacks[p.id] ?? 0) + " chips";
          return st === "sitting-out" ? `${chips} · sitting out` : st === "busted" ? "Out of chips" : chips;
        }}
        playersFooter={
          isHost ? (
            <button className="btn sm ghost add-bot" onClick={() => openModal("chips")}>
              Manage chips
            </button>
          ) : null
        }
        menu={
          <>
            <button role="menuitemcheckbox" aria-checked={prefs.helpers} onClick={() => setPrefs({ helpers: !prefs.helpers })}>
              <span>Show hand names</span>
              <span className={"mini-switch" + (prefs.helpers ? " on" : "")} />
            </button>
            {isHost && <button role="menuitem" onClick={() => openModal("chips")}>Manage chips</button>}
            {myStatus === "sitting-out" ? (
              <button role="menuitem" onClick={() => run("sit-in", "You're back in")}>I'm back, deal me in</button>
            ) : (
              myStatus !== "busted" && <button role="menuitem" onClick={() => run("sit-out", "You'll sit out from the next hand")}>Sit out next hand</button>
            )}
            {settings.allowRebuy && myStatus === "busted" && <button role="menuitem" onClick={() => run("rebuy", "Chips added")}>Rebuy {fmt(settings.startingStack)} chips</button>}
          </>
        }
        stage={stage}
        dock={dock}
      />
      {chipsOpen && isHost && <ChipsModal room={room} view={view} />}
    </>
  );
}

/* ---------------------------------------------------------------- */

/** Winner announcements for the chat: who won, how much, with what (and any hand shown after it). */
function winFeed(hand: HandView, name: (id: string) => string, meId: string): (FeedItem & { sig: string })[] {
  const r = hand.result;
  if (!r) return [];
  const who = (id: string) => <b>{id === meId ? "You" : name(id)}</b>;
  const wins = hand.log.filter((e): e is Extract<LogEntry, { kind: "win" }> => e.kind === "win");
  const firstWinSeq = wins[0]?.seq ?? Infinity;
  const summary = summarizeResult(r);
  const out: (FeedItem & { sig: string })[] = [];
  const ids = [...new Set(wins.map((w) => w.playerId))];
  for (const id of ids) {
    const mine = wins.filter((w) => w.playerId === id);
    const amount = mine.reduce((a, w) => a + w.amount, 0);
    const handName = mine.find((w) => w.handName)?.handName ?? null;
    const cards = (r.shown[id] ?? null) as CardCode[] | null;
    const myPots = [...new Set(mine.map((w) => w.potIndex))].sort((a, b) => a - b);
    const hasSplitPot = myPots.some((i) => summary.splitPotIndices.has(i));
    const allUncontestedSide = !r.uncontested && mine.every((w) => w.handName === null);
    const potNote = summary.sidePotSplit
      ? myPots.map((i) => (i === 0 ? "Main pot" : `Side pot ${i}`)).join(" + ")
      : null;
    const notes = [
      `Hand #${hand.handNo}`,
      potNote,
      r.uncontested ? "everyone else folded" : allUncontestedSide ? "uncontested" : null,
      hasSplitPot ? "pot split" : null,
    ].filter(Boolean);
    const sig = `${amount}|${handName}|${cards?.join() ?? ""}|${notes.join("|")}`;
    out.push({
      key: `h${hand.handNo}-win-${id}`,
      ts: mine[0].ts,
      tone: "big",
      playerId: id,
      sig,
      node: (
        <>
          {who(id)} {id === meId ? "win" : "wins"} <em>{fmt(amount)}</em>
          {handName ? <> with {handName}</> : null}
          {cards && <span className="hand">{cards.map((c) => <MiniCard key={c} code={c} />)}</span>}
          <span className="note">{notes.join(" · ")}</span>
        </>
      ),
    });
  }
  // Hands turned face up by choice after the pot was given out.
  for (const e of hand.log) {
    if (e.kind !== "show" || e.seq < firstWinSeq || ids.includes(e.playerId)) continue;
    out.push({
      key: `h${hand.handNo}-show-${e.playerId}`,
      ts: e.ts,
      tone: "big",
      playerId: e.playerId,
      sig: e.cards.join(),
      node: (
        <>
          {who(e.playerId)} {e.playerId === meId ? "show" : "shows"} <span className="hand">{e.cards.map((c) => <MiniCard key={c} code={c} />)}</span> <em>{e.handName}</em>
          <span className="note">Hand #{hand.handNo}</span>
        </>
      ),
    });
  }
  return out;
}

/** Dealer button and blinds, in one row under the player's name, so revealed cards never cover them. */
function SeatTags({ pos, dealer, sb, bb }: { pos: { x: number; y: number }; dealer: boolean; sb: boolean; bb: boolean }) {
  return (
    <div className="seat-tags" style={{ left: pos.x + "%", top: `calc(${pos.y}% + 30px)` }}>
      {dealer && <span className="pos-tag dealer" title="Dealer button">D</span>}
      {sb && <span className="pos-tag sb" title="Small blind">SB</span>}
      {bb && <span className="pos-tag bb" title="Big blind">BB</span>}
    </div>
  );
}

function ResultCard({ hand, meId, players, nameOf }: { hand: HandView; meId: string; players: RoomPlayer[]; nameOf: (id: string) => string }) {
  const r = hand.result!;
  const summary = summarizeResult(r);
  const { totals, split, sidePotSplit, pots } = summary;
  const iWon = totals.some(([id]) => id === meId);
  const lead = r.winners.find((w) => w.id === totals[0][0]);
  const note = r.uncontested ? "everyone else folded" : lead?.handName ?? "";
  const winnerPlayers = totals
    .map(([id]) => players.find((p) => p.id === id))
    .filter((p): p is RoomPlayer => !!p)
    .slice(0, 3);
  const title = sidePotSplit
    ? iWon ? "You win a pot!" : "Main & side pots"
    : iWon && !split
      ? "You win!"
      : split
        ? totals.map(([id]) => nameOf(id)).join(" & ") + " split it"
        : `${nameOf(totals[0][0])} takes it`;
  return (
    <div className={"result-crest" + (iWon ? " is-me" : "")} aria-live="polite">
      {winnerPlayers.length > 0 && (
        <div className="crest-avatars" aria-hidden="true">
          {winnerPlayers.map((p) => (
            <Avatar key={p.id} name={p.name} avatar={p.avatar} className="crest-avatar" />
          ))}
        </div>
      )}
      <div className="crest-body">
        <h3 className="crest-main">{title}</h3>
        <p className="crest-meta">
          {sidePotSplit ? (
            pots.map((p, i) => {
              const amt = p.winners.reduce((a, w) => a + w.amount, 0);
              const who = p.winners.map((w) => nameOf(w.id)).join(" & ");
              const hand = p.uncontested ? "uncontested" : p.winners[0]?.handName ?? "";
              return (
                <span key={p.potIndex}>
                  {i > 0 && <span className="sep"> · </span>}
                  {p.label}: {who} <b>+{fmt(amt)}</b>
                  {p.split && <> (split)</>}
                  {hand && <> · {hand}</>}
                </span>
              );
            })
          ) : (
            <>
              {totals.map(([id, amt], i) => (
                <span key={id}>
                  {i > 0 && <span className="sep"> · </span>}
                  {split && <>{nameOf(id)} </>}
                  <b>+{fmt(amt)}</b>
                </span>
              ))}
              {note && (
                <>
                  <span className="sep">·</span>
                  <span>{note}</span>
                </>
              )}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Between hands: your own seat status, with the button to fix it (rebuy / come back). */
function SelfStatus({ view, meId }: { view: HoldemView; meId: string }) {
  const status = view.status[meId];
  const s = view.settings;
  const run = (type: string) => actions.command({ type }).catch((e: Error) => toast(e.message));
  if (status === "busted")
    return (
      <div className="self-status">
        <span>You're out of chips.</span>
        {s.allowRebuy ? <button className="btn sm" onClick={() => run("rebuy")}>Rebuy {fmt(s.startingStack)}</button> : <span className="muted">Rebuys are off.</span>}
      </div>
    );
  if (status === "sitting-out")
    return (
      <div className="self-status">
        <span>You're sitting out.</span>
        <button className="btn sm" onClick={() => run("sit-in")}>I'm back</button>
      </div>
    );
  return null;
}

function StatusCard({ view, room, meId, folded, toActName }: { view: HoldemView; room: RoomView; meId: string; folded: boolean; toActName: string | null }) {
  const status = view.status[meId];
  const s = view.settings;
  const isHost = room.hostId === meId;
  const run = (cmd: string) => actions.command({ type: cmd }).catch((e: Error) => toast(e.message));
  let title = "";
  let body = "";
  let btn: JSX.Element | null = null;
  if (folded) {
    title = "You folded";
    body = toActName ? `Waiting for ${toActName}.` : "Watch the rest of the hand.";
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
    body = "You need at least two players with chips.";
    btn = isHost ? (
      <button className="btn" onClick={() => actions.addBot().catch((e: Error) => toast(e.message))}><Icon name="bot" />Add a bot</button>
    ) : (
      <button className="btn" onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}><Icon name="link" />Copy invite link</button>
    );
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
      {view.phase === "idle" && <NextRound room={room} canDeal={view.canDeal} label="Deal" />}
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
