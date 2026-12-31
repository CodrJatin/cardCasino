import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { RANK_WORD, SUIT_NAME, isJoker, rankOf, rankValue, suitOf, type AnyCard, type Card as CardCode } from "../../../../shared/cards";
import type { JokerLog, JokerPlayerView, JokerView } from "../../../../shared/joker/types";
import type { RoomPlayer, RoomView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { Card, MiniCard } from "../../components/Card";
import { NextRound } from "../../components/NextRound";
import { SeatPod } from "../../components/SeatPod";
import { Shuffle } from "../../components/Shuffle";
import { TableShell } from "../../components/TableShell";
import { pct, seatPoint } from "../../lib/geometry";
import { useMedia, usePortrait } from "../../lib/hooks";
import { sfx } from "../../lib/sound";
import { actions, useStore } from "../../lib/store";
import { toast } from "../../lib/ui";
import { boxOf, useFlights, type Box } from "./Flights";
import { fanLayout, hash01, indexAt, ordinal, type FanLayout } from "./fan";
import { jokerFeed, rankPlural } from "./feed";
import "./joker.css";

/* =====================================================================
   Joker (Old Maid) table
   ===================================================================== */

export function JokerTable({ room }: { room: RoomView }) {
  const raw = useStore((s) => s.game) as JokerView | null;
  if (!raw || raw.game !== "joker") return <Shuffle label="Joker" sub={room.tableName} />;
  return <JokerGame room={room} view={raw} />;
}

const FLY_IN = 480;
const FLY_OUT = 480;
const HOLD = { plain: 760, pair: 820, joker: 1600 } as const;
const PAIRS_TOTAL = 26;

type GhostKind = "taken" | "matched";
interface Ghost {
  code: string;
  index: number;
  kind: GhostKind;
}
interface Reveal {
  key: number;
  code: AnyCard;
  kind: "plain" | "pair" | "joker";
}
interface HandBoxes {
  prev: Map<string, Box>;
  cur: Map<string, Box>;
  prevOrder: string[];
  curOrder: string[];
}

const cardName = (c: AnyCard) => (isJoker(c) ? "The joker" : `${RANK_WORD[rankOf(c as CardCode)]} of ${SUIT_NAME[suitOf(c as CardCode)]}`);
const sortKey = (c: AnyCard) => (isJoker(c) ? 99 : rankValue(c as CardCode) * 4 + "shdc".indexOf(suitOf(c as CardCode)));
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function useSize(ref: React.RefObject<HTMLElement>) {
  const [s, setS] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setS({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    setS({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [ref]);
  return s;
}

function JokerGame({ room, view }: { room: RoomView; view: JokerView }) {
  const meId = useStore((s) => s.me?.playerId) ?? "";
  const skew = useStore((s) => s.skew);
  const portrait = usePortrait();
  const short = useMedia("(max-height: 560px) and (orientation: landscape)");
  const phone = useMedia("(max-width: 560px)");
  const big = useMedia("(min-width: 1600px) and (min-height: 900px)");

  const stageRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const stage = useSize(stageRef);
  const wrap = useSize(wrapRef);
  const { layer: flightLayer, fly, clear: clearFlights } = useFlights();

  /* ---------- who sits where ---------- */
  const seated = useMemo(() => [...room.players].sort((a, b) => a.seat - b.seat), [room.players]);
  const myIdx = Math.max(0, seated.findIndex((p) => p.id === meId));
  const n = Math.max(seated.length, 2);
  const posOf = (id: string) => {
    const i = seated.findIndex((p) => p.id === id);
    return seatPoint(((i - myIdx) % n + n) % n, n, "seat", portrait);
  };
  const pv = (id: string): JokerPlayerView | undefined => view.players.find((p) => p.id === id);
  const nameOf = (id: string | null | undefined) => (id === meId ? "You" : room.players.find((p) => p.id === id)?.name ?? "Someone");

  const playing = view.phase === "playing";
  const myTurn = playing && view.turnId === meId && !!view.you?.canDraw;
  const target = view.targetId ? pv(view.targetId) : undefined;
  const iAmTarget = playing && view.targetId === meId;
  const me = pv(meId);

  /* ---------- your hand (with optimistic reordering) ---------- */
  const serverHand = (view.you?.hand ?? []) as string[];
  const serverKey = serverHand.join(",");
  const [local, setLocal] = useState<string[] | null>(null);
  useEffect(() => {
    setLocal((l) => (!l ? l : sameSet(l, serverHand) && l.join(",") !== serverKey ? l : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);
  const hand = local ?? serverHand;

  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [incoming, setIncoming] = useState<Set<string>>(() => new Set());
  const [fresh, setFresh] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [uhoh, setUhoh] = useState(0);
  const [pending, setPending] = useState<number | null>(null);
  const [shuffleKey, setShuffleKey] = useState(0);
  const [dealKey, setDealKey] = useState(0);
  const [seatFx, setSeatFx] = useState<Record<string, number>>({});
  const [pickShuffle, setPickShuffle] = useState(0);
  const pickFrom = useRef<Box | null>(null);
  const boxes = useRef<HandBoxes>({ prev: new Map(), cur: new Map(), prevOrder: [], curOrder: [] });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const items = useMemo(() => {
    const list: { code: string; ghost?: GhostKind }[] = hand.filter((c) => !ghosts.some((g) => g.code === c && g.kind === "matched")).map((code) => ({ code }));
    for (const g of [...ghosts].sort((a, b) => a.index - b.index)) list.splice(Math.min(g.index, list.length), 0, { code: g.code, ghost: g.kind });
    return list;
  }, [hand, ghosts]);

  /* ---------- anchors for flights ---------- */
  const q = (sel: string) => stageRef.current?.querySelector(sel) ?? null;
  const seatBox = (id: string, w = 26): Box | null => boxOf(q(`.jk-seat-${CSS.escape(id)} .avatar`), w);
  const heapBox = (): Box | null => {
    const el = q(".jk-heap") as HTMLElement | null;
    const w = el ? parseFloat(getComputedStyle(el).getPropertyValue("--card-w")) || 40 : 40;
    return boxOf(el, w);
  };
  const handCenter = (w = 40): Box | null => boxOf(dockRef.current?.querySelector(".jk-hand, .jk-dock-body") ?? null, w);
  const handNow = (code: string): Box | null => {
    const el = dockRef.current?.querySelector(`[data-jk-card="${code}"]`) as HTMLElement | null;
    return el ? boxOf(el, el.offsetWidth, Number(el.dataset.rot) || 0) : null;
  };
  const fallback = (): Box => ({ x: window.innerWidth / 2, y: window.innerHeight / 2, w: 40 });

  const pairIndex = (p: [string, string]) => view.discards.findIndex((d) => (d[0] === p[0] && d[1] === p[1]) || (d[0] === p[1] && d[1] === p[0]));
  const hide = (idx: number[]) => idx.length && setHidden((h) => new Set([...h, ...idx.filter((i) => i >= 0)]));
  const unhide = (idx: number[]) => setHidden((h) => {
    const s = new Set(h);
    idx.forEach((i) => s.delete(i));
    return s;
  });

  /** A face-up pair flies from `from` to the heap and lands there. */
  const flyPair = (pair: [string, string], from: Box | null, delay: number, fromB?: Box | null) => {
    const idx = pairIndex(pair);
    hide([idx]);
    const to = heapBox() ?? fallback();
    const a = from ?? fallback();
    const h = hash01(pair[0] + pair[1]);
    fly({ code: pair[0], from: a, to: { ...to, rot: (h - 0.5) * 60 }, delay, dur: 560, arc: 50, spin: 0, onStart: () => sfx.card() });
    fly({
      code: pair[1],
      from: fromB ?? a,
      to: { ...to, rot: (h - 0.5) * 60 + 12 },
      delay: delay + 70,
      dur: 560,
      arc: 60,
      onLand: () => {
        unhide([idx]);
        sfx.place();
      },
    });
  };

  /* ---------- turn sound ---------- */
  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) sfx.turn();
    wasMyTurn.current = myTurn;
    if (!myTurn) setPending(null);
  }, [myTurn]);

  /* ---------- effects driven by new log entries ---------- */
  const seen = useRef<{ game: number; seq: number } | null>(null);
  useLayoutEffect(() => {
    const maxSeq = view.log.reduce((m, e) => Math.max(m, e.seq), 0);
    if (!seen.current) {
      seen.current = { game: view.gameNo, seq: maxSeq }; // fresh load / reconnect: no replay
      return;
    }
    const sameGame = seen.current.game === view.gameNo;
    const fromSeq = sameGame ? seen.current.seq : -Infinity;
    seen.current = { game: view.gameNo, seq: maxSeq };
    const news = view.log.filter((e) => e.seq > fromSeq);
    if (!news.length) return;
    const prev = boxes.current;
    let pairsAt = 0;

    for (const e of news) handle(e);

    function handle(e: JokerLog) {
      switch (e.kind) {
        case "deal": {
          timers.current.forEach(clearTimeout);
          timers.current = [];
          clearFlights();
          setGhosts([]);
          setIncoming(new Set());
          setReveal(null);
          setPending(null);
          setFresh(null);
          setHidden(new Set());
          setDealKey((k) => k + 1);
          const from = heapBox() ?? fallback();
          const ids = view.players.filter((p) => !p.waiting).map((p) => p.id);
          const rounds = ids.length > 5 ? 2 : 3;
          let k = 0;
          for (let r = 0; r < rounds; r++) {
            for (const id of ids) {
              const to = id === meId ? handCenter(40) : seatBox(id, 22);
              if (!to) continue;
              fly({ code: null, from: { ...from, w: 30 }, to: { ...to, rot: (hash01(id, r) - 0.5) * 30 }, delay: k * 55, dur: 420, arc: 30, fade: id !== meId });
              if (k % 3 === 0) sfx.card(k * 0.055);
              k++;
            }
          }
          pairsAt = 700 + k * 20;
          break;
        }
        case "opening-pairs": {
          const from = e.playerId === meId ? handCenter(46) : seatBox(e.playerId, 26);
          const delay = pairsAt;
          const shown = e.pairs.slice(0, 3);
          shown.forEach((p, i) => flyPair(p, from, delay + i * 120));
          // Extra pairs just appear on the heap when this player's last flight lands.
          const rest = e.pairs.slice(3).map(pairIndex);
          hide(rest);
          later(delay + shown.length * 120 + 620, () => unhide(rest));
          pairsAt += 160 + shown.length * 60;
          break;
        }
        case "draw":
          onDraw(e);
          break;
        case "shuffle":
          // Only the shuffler and the player about to draw from them hear it.
          if (e.playerId === meId || (view.turnId === meId && view.targetId === e.playerId)) sfx.shuffle();
          if (e.playerId === meId) setShuffleKey((k) => k + 1);
          else {
            setSeatFx((s) => ({ ...s, [e.playerId]: e.seq }));
            if (view.targetId === e.playerId && view.turnId === meId) setPickShuffle(e.seq);
          }
          break;
        case "safe":
          if (e.playerId === meId) later(500, () => sfx.win());
          break;
        case "lose":
          later(700, () => (e.playerId === meId ? sfx.fold() : me?.place ? sfx.win() : undefined));
          break;
      }
    }

    function onDraw(e: Extract<JokerLog, { kind: "draw" }>) {
      const ld = view.lastDraw && view.lastDraw.seq === e.seq ? view.lastDraw : null;
      const card = ld?.card ?? null;

      if (e.playerId === meId && card) {
        // You drew: the card flies up and turns over in front of you.
        const drawn: AnyCard = card;
        const kind: Reveal["kind"] = isJoker(card) ? "joker" : e.paired ? "pair" : "plain";
        const from = pickFrom.current ?? seatBox(e.fromId, 30) ?? fallback();
        pickFrom.current = null;
        setPending(null);
        const spotEl = q(".jk-reveal-spot") as HTMLElement | null;
        const spot = boxOf(spotEl, spotEl?.offsetWidth) ?? fallback();
        const matched = e.paired ? (e.paired[0] === card ? e.paired[1] : e.paired[0]) : null;
        if (matched) {
          const index = prev.prevOrder.indexOf(matched);
          setGhosts((g) => [...g.filter((x) => x.code !== matched), { code: matched, index: index < 0 ? 0 : index, kind: "matched" }]);
          hide([pairIndex(e.paired!)]);
        } else setIncoming((s) => new Set(s).add(card));
        const key = e.seq;
        fly({
          code: card,
          from,
          to: spot,
          flip: "reveal",
          dur: FLY_IN,
          arc: 70,
          cls: "lead",
          onStart: () => sfx.card(),
          onLand: () => {
            setReveal({ key, code: card, kind });
            if (kind === "joker") {
              setUhoh((u) => u + 1);
              sfx.fold();
            }
            if (kind === "pair") sfx.place();
            later(HOLD[kind], settle);
          },
        });
        // After the reveal: the pair goes to the pile, or the card goes into your hand.
        function settle() {
          const got = drawn;
          setReveal((r) => (r?.key === key ? null : r));
          if (matched && e.paired) {
            const idx = pairIndex(e.paired);
            const mb = handNow(matched);
            setGhosts((g) => g.filter((x) => x.code !== matched));
            const to = heapBox() ?? fallback();
            const h = hash01(e.paired[0] + e.paired[1]);
            fly({ code: got, from: spot, to: { ...to, rot: (h - 0.5) * 60 }, dur: FLY_OUT, arc: 40, onStart: () => sfx.card() });
            fly({
              code: matched,
              from: mb ?? spot,
              to: { ...to, rot: (h - 0.5) * 60 + 12 },
              delay: 60,
              dur: FLY_OUT + 60,
              arc: 70,
              onLand: () => {
                unhide([idx]);
                sfx.place();
              },
            });
          } else {
            const to = handNow(got);
            fly({
              code: got,
              from: spot,
              to: to ?? handCenter(spot.w * 0.5) ?? fallback(),
              dur: FLY_OUT,
              arc: -20,
              fade: !to,
              onStart: () => sfx.card(),
              onLand: () => {
                setIncoming((s) => {
                  const x = new Set(s);
                  x.delete(got);
                  return x;
                });
                if (to) {
                  setFresh(got);
                  later(2400, () => setFresh((f) => (f === got ? null : f)));
                }
              },
            });
          }
        }
        return;
      }

      if (e.fromId === meId && card) {
        // Someone took one of your cards: it lifts out of your hand and flies to them.
        const was = prev.prev.get(card);
        const index = prev.prevOrder.indexOf(card);
        if (index >= 0) {
          setGhosts((g) => [...g.filter((x) => x.code !== card), { code: card, index, kind: "taken" }]);
          later(720, () => setGhosts((g) => g.filter((x) => !(x.code === card && x.kind === "taken"))));
        }
        setIncoming((s) => {
          if (!s.has(card)) return s;
          const x = new Set(s);
          x.delete(card);
          return x;
        });
        const to = seatBox(e.playerId, 26) ?? fallback();
        const from = was ? { ...was, y: was.y - was.w * 0.35 } : handCenter(40) ?? fallback();
        fly({ code: card, from, to, flip: "hide", dur: 640, arc: 60, fade: true, cls: "taken", onStart: () => sfx.card() });
        if (e.paired) flyPair(e.paired, seatBox(e.playerId, 30), 680);
        return;
      }

      // Two other players: a card back crosses the table.
      const from = seatBox(e.fromId, 26);
      const to = e.playerId === meId ? handCenter(40) : seatBox(e.playerId, 26);
      if (from && to) fly({ code: null, from, to, dur: 600, arc: 46, fade: true, onStart: () => sfx.card() });
      setSeatFx((s) => ({ ...s, [e.fromId]: e.seq }));
      if (e.paired) flyPair(e.paired, to, 640);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  /* ---------- actions ---------- */
  const pick = (index: number, from: Box | null) => {
    if (!myTurn || pending !== null) return;
    pickFrom.current = from;
    setPending(index);
    actions.game({ type: "draw", index }).catch((e: Error) => {
      pickFrom.current = null;
      setPending(null);
      toast(e.message);
    });
  };
  // Shuffle cooldown (the server allows one per 1.5 s and 3 between draws).
  const [shuffleCooling, setShuffleCooling] = useState(false);
  const coolTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(coolTimer.current), []);
  const shufflesSinceDraw = useMemo(() => {
    let n = 0;
    for (let i = view.log.length - 1; i >= 0; i--) {
      const e = view.log[i];
      if (e.kind === "draw" || e.kind === "deal") break;
      if (e.kind === "shuffle" && e.playerId === meId) n++;
    }
    return n;
  }, [view.log, meId]);
  const shuffleSpent = shufflesSinceDraw >= 3;
  const doShuffle = () => {
    if (shuffleCooling || shuffleSpent) return;
    setLocal(null);
    setShuffleCooling(true);
    clearTimeout(coolTimer.current);
    coolTimer.current = setTimeout(() => setShuffleCooling(false), 1600);
    actions.game({ type: "shuffle" }).catch(() => {});
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = hand.slice();
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    setLocal(next);
    actions.game({ type: "move", from, to }).catch((e: Error) => {
      setLocal(null);
      toast(e.message);
    });
  };
  const sortHand = async () => {
    const goal = [...hand].sort((a, b) => sortKey(a as AnyCard) - sortKey(b as AnyCard));
    if (goal.join() === hand.join()) return;
    setLocal(goal);
    const work = hand.slice();
    try {
      for (let t = 0; t < goal.length; t++) {
        const i = work.indexOf(goal[t]);
        if (i === t) continue;
        const [c] = work.splice(i, 1);
        work.splice(t, 0, c);
        await actions.game({ type: "move", from: i, to: t });
      }
    } catch (e) {
      setLocal(null);
      toast((e as Error).message);
    }
  };

  /* ---------- sizes ---------- */
  const handW = short ? 46 : portrait ? (phone ? 60 : 78) : big ? 104 : 88;
  const pickW = short ? 56 : portrait ? (phone ? 66 : 92) : big ? 120 : 100;
  const pickAvail = portrait ? Math.min(stage.w - 20, wrap.w * 0.86) : short ? Math.min(stage.w - 40, wrap.w * 0.8) : Math.min(stage.w - 40, wrap.w * 0.68);

  /* ---------- status line ---------- */
  const tName = <b>{nameOf(view.targetId)}</b>;
  let status: ReactNode;
  if (view.phase === "dealing") status = "Dealing… pairs go straight to the pile";
  else if (view.phase === "over") {
    status = view.loserId === meId ? "You're left holding the joker" : me?.place ? <>You finished <b>{ordinal(me.place)}</b></> : view.loserId ? <><b>{nameOf(view.loserId)}</b> is left holding the joker</> : "Game over";
  } else if (!view.you || me?.waiting) status = "You'll be dealt in next game";
  else if (myTurn) status = <>Your turn — take a card from {tName}</>;
  else if (iAmTarget) status = <><b>{nameOf(view.turnId)}</b> is taking a card from you</>;
  else if (me?.place) status = <>You're safe ({ordinal(me.place)}) · <b>{nameOf(view.turnId)}</b> takes from {tName}</>;
  else status = <><b>{nameOf(view.turnId)}</b> is taking a card from {tName}</>;

  const holding = view.players.filter((p) => !p.waiting && p.count > 0).length;
  const info = (
    <>
      <span>Game <b>#{view.gameNo}</b></span>
      {view.phase !== "over" && <span><b>{holding}</b> still holding cards</span>}
    </>
  );

  /* ---------- turn arrow ---------- */
  let arrow: ReactNode = null;
  if (playing && view.turnId && view.targetId && wrap.w) {
    const a = posOf(view.targetId);
    const b = posOf(view.turnId);
    const A = { x: (a.x / 100) * wrap.w, y: (a.y / 100) * wrap.h };
    const B = { x: (b.x / 100) * wrap.w, y: (b.y / 100) * wrap.h };
    const C0 = { x: wrap.w / 2, y: wrap.h / 2 };
    const M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    const C = { x: M.x + (C0.x - M.x) * 0.55, y: M.y + (C0.y - M.y) * 0.55 };
    const trim = (P: { x: number; y: number }, d: number) => {
      const dx = C.x - P.x;
      const dy = C.y - P.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: P.x + (dx / len) * d, y: P.y + (dy / len) * d };
    };
    const gap = portrait ? 40 : 52;
    const S = trim(A, gap);
    const E = trim(B, gap);
    arrow = (
      <svg className={"jk-arrow" + (myTurn ? " mine" : iAmTarget ? " at-me" : "")} width={wrap.w} height={wrap.h} aria-hidden="true">
        <defs>
          <marker id="jk-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M1 1 L8 5 L1 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <path key={`${view.turnId}-${view.targetId}`} d={`M${S.x} ${S.y} Q${C.x} ${C.y} ${E.x} ${E.y}`} markerEnd="url(#jk-head)" />
      </svg>
    );
  }

  /* ---------- stage ---------- */
  const stageNode = (
    <div className={"jk-stage" + (portrait ? " is-portrait" : "") + (myTurn ? " is-picking" : "") + (uhoh ? " uhoh-" + (uhoh % 2) : "")} ref={stageRef}>
      <div className={"jk-wrap" + (portrait ? " portrait" : "")} ref={wrapRef}>
        <div className="felt"><div className="felt-mark">cardCasino</div></div>
        <Heap discards={view.discards} hidden={hidden} />
        {arrow}
        {seated.map((p) => (
          <JokerSeat
            key={p.id}
            p={p}
            v={pv(p.id)}
            isMe={p.id === meId}
            pos={posOf(p.id)}
            view={view}
            skew={skew}
            fx={seatFx[p.id]}
          />
        ))}
      </div>
      <div className="jk-reveal-spot" aria-hidden="true" />
      {myTurn && target && (
        <PickFan
          key={`${view.gameNo}-${view.lastDraw?.seq ?? 0}`}
          target={room.players.find((p) => p.id === target.id)}
          count={target.count}
          maxW={pickW}
          avail={Math.max(220, pickAvail)}
          pending={pending}
          shuffleKey={pickShuffle}
          deadline={view.turnDeadline}
          turnSeconds={view.settings.turnSeconds}
          skew={skew}
          onPick={pick}
        />
      )}
      {reveal && <RevealCard r={reveal} />}
      {view.phase === "over" && <OverPanel view={view} room={room} meId={meId} />}
    </div>
  );

  /* ---------- dock ---------- */
  const showTools = !!view.you && hand.length > 1 && (playing || view.phase === "dealing");
  const dock = (
    <div className={"jk-dock" + (iAmTarget ? " is-target" : "") + (myTurn ? " is-turn" : "")} ref={dockRef}>
      <div className="jk-dock-head">
        <p className="jk-status" role="status">{status}</p>
        {showTools && (
          <div className="jk-tools">
            <button className="btn sm ghost" onClick={sortHand} title="Sort your cards by rank">Sort</button>
            <button
              className={"btn sm" + (shuffleCooling ? " is-cooling" : "")}
              onClick={doShuffle}
              disabled={shuffleCooling || shuffleSpent}
              title={shuffleSpent ? "You can shuffle again after the next card is taken" : "Shuffle your hand so nobody can track a card"}
              aria-label="Shuffle your hand"
            >
              <ShuffleIcon /> <span className="lbl">Shuffle</span>
            </button>
          </div>
        )}
      </div>
      <div className="jk-dock-body">
        {view.phase === "over" ? (
          <NextRound room={room} canDeal={view.canDeal} autoDeal={view.autoDeal} label="Deal a new game" />
        ) : view.you && items.length > 0 ? (
          <MyHand
            items={items}
            maxW={handW}
            incoming={incoming}
            fresh={fresh}
            shuffleKey={shuffleKey}
            dealKey={dealKey}
            exposed={iAmTarget}
            onMove={move}
            boxes={boxes}
          />
        ) : view.you && me?.place ? (
          <div className="jk-safe-note">
            <span className="jk-safe-mark">{ordinal(me.place)}</span>
            No cards left — you're safe
          </div>
        ) : (
          <div className="jk-safe-note muted">{view.phase === "dealing" ? "Dealing…" : "Watching this game"}</div>
        )}
      </div>
    </div>
  );

  const feed = useMemo(() => jokerFeed(view, room, meId), [view.log, view.gameNo, room.players, meId]);

  return (
    <>
      <TableShell
        room={room}
        className="joker-table"
        info={info}
        stage={stageNode}
        dock={dock}
        feed={feed}
        bots
        leaveWarning={playing && hand.length ? "Your cards go to the next player." : undefined}
      />
      {flightLayer}
    </>
  );
}

/* =====================================================================
   Seat
   ===================================================================== */

function JokerSeat({ p, v, isMe, pos, view, skew, fx }: { p: RoomPlayer; v?: JokerPlayerView; isMe: boolean; pos: { x: number; y: number }; view: JokerView; skew: number; fx?: number }) {
  const playing = view.phase === "playing";
  const waiting = !v || v.waiting;
  const turn = playing && view.turnId === p.id;
  const isTarget = playing && view.targetId === p.id;
  const loser = view.loserId === p.id;
  const count = v?.count ?? 0;
  const safe = !!v?.place;

  let sub: ReactNode;
  if (waiting) sub = "Next game";
  else if (loser) sub = "Has the joker";
  else if (safe) sub = `Safe · ${ordinal(v!.place!)}`;
  else sub = `${count} ${count === 1 ? "card" : "cards"}`;

  const below = pos.y < 42;
  const cls = [
    "jk-seat",
    `jk-seat-${CSS.escape(p.id)}`,
    isTarget && "is-target",
    safe && "is-safe",
    loser && "is-loser",
    waiting && "is-waiting",
    below && "fan-below",
  ].filter(Boolean).join(" ");

  const backs = Math.min(count, 7);
  return (
    <SeatPod
      player={p}
      isMe={isMe}
      pos={pos}
      sub={sub}
      turn={turn}
      deadline={turn ? view.turnDeadline : null}
      turnSeconds={view.settings.turnSeconds}
      skew={skew}
      timerKey={`${view.gameNo}-${view.turnId}-${view.lastDraw?.seq ?? 0}`}
      className={cls}
    >
      {!isMe && (
        <div className={"jk-backs" + (backs ? "" : " empty")} key={fx ?? 0} data-fx={fx ? "1" : undefined}>
          {Array.from({ length: backs }, (_, i) => {
            const mid = (backs - 1) / 2;
            return <Card key={i} code={null} style={{ ["--i" as string]: i, ["--r" as string]: `${(i - mid) * 9}deg`, ["--o" as string]: `${(i - mid) * 7}px` } as CSSProperties} />;
          })}
        </div>
      )}
    </SeatPod>
  );
}

/* =====================================================================
   Discard heap: every thrown-away pair, face up, in a messy pile
   ===================================================================== */

function Heap({ discards, hidden }: { discards: [CardCode, CardCode][]; hidden: Set<number> }) {
  const start = Math.max(0, discards.length - 20);
  const out = discards.length - [...hidden].filter((i) => i < discards.length).length;
  return (
    <div className="jk-heap-zone">
      <div className="jk-heap">
        {discards.slice(start).map((p, k) => {
          const i = start + k;
          if (hidden.has(i)) return null;
          const key = p[0] + p[1];
          const h1 = hash01(key, 1);
          const h2 = hash01(key, 2);
          const h3 = hash01(key, 3);
          const st = {
            ["--x" as string]: (h2 - 0.5) * 2.3,
            ["--y" as string]: (h3 - 0.5) * 1.1,
            ["--r" as string]: `${(h1 - 0.5) * 60}deg`,
            zIndex: i,
          } as CSSProperties;
          return (
            <div className="jk-pair" key={key} style={st}>
              <Card code={p[0]} />
              <Card code={p[1]} />
            </div>
          );
        })}
      </div>
      <div className={"jk-heap-count" + (out ? "" : " empty")}>
        {out ? <><b>{out}</b> of {PAIRS_TOTAL} pairs out</> : "Pairs land here"}
      </div>
    </div>
  );
}

/* =====================================================================
   The hand you pick from (your turn)
   ===================================================================== */

function PickFan({
  target,
  count,
  maxW,
  avail,
  pending,
  shuffleKey,
  deadline,
  turnSeconds,
  skew,
  onPick,
}: {
  target?: RoomPlayer;
  count: number;
  maxW: number;
  avail: number;
  pending: number | null;
  shuffleKey: number;
  deadline: number | null;
  turnSeconds: number;
  skew: number;
  onPick: (index: number, from: Box | null) => void;
}) {
  const L = useMemo(() => fanLayout(count, avail, maxW, 0.3, 0.6, 1.25), [count, avail, maxW]);
  const fanRef = useRef<HTMLDivElement>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [touch, setTouch] = useState(false);
  const [riffle, setRiffle] = useState(false);
  const st = useRef<{ id: number; start: number; wasArmed: boolean; moved: boolean; mouse: boolean } | null>(null);
  const pad = L.w * 0.34;

  useEffect(() => {
    if (!shuffleKey) return;
    setArmed(null);
    setRiffle(true);
    const t = setTimeout(() => setRiffle(false), 650);
    return () => clearTimeout(t);
  }, [shuffleKey]);

  const idxAt = (clientX: number) => {
    const r = fanRef.current!.getBoundingClientRect();
    return indexAt(L, clientX - r.left);
  };
  const take = (i: number) => {
    if (pending !== null) return;
    const el = fanRef.current?.querySelector(`[data-jk-pick="${i}"]`) as HTMLElement | null;
    const s = L.slots[i];
    onPick(i, el ? boxOf(el, L.w, s?.rot ?? 0) : null);
  };

  let timer: ReactNode = null;
  if (deadline && turnSeconds) {
    const remaining = Math.max(0, (deadline - (Date.now() + skew)) / 1000);
    const total = Math.max(remaining, turnSeconds);
    timer = <i className="jk-timer" style={{ animationDuration: `${total}s`, animationDelay: `-${total - remaining}s` }} />;
  }

  const hint = pending !== null ? "Taking it…" : touch && armed !== null ? "Tap it again to take it" : touch ? "Tap a card, then tap again to take it" : "Choose any card";

  return (
    <div className={"jk-pick" + (pending !== null ? " is-pending" : "")} role="group" aria-label={`Take a card from ${target?.name ?? "the next player"}`}>
      <div className="jk-pick-head">
        {target && <Avatar name={target.name} avatar={target.avatar} />}
        <span>
          <b>{target?.name ?? "Next player"}</b> <small>{count} {count === 1 ? "card" : "cards"}</small>
        </span>
        {timer && <span className="jk-timer-track">{timer}</span>}
      </div>
      <div
        ref={fanRef}
        className={"jk-fan" + (riffle ? " is-riffling" : "")}
        style={{ width: avail, height: L.height + pad, ["--card-w" as string]: `${L.w}px` } as CSSProperties}
        onPointerDown={(e) => {
          if (pending !== null) return;
          const mouse = e.pointerType === "mouse";
          setTouch(!mouse);
          const i = idxAt(e.clientX);
          st.current = { id: e.pointerId, start: i, wasArmed: armed === i, moved: false, mouse };
          setArmed(i);
          capture(e.currentTarget as HTMLElement, e.pointerId);
        }}
        onPointerMove={(e) => {
          if (pending !== null) return;
          const s = st.current;
          if (!s) {
            if (e.pointerType === "mouse") setArmed(idxAt(e.clientX));
            return;
          }
          if (s.id !== e.pointerId) return;
          const i = idxAt(e.clientX);
          if (i !== s.start) s.moved = true;
          setArmed(i);
        }}
        onPointerUp={(e) => {
          const s = st.current;
          st.current = null;
          if (!s || s.id !== e.pointerId || pending !== null) return;
          const i = idxAt(e.clientX);
          if (s.mouse ? !s.moved : s.wasArmed && !s.moved) take(i);
        }}
        onPointerCancel={() => (st.current = null)}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && !st.current) setArmed(null);
        }}
      >
        {L.slots.map((s, i) => {
          const d = armed === null ? 99 : Math.abs(i - armed);
          const state = pending === i ? "is-pending" : pending !== null ? "is-other" : d === 0 ? "is-armed" : d === 1 ? "is-near" : "";
          return (
            <div
              key={i}
              className={"jk-pslot " + state}
              data-jk-pick={i}
              tabIndex={0}
              role="button"
              aria-label={`Card ${i + 1} of ${count}`}
              style={{ left: s.x - L.w / 2, top: pad + s.y, zIndex: i, ["--rot" as string]: `${s.rot}deg`, ["--i" as string]: i } as CSSProperties}
              onFocus={() => setArmed(i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  take(i);
                } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  const j = Math.max(0, Math.min(count - 1, i + (e.key === "ArrowLeft" ? -1 : 1)));
                  (fanRef.current?.querySelector(`[data-jk-pick="${j}"]`) as HTMLElement | null)?.focus();
                }
              }}
            >
              <Card code={null} />
            </div>
          );
        })}
      </div>
      <p className="jk-pick-hint" aria-live="polite">{hint}</p>
    </div>
  );
}

/* =====================================================================
   Your hand
   ===================================================================== */

function MyHand({
  items,
  maxW,
  incoming,
  fresh,
  shuffleKey,
  dealKey,
  exposed,
  onMove,
  boxes,
}: {
  items: { code: string; ghost?: GhostKind }[];
  maxW: number;
  incoming: Set<string>;
  fresh: string | null;
  shuffleKey: number;
  dealKey: number;
  exposed: boolean;
  onMove: (from: number, to: number) => void;
  boxes: React.MutableRefObject<HandBoxes>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { w: width } = useSize(ref);
  const n = items.length;
  const L: FanLayout = useMemo(() => fanLayout(n, width || 320, maxW, 0.4, 0.72, 0.8), [n, width, maxW]);
  const pad = L.w * 0.24;
  const [drag, setDrag] = useState<{ code: string; from: number; dx: number } | null>(null);
  const dr = useRef<{ code: string; from: number; x0: number; id: number; on: boolean } | null>(null);
  const [fx, setFx] = useState<"" | "is-shuffling" | "is-dealing">("");
  const hasGhost = items.some((it) => it.ghost);

  useEffect(() => {
    if (!shuffleKey) return;
    setFx("is-shuffling");
    const t = setTimeout(() => setFx(""), 700);
    return () => clearTimeout(t);
  }, [shuffleKey]);
  useEffect(() => {
    if (!dealKey) return;
    setFx("is-dealing");
    const t = setTimeout(() => setFx(""), 1600);
    return () => clearTimeout(t);
  }, [dealKey]);

  // Positions with the dragged card moved to where it would drop.
  let order = items;
  let dropAt = -1;
  if (drag) {
    dropAt = Math.max(0, Math.min(n - 1, Math.round(drag.from + drag.dx / Math.max(L.step, 1))));
    order = items.slice();
    const [c] = order.splice(drag.from, 1);
    order.splice(dropAt, 0, c);
  }
  const keyOf = (it: { code: string; ghost?: GhostKind }) => (it.ghost === "taken" ? `g-${it.code}` : it.code);
  const at = new Map(order.map((it, i) => [keyOf(it), i]));
  const realIndex = new Map(items.filter((it) => it.ghost !== "taken").map((it, i) => [it.code, i]));

  // Where each card is on screen (for flights). Keep the previous layout too: cards that just left are animated from it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cur = new Map<string, Box>();
    const curOrder: string[] = [];
    items.forEach((it, i) => {
      if (it.ghost === "taken") return;
      const s = L.slots[i];
      if (!s) return;
      cur.set(it.code, { x: r.left + s.x, y: r.top + pad + s.y + L.w * 0.7, w: L.w, rot: s.rot });
      curOrder.push(it.code);
    });
    boxes.current = { prev: boxes.current.cur, cur, prevOrder: boxes.current.curOrder, curOrder };
  });

  // Stable DOM order (by code) so focus survives reordering; stacking comes from z-index.
  const dom = [...items].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));

  const focusAt = (i: number) => {
    const it = order[i];
    if (!it) return;
    (ref.current?.querySelector(`[data-jk-card="${it.code}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <div
      ref={ref}
      className={["jk-hand", fx, exposed && "is-exposed", drag && "is-dragging"].filter(Boolean).join(" ")}
      style={{ height: L.height + pad, ["--card-w" as string]: `${L.w}px` } as CSSProperties}
      aria-label="Your cards"
    >
      {dom.map((it) => {
        const k = keyOf(it);
        const i = at.get(k) ?? 0;
        const s = L.slots[i] ?? { x: 0, y: 0, rot: 0 };
        const dragging = drag?.code === it.code && !it.ghost;
        const left = dragging ? L.slots[drag!.from].x - L.w / 2 + drag!.dx : s.x - L.w / 2;
        const st = {
          left,
          top: pad + s.y,
          zIndex: dragging ? 200 : i,
          ["--rot" as string]: `${dragging ? 0 : s.rot}deg`,
          ["--i" as string]: i,
        } as CSSProperties;
        if (it.ghost === "taken") return <div key={k} className="jk-slot ghost-taken" style={st} aria-hidden="true" />;
        const joker = isJoker(it.code);
        const cls = [
          "jk-slot",
          it.ghost === "matched" && "is-matched",
          incoming.has(it.code) && "is-incoming",
          fresh === it.code && "is-fresh",
          joker && "is-joker",
          dragging && "is-drag",
        ].filter(Boolean).join(" ");
        const ri = realIndex.get(it.code) ?? i;
        return (
          <div
            key={k}
            className={cls}
            style={st}
            data-jk-card={it.code}
            data-rot={s.rot}
            tabIndex={0}
            aria-label={`${cardName(it.code as AnyCard)}, ${ri + 1} of ${n}. Shift and arrow keys move it.`}
            onPointerDown={(e) => {
              if (hasGhost || it.ghost || e.button !== 0) return;
              dr.current = { code: it.code, from: ri, x0: e.clientX, id: e.pointerId, on: false };
              capture(e.currentTarget as HTMLElement, e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = dr.current;
              if (!d || d.id !== e.pointerId) return;
              const dx = e.clientX - d.x0;
              if (!d.on && Math.abs(dx) < 6) return;
              d.on = true;
              setDrag({ code: d.code, from: d.from, dx });
            }}
            onPointerUp={(e) => {
              const d = dr.current;
              dr.current = null;
              if (!d || d.id !== e.pointerId || !d.on) return;
              const to = Math.max(0, Math.min(n - 1, Math.round(d.from + (e.clientX - d.x0) / Math.max(L.step, 1))));
              setDrag(null);
              if (to !== d.from) onMove(d.from, to);
            }}
            onPointerCancel={() => {
              dr.current = null;
              setDrag(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const j = Math.max(0, Math.min(n - 1, ri + (e.key === "ArrowLeft" ? -1 : 1)));
              if (e.shiftKey && !hasGhost) onMove(ri, j);
              else focusAt(j);
            }}
          >
            <Card code={it.code} />
          </div>
        );
      })}
      {drag && dropAt >= 0 && <span className="jk-drop" style={{ left: L.slots[dropAt].x }} aria-hidden="true" />}
    </div>
  );
}

/* =====================================================================
   The card you just drew, big, for a moment (only you see it)
   ===================================================================== */

function RevealCard({ r }: { r: Reveal }) {
  const c = r.code;
  let title: ReactNode;
  let sub: ReactNode;
  if (r.kind === "joker") {
    title = "Uh-oh.";
    sub = "You've got the joker. Keep a straight face.";
  } else if (r.kind === "pair") {
    title = "Pair!";
    sub = <>Both {rankPlural(c as CardCode)} go to the pile</>;
  } else {
    title = "No match";
    sub = <>{cardName(c)} joins your hand</>;
  }
  return (
    <div className={"jk-reveal kind-" + r.kind} key={r.key} role="status">
      <Card code={c} />
      <div className="jk-reveal-text">
        <b>{title}</b>
        <span>{sub}</span>
      </div>
    </div>
  );
}

/* =====================================================================
   Game over
   ===================================================================== */

function OverPanel({ view, room, meId }: { view: JokerView; room: RoomView; meId: string }) {
  const loser = view.loserId;
  const lp = room.players.find((p) => p.id === loser);
  const me = view.players.find((p) => p.id === meId);
  const ranked = view.players.filter((p) => p.place).sort((a, b) => a.place! - b.place!);
  const nm = (id: string) => (id === meId ? "You" : room.players.find((p) => p.id === id)?.name ?? "Someone");
  let line: string | null = null;
  if (loser === meId) line = "It happens to everyone. Shake it off.";
  else if (me?.place === 1) line = "First out. Nicely done.";
  else if (me?.place) line = `You got out ${ordinal(me.place)}.`;

  return (
    <div className={"jk-over" + (loser === meId ? " me-lost" : "")} role="status">
      <div className="jk-over-card">
        <Card code="XR" />
      </div>
      <div className="jk-over-body">
        <small>Game #{view.gameNo}</small>
        <h2>
          {loser === meId ? (
            <>You're left holding the joker</>
          ) : loser ? (
            <>
              <span className="who">{lp?.name ?? "Someone"}</span> is left holding the joker
            </>
          ) : (
            "Game over"
          )}
        </h2>
        {line && <p>{line}</p>}
        <ol className="jk-places">
          {ranked.map((p) => {
            const rp = room.players.find((x) => x.id === p.id);
            return (
              <li key={p.id} className={p.id === meId ? "me" : ""}>
                <span className="ord">{ordinal(p.place!)}</span>
                {rp && <Avatar name={rp.name} avatar={rp.avatar} />}
                <span className="nm">{nm(p.id)}</span>
              </li>
            );
          })}
          {loser && (
            <li className={"lost" + (loser === meId ? " me" : "")}>
              <span className="ord"><MiniCard code="XR" /></span>
              {lp && <Avatar name={lp.name} avatar={lp.avatar} />}
              <span className="nm">{nm(loser)}</span>
            </li>
          )}
        </ol>
      </div>
    </div>
  );
}

/** Pointer capture throws if the pointer is already gone (e.g. a very quick tap); that's harmless. */
function capture(el: HTMLElement, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* ignore */
  }
}

function ShuffleIcon() {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 5.5h3c2 0 3 1 4.2 3l1.6 3c1.1 2 2.1 3 4.2 3h2" />
      <path d="M2.5 14.5h3c1.3 0 2.2-.4 3-1.2M11.5 6.7c.8-.8 1.7-1.2 3-1.2h3" />
      <path d="M15.5 3.5l2 2-2 2M15.5 12.5l2 2-2 2" />
    </svg>
  );
}
