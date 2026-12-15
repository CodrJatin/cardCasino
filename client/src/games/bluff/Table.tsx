import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Card as CardCode, Rank } from "../../../../shared/cards";
import type { BluffLog, BluffView } from "../../../../shared/bluff/types";
import type { RoomView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { Card } from "../../components/Card";
import type { FeedItem } from "../../components/Feed";
import { NextRound } from "../../components/NextRound";
import { SeatPod } from "../../components/SeatPod";
import { Shuffle } from "../../components/Shuffle";
import { TableShell } from "../../components/TableShell";
import { seatPoint } from "../../lib/geometry";
import { usePortrait, useTicker } from "../../lib/hooks";
import { sfx } from "../../lib/sound";
import { actions, useStore } from "../../lib/store";
import { toast } from "../../lib/ui";
import { Actions } from "./Actions";
import { BurnMoment, Claim, Pile, RevealMoment, WinBurst, type RevealMomentData } from "./Centre";
import { bluffFeed } from "./feed";
import { cardsWord, countOf, rankName } from "./format";
import { Hand, handKeys } from "./Hand";
import "./bluff.css";

/* =====================================================================
   Bluff table
   ===================================================================== */

type Pt = { x: number; y: number };
interface Flight {
  id: number;
  from: Pt;
  to: Pt;
  n: number;
  delay: number;
}
interface SelfFly {
  id: number;
  items: { x: number; y: number; w: number; code: string }[];
  to: Pt;
}
interface BurnData {
  key: string;
  plays: { playerId: string; count: number }[];
  count: number;
  leaderId: string;
}

let uid = 0;
const CENTRE: Pt = { x: 50, y: 50 };

/** Seat badges from what each player did most recently this round. */
function seatBadges(log: BluffLog[]) {
  const m = new Map<string, { text: string; cls: string }>();
  const set = (id: string, text: string, cls: string) => !m.has(id) && m.set(id, { text, cls });
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.kind === "deal" || e.kind === "burn") break;
    if (e.kind === "win") set(e.playerId, "Winner", "bet");
    else if (e.kind === "reveal") set(e.playerId, e.truthful ? "Honest" : "Caught", e.truthful ? "call" : "allin");
    else if (e.kind === "call") {
      set(e.playerId, "Called", "bf-called");
      break;
    } else if (e.kind === "lead" || e.kind === "play") {
      set(e.playerId, `Played ${e.count}`, "bf-played");
      if (e.kind === "lead") break;
    } else if (e.kind === "pass") set(e.playerId, "Pass", "fold");
  }
  return m;
}

