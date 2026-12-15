import { useEffect, useRef, useState } from "react";
import type { HandView } from "../../../../shared/holdem/types";
import type { RoomView } from "../../../../shared/protocol";
import { Avatar } from "../../components/Avatar";
import { MiniCard } from "../../components/Card";
import { Chat } from "../../components/Chat";
import { useStore } from "../../lib/store";
import { logLine } from "./format";
import { HAND_RANKS } from "./ranks";

type Tab = "log" | "chat" | "hands";

export function Rail({ room, hand, myCat }: { room: RoomView; hand: HandView | null; myCat: number }) {
  const [tab, setTab] = useState<Tab>("log");
  const unread = useStore((s) => s.unread);
  return (
    <aside className="rail">
      <div className="rail-tabs" role="tablist">
        {(["log", "chat", "hands"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "is-on" : ""} onClick={() => setTab(t)}>
            {t === "log" ? "Hand log" : t === "chat" ? "Chat" : "Hands"}
            {t === "chat" && unread > 0 && tab !== "chat" && <span className="dot" />}
          </button>
        ))}
      </div>
      <div className={"rail-body" + (tab === "log" ? " is-on" : "")}>{tab === "log" && <HandLog room={room} hand={hand} />}</div>
      <div className={"rail-body" + (tab === "chat" ? " is-on" : "")}>{tab === "chat" && <Chat room={room} />}</div>
      <div className={"rail-body" + (tab === "hands" ? " is-on" : "")}>{tab === "hands" && <RankList myCat={myCat} />}</div>
    </aside>
  );
}

function HandLog({ room, hand }: { room: RoomView; hand: HandView | null }) {
  const meId = useStore((s) => s.me?.playerId);
  const ref = useRef<HTMLUListElement>(null);
  const name = (id: string) => room.players.find((p) => p.id === id)?.name ?? "A player who left";
  const avatar = (id: string) => room.players.find((p) => p.id === id)?.avatar ?? 0;
  useEffect(() => {
    ref.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [hand?.log.length]);
  if (!hand) return <p className="empty">The hand log appears once cards are dealt.</p>;
  return (
    <ul className="log" ref={ref}>
      {hand.log.map((e) => {
        if (e.kind === "street")
          return (
            <li key={e.seq} className="street">
              {e.street}
              <span className="mini">{e.cards.map((c) => <MiniCard key={c} code={c} />)}</span>
            </li>
          );
        if (e.kind === "hand-start")
          return (
            <li key={e.seq} className="street">
              Hand #{e.handNo}
            </li>
          );
        const pid = "playerId" in e ? e.playerId : undefined;
        return (
          <li key={e.seq} className={e.kind === "win" ? "win" : ""}>
            {pid && <Avatar name={name(pid)} avatar={avatar(pid)} />}
            <span>{logLine(e, name, meId)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function RankList({ myCat }: { myCat: number }) {
  return (
    <div className="rank-list">
      {HAND_RANKS.map((r, i) => ({ ...r, i }))
        .reverse()
        .map((r) => (
          <div key={r.name} className={"rank-item" + (r.i === myCat ? " is-me" : "")}>
            <span className="n">{10 - r.i}</span>
            <b>{r.name}</b>
            <p>{r.blurb}</p>
            <div className="ex">{r.ex.map((c, j) => <MiniCard key={c} code={c} dim={j >= r.used} />)}</div>
          </div>
        ))}
    </div>
  );
}