export function BluffTable({ room }: { room: RoomView }) {
  const raw = useStore((s) => s.game) as BluffView | null;
  const view = raw?.game === "bluff" ? raw : null;
  const meId = useStore((s) => s.me?.playerId) ?? "";
  const skew = useStore((s) => s.skew);
  const portrait = usePortrait();
  const tableRef = useRef<HTMLDivElement>(null);
  const pileRef = useRef<HTMLDivElement>(null);
  const handBoxRef = useRef<HTMLDivElement>(null);
  const [tableSize, setTableSize] = useState({ w: 900, h: 470 });

  useLayoutEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTableSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!view]);

  /* ---------- names (kept for players who leave mid-game) ---------- */
  const names = useRef(new Map<string, string>());
  room.players.forEach((p) => names.current.set(p.id, p.name));
  const nameOf = useCallback((id: string) => (id === meId ? "You" : names.current.get(id) ?? "A player who left"), [meId]);

  /* ---------- seats: only occupied seats, spread evenly, you at the bottom ---------- */
  const seated = useMemo(() => [...room.players].sort((a, b) => a.seat - b.seat), [room.players]);
  const myIdx = Math.max(0, seated.findIndex((p) => p.id === meId));
  const total = Math.max(2, seated.length);
  const posOf = useCallback(
    (id: string): Pt => {
      const i = seated.findIndex((p) => p.id === id);
      if (i < 0) return { x: 50, y: 50 };
      return seatPoint((i - myIdx + total) % total, total, "seat", portrait);
    },
    [seated, myIdx, total, portrait],
  );

  /* ---------- your hand + selection ---------- */
  const you = view?.you ?? null;
  const hand = (you?.hand ?? []) as CardCode[];
  const keys = useMemo(() => handKeys(hand), [hand.join()]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [claimRank, setClaimRank] = useState<Rank | null>(null);
  const rankTouched = useRef(false);
  const [busy, setBusy] = useState(false);
  const myTurn = !!view && view.phase === "playing" && view.turnId === meId && !!you;

  useEffect(() => {
    setSel((s) => {
      const keep = new Set([...s].filter((k) => keys.includes(k)));
      return keep.size === s.size ? s : keep;
    });
  }, [keys.join()]);

  const pickedCards = keys.map((k, i) => (sel.has(k) ? hand[i] : null)).filter(Boolean) as CardCode[];
  const pickedRank = pickedCards.length && pickedCards.every((c) => c[0] === pickedCards[0][0]) ? (pickedCards[0][0] as Rank) : null;

  // A new round (or a new turn) starts the rank choice afresh.
  useEffect(() => {
    rankTouched.current = false;
    setClaimRank(null);
  }, [view?.gameNo, view?.claim, myTurn]);
  // Picking cards of one rank suggests that rank, unless you've chosen one yourself.
  useEffect(() => {
    // Adding an odd card to a set keeps the suggestion (that's how you sneak one in).
    if (!rankTouched.current && (pickedRank || !pickedCards.length)) setClaimRank(pickedRank);
  }, [pickedRank, pickedCards.length, myTurn]);

  const toggle = (k: string) => {
    if (!view || view.phase === "over") return;
    setSel((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else {
        const max = you?.maxCards ?? 4;
        if (n.size >= max) {
          toast(`You can play up to ${max} cards at a time`);
          return s;
        }
        n.add(k);
      }
      return n;
    });
  };

  /* ---------- effects driven by new log entries ---------- */
  const [flights, setFlights] = useState<Flight[]>([]);
  const [moment, setMoment] = useState<RevealMomentData | null>(null);
  const [burn, setBurn] = useState<BurnData | null>(null);
  const [dealFrom, setDealFrom] = useState<{ x: number; y: number; key: number } | null>(null);
  const [selfFly, setSelfFly] = useState<SelfFly | null>(null);
  const selfFlyAt = useRef(0);
  const seen = useRef<{ game: number; stamp: number; seq: number } | null>(null);
  const prevView = useRef<BluffView | null>(null);

  useEffect(() => {
    if (!view) return;
    const prev = prevView.current;
    prevView.current = view;
    const stamp = view.log[0]?.ts ?? 0;
    const maxSeq = view.log.reduce((m, e) => Math.max(m, e.seq), 0);
    const last = seen.current;
    seen.current = { game: view.gameNo, stamp, seq: maxSeq };
    if (!last) return; // first view (fresh load / reconnect): no replay
    const sameGame = last.game === view.gameNo && last.stamp === stamp;
    const fresh = view.log.filter((e) => e.seq > (sameGame ? last.seq : 0));
    const add: Flight[] = [];

    for (const e of fresh) {
      switch (e.kind) {
        case "deal": {
          const t = tableRef.current?.getBoundingClientRect();
          if (t) setDealFrom({ x: t.left + t.width / 2, y: t.top + t.height / 2, key: Date.now() });
          seated
            .filter((p) => p.id !== meId)
            .forEach((p, i) => add.push({ id: ++uid, from: CENTRE, to: posOf(p.id), n: 3, delay: 150 + i * 110 }));
          for (let i = 0; i < 9; i++) sfx.card(0.15 + i * 0.1);
          setMoment(null);
          setBurn(null);
          break;
        }
        case "lead":
        case "play":
          if (e.playerId === meId && Date.now() - selfFlyAt.current < 4000) break;
          add.push({ id: ++uid, from: posOf(e.playerId), to: CENTRE, n: e.count, delay: 0 });
          for (let i = 0; i < Math.min(e.count, 4); i++) sfx.card(i * 0.06);
          break;
        case "pass":
          sfx.fold();
          break;
        case "call":
          sfx.place();
          break;
        case "reveal": {
          const call = view.log.find((x) => x.seq === e.seq - 1 && x.kind === "call") as Extract<BluffLog, { kind: "call" }> | undefined;
          const pick = view.log.find((x) => x.seq > e.seq && x.kind === "pickup") as Extract<BluffLog, { kind: "pickup" }> | undefined;
          setBurn(null);
          setMoment({
            key: `${view.gameNo}-${stamp}-${e.seq}`,
            callerId: call?.playerId ?? "",
            playerId: e.playerId,
            cards: e.cards,
            rank: e.rank,
            truthful: e.truthful,
            pickedUpBy: pick?.playerId ?? (e.truthful ? call?.playerId ?? "" : e.playerId),
            count: pick?.count ?? e.cards.length,
          });
          break;
        }
        case "burn":
          setBurn({ key: `${stamp}-${e.seq}`, plays: prev?.pilePlays.length ? prev.pilePlays : [{ playerId: "", count: Math.min(e.count, 4) }], count: e.count, leaderId: e.leaderId });
          sfx.fold();
          break;
        case "win":
          setTimeout(() => (e.playerId === meId ? sfx.win() : sfx.chip()), moment || fresh.some((x) => x.kind === "reveal") ? 2600 : 300);
          break;
      }
    }
    if (view.phase === "playing" && view.turnId === meId && (prev?.turnId !== meId || prev?.phase !== "playing")) sfx.turn();
    if (add.length) {
      setFlights((f) => [...f, ...add]);
      const ids = new Set(add.map((a) => a.id));
      setTimeout(() => setFlights((f) => f.filter((x) => !ids.has(x.id))), Math.max(...add.map((a) => a.delay)) + 900);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  /* ---------- moves ---------- */
  const run = async (a: unknown) => {
    if (busy) return false;
    setBusy(true);
    try {
      await actions.game(a);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const play = async () => {
    if (!you || !myTurn || busy) return;
    if (!pickedCards.length) return toast(`Pick 1–${you.maxCards} cards to play`);
    if (you.mustLead && !claimRank) return toast("Choose the rank you're claiming");
    const els = [...(handBoxRef.current?.querySelectorAll<HTMLElement>(".bf-slot .card.selected") ?? [])];
    const items = els.map((el, i) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, code: pickedCards[i] ?? "" };
    });
    selfFlyAt.current = Date.now();
    const cards = pickedCards.slice();
    const ok = await run({ type: "play", cards, rank: you.mustLead ? claimRank! : undefined });
    if (!ok) {
      selfFlyAt.current = 0;
      return;
    }
    setSel(new Set());
    const p = pileRef.current?.getBoundingClientRect() ?? tableRef.current?.getBoundingClientRect();
    if (p && items.length) {
      const id = ++uid;
      setSelfFly({ id, items, to: { x: p.left + p.width / 2, y: p.top + p.height / 2 } });
      items.forEach((_, i) => sfx.card(i * 0.06));
      setTimeout(() => setSelfFly((s) => (s?.id === id ? null : s)), 900);
    }
  };
  const pass = () => myTurn && you?.canPass && run({ type: "pass" });
  const call = () => myTurn && you?.canCall && run({ type: "call" });

  // Keyboard: Enter plays, P passes, B calls bluff (not while typing or on a focused control).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!myTurn || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t.closest("input, textarea, select, [role=dialog], [role=alertdialog], .menu")) return;
      const k = e.key.toLowerCase();
      if (k === "enter" && !t.closest("button, .card")) play();
      else if (k === "p") pass();
      else if (k === "b") call();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ---------- feed ---------- */
  const feedCache = useRef(new Map<string, FeedItem>());
  const feed = useMemo(() => (view ? bluffFeed(view, meId, nameOf, feedCache.current) : []), [view?.gameNo, view?.log.length, meId]);

  /* ---------- clock ---------- */
  const deadline = view?.turnDeadline ?? null;
  useTicker(!!deadline && view?.phase === "playing", 500);

  if (!view) return <Shuffle label="Taking your seat" sub={room.tableName} />;

  const badges = seatBadges(view.log);
  const countOfP = (id: string) => view.players.find((p) => p.id === id)?.count ?? 0;
  const turnName = view.turnId ? nameOf(view.turnId) : null;
  const secsLeft = deadline ? Math.max(0, Math.ceil((deadline - (Date.now() + skew)) / 1000)) : null;
  const last = view.lastPlay;
  const pendingWin = !!last && countOfP(last.playerId) === 0 && view.phase === "playing";
  const over = view.phase === "over";
  const winnerName = view.winnerId ? nameOf(view.winnerId) : "";
  const showWin = over && !!view.winnerId && !moment;

  /* ---------- status line ---------- */
  let status: ReactNode;
  let tone = "wait";
  if (view.phase === "dealing") status = "Dealing the cards…";
  else if (over) {
    tone = view.winnerId === meId ? "win" : "over";
    status = view.winnerId === meId ? <>You won game #{view.gameNo}!</> : <><b>{winnerName}</b> won game #{view.gameNo}</>;
  } else if (!you) status = "You're watching this one. You'll be dealt in next game.";
  else if (pendingWin && last!.playerId === meId) {
    tone = "alert";
    status = <>That was your last card. You win unless <b>{turnName}</b> calls bluff.</>;
  } else if (pendingWin && myTurn) {
    tone = "alert";
    status = <><b>{nameOf(last!.playerId)}</b> is out of cards. Call bluff now, or they win.</>;
  } else if (pendingWin) {
    tone = "alert";
    status = <><b>{nameOf(last!.playerId)}</b> is out of cards. <b>{turnName}</b> can call bluff.</>;
  } else if (myTurn && you.mustLead) {
    tone = "me";
    status = <>Your turn. Start a round: play 1–{you.maxCards} cards as any rank</>;
  } else if (myTurn) {
    tone = "me";
    status = you.canCall ? <>Your turn. Play cards as <em>{rankName(view.claim!)}</em>, pass, or call bluff</> : <>Your turn. Play cards as <em>{rankName(view.claim!)}</em> or pass</>;
  } else if (view.claim) status = <><b>{turnName}</b>’s turn · the claim is <em>{rankName(view.claim)}</em></>;
  else status = <><b>{turnName}</b> is starting a new round</>;

  /* ---------- centre ---------- */
  const leaderName = view.turnId === meId ? "Your lead" : turnName ? `${turnName} leads` : "";
  let claimEyebrow = "The claim";
  let claimSub = "";
  if (view.phase === "dealing") {
    claimEyebrow = `Game #${view.gameNo}`;
    claimSub = `${view.decks} deck${view.decks > 1 ? "s" : ""} · ${view.players.filter((p) => !p.waiting).length} players`;
  } else if (!view.claim) {
    claimEyebrow = "New round";
    claimSub = leaderName;
  } else {
    claimSub = `${cardsWord(view.pileCount)} in the pile`;
  }

  const stage = (
    <div className="table-wrap bf-felt-wrap" ref={tableRef}>
      <div className="felt" />
      {!showWin && (
        <div className={"bf-centre" + (moment || burn ? " hushed" : "")}>
          <Pile ref={pileRef} plays={view.pilePlays} gameNo={view.gameNo} live={!!last && !over} />
          <div className="bf-centre-info">
            <Claim rank={view.claim} eyebrow={claimEyebrow} sub={claimSub} dealing={view.phase === "dealing"} />
            {last && view.claim && !over && (
              <span className="bf-last" key={`${last.playerId}-${view.pileCount}`}>
                {last.playerId === meId ? "You" : nameOf(last.playerId)} · {countOf(last.count, last.rank)}
              </span>
            )}
          </div>
        </div>
      )}
      {showWin && <WinBurst name={winnerName} me={view.winnerId === meId} gameNo={view.gameNo} />}

      {seated.map((p) => {
        const vp = view.players.find((x) => x.id === p.id);
        const isMe = p.id === meId;
        const n = vp?.count ?? 0;
        const waiting = !vp || vp.waiting;
        const turn = view.phase === "playing" && view.turnId === p.id;
        const b = waiting ? { text: "Next game", cls: "status" } : badges.get(p.id) ?? null;
        const fan = Math.min(7, n === 0 ? 0 : 1 + Math.floor(n / 4));
        return (
          <SeatPod
            key={p.id}
            player={p}
            isMe={isMe}
            pos={posOf(p.id)}
            sub={waiting ? "Watching" : <span className={n <= 2 && !over ? "bf-low" : ""}>{cardsWord(n)}</span>}
            badge={b}
            turn={turn}
            deadline={turn ? deadline : null}
            turnSeconds={p.connected ? view.settings.turnSeconds : 20}
            skew={skew}
            timerKey={`${view.gameNo}-${view.turnId}-${view.log.length}`}
            className={"bf-seat" + (view.winnerId === p.id ? " winner" : "") + (waiting ? " idle" : "")}
          >
            {!isMe && fan > 0 && (
              <div className={"bf-fan" + (view.phase === "dealing" ? " dealing" : "")} aria-hidden="true">
                {Array.from({ length: fan }, (_, k) => (
                  <span key={k} style={{ ["--k" as string]: k - (fan - 1) / 2 } as CSSProperties}>
                    <Card code={null} />
                  </span>
                ))}
              </div>
            )}
          </SeatPod>
        );
      })}

      {flights.map((f) => (
        <div
          key={f.id}
          className="bf-flight"
          style={{ ["--fx" as string]: f.from.x + "%", ["--fy" as string]: f.from.y + "%", ["--tx" as string]: f.to.x + "%", ["--ty" as string]: f.to.y + "%", animationDelay: f.delay + "ms" } as CSSProperties}
        >
          {Array.from({ length: Math.min(f.n, 4) }, (_, k) => (
            <span key={k} style={{ ["--k" as string]: k } as CSSProperties}><Card code={null} /></span>
          ))}
        </div>
      ))}

      {burn && !moment && (
        <BurnMoment key={burn.key} plays={burn.plays} gameNo={view.gameNo} count={burn.count} leader={burn.leaderId === meId ? "your lead" : `${nameOf(burn.leaderId)} leads`} onDone={() => setBurn(null)} />
      )}
      {moment && (
        <RevealMoment
          key={moment.key}
          m={moment}
          meId={meId}
          nameOf={nameOf}
          to={(() => {
            const p = posOf(moment.pickedUpBy);
            return { x: ((p.x - 50) / 100) * tableSize.w, y: ((p.y - 50) / 100) * tableSize.h };
          })()}
          onDone={() => setMoment(null)}
        />
      )}
    </div>
  );

  /* ---------- dock ---------- */
  let side: ReactNode;
  if (over) {
    const standings = view.players.filter((p) => !p.waiting).sort((a, b) => a.count - b.count);
    side = (
      <div className="bf-over">
        <ol className="bf-standings" aria-label="Cards left">
          {standings.map((p) => {
            const rp = room.players.find((x) => x.id === p.id);
            return (
              <li key={p.id} className={p.id === view.winnerId ? "won" : ""}>
                <Avatar name={rp?.name ?? nameOf(p.id)} avatar={rp?.avatar ?? 0} />
                <span className="nm">{p.id === meId ? "You" : nameOf(p.id)}</span>
                <b>{p.id === view.winnerId ? "Winner" : cardsWord(p.count)}</b>
              </li>
            );
          })}
        </ol>
        <NextRound room={room} canDeal={view.canDeal} label="Deal a new game" blocked="Need at least 2 players" />
      </div>
    );
  } else if (you) {
    side = (
      <Actions
        view={view}
        you={you}
        picked={pickedCards.length}
        claimRank={claimRank}
        onRank={(r) => {
          rankTouched.current = true;
          setClaimRank(r);
        }}
        busy={busy}
        nameOf={nameOf}
        turnName={turnName}
        onPlay={play}
        onPass={pass}
        onCall={call}
      />
    );
  } else {
    side = (
      <div className="bf-actions waiting" role="status">
        <span className="pulse" />
        <span>You'll be dealt in when the next game starts.</span>
      </div>
    );
  }

  const dock = (
    <div className={"bf-dock" + (myTurn ? " my-turn" : "") + (over ? " over" : "")}>
      <div className={`bf-status tone-${tone}`} role="status" aria-live="polite">
        <span className="dot" />
        <span className="txt">{status}</span>
        {secsLeft !== null && view.phase === "playing" && (
          <span className={"secs" + (secsLeft <= 5 ? " low" : "")} aria-label={`${secsLeft} seconds left`}>
            {secsLeft}s
          </span>
        )}
      </div>
      <div className="bf-main">
        <div className="bf-hand-box" ref={handBoxRef} hidden={over && !hand.length}>
          {you && hand.length > 0 ? (
            <Hand cards={hand} selected={sel} onToggle={toggle} locked={over || view.phase === "dealing"} dealFrom={dealFrom} dim={over} />
          ) : (
            <div className={"bf-hand-empty" + (over ? " quiet" : "")}>{you ? (over ? "No cards left" : "No cards left in your hand") : "Your cards appear here next game"}</div>
          )}
        </div>
        <div className="bf-side">{side}</div>
      </div>
    </div>
  );

  const info = (
    <>
      <span>Game <b>#{view.gameNo}</b></span>
      <span><b>{view.decks}</b> deck{view.decks > 1 ? "s" : ""}</span>
      {view.claim && <span>Claim <b>{rankName(view.claim)}</b></span>}
    </>
  );

  return (
    <>
      <TableShell room={room} className="bluff-table" info={info} stage={stage} dock={dock} feed={feed} leaveWarning="Your cards leave the game with you." bots />
      {selfFly &&
        createPortal(
          <SelfFlight fly={selfFly} />,
          document.body,
        )}
    </>
  );
}

/** Your played cards leave the hand face up, turn face down and land on the pile. */
function SelfFlight({ fly }: { fly: SelfFly }) {
  const [down, setDown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDown(true), 30);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      {fly.items.map((it, i) => (
        <div
          key={`${fly.id}-${i}`}
          className="bf-selffly"
          style={
            {
              left: it.x,
              top: it.y,
              ["--card-w" as string]: it.w + "px",
              ["--tx" as string]: fly.to.x - (it.x + it.w / 2) + "px",
              ["--ty" as string]: fly.to.y - (it.y + it.w * 0.7) + "px",
              ["--i" as string]: i,
            } as CSSProperties
          }
        >
          <Card code={it.code} down={down} />
        </div>
      ))}
    </>
  );
}
