import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RoomView } from "../../../shared/protocol";
import { actions, markChatRead, useStore } from "../lib/store";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";

/** One game event in the feed. `ts` (server time) orders it among chat messages. */
export interface FeedItem {
  key: string;
  ts: number;
  /** "sep" = section divider such as "Hand #4"; "big" = highlighted line (wins, bluff calls). */
  tone?: "line" | "sep" | "big";
  playerId?: string;
  node: ReactNode;
}

const QUICK = ["Nice!", "GG", "Good luck", "😂", "🔥", "😬"];

/**
 * The table's single timeline: game events and chat, oldest first, newest at the bottom.
 * Chat comes from the store; the game passes its own events in `items`.
 */
export function Feed({ room, items, active = true }: { room: RoomView; items: FeedItem[]; active?: boolean }) {
  const chat = useStore((s) => s.chat);
  const meId = useStore((s) => s.me?.playerId);
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  /** Follow the newest entry unless the reader has scrolled up to look at older ones. */
  const stick = useRef(true);
  const toBottom = () => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  };

  const rows = useMemo(() => {
    const all: (FeedItem & { chat?: (typeof chat)[number] })[] = [
      ...items,
      ...chat.map((m) => ({ key: `c${m.id}`, ts: m.ts, tone: "line" as const, playerId: m.playerId, node: null, chat: m })),
    ];
    // Stable: items keep their order for equal timestamps.
    return all.map((r, i) => ({ r, i })).sort((a, b) => a.r.ts - b.r.ts || a.i - b.i).map((x) => x.r).slice(-160);
  }, [items, chat]);

  useEffect(() => {
    if (active) markChatRead();
  }, [chat.length, active]);

  // Keyed on the newest row, not the count: the list is capped, so its length stops changing.
  const lastKey = rows[rows.length - 1]?.key;
  useLayoutEffect(toBottom, [lastKey, active]);

  // Stay pinned when the content or the panel changes size after rendering (drawer opening, cards loading, animations).
  useEffect(() => {
    const list = listRef.current;
    const inner = rowsRef.current;
    if (!list || !inner) return;
    const ro = new ResizeObserver(toBottom);
    ro.observe(list);
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  const send = (t: string) => {
    const v = t.trim();
    if (!v) return;
    actions.chat(v);
    setText("");
    stick.current = true;
  };
  const player = (id?: string) => room.players.find((p) => p.id === id);

  return (
    <div className="feed">
      <div
        className="feed-list"
        ref={listRef}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        <div className="feed-rows" ref={rowsRef}>
        {rows.length === 0 && <p className="empty">Table talk and every move show up here.</p>}
        {rows.map((r) => {
          if (r.chat) {
            const m = r.chat;
            if (m.kind === "system") return <div key={r.key} className="feed-sys">{m.text}</div>;
            const mine = m.playerId === meId;
            const p = player(m.playerId);
            return (
              <div key={r.key} className={"feed-msg" + (mine ? " me" : "")}>
                {!mine && <Avatar name={m.name || "?"} avatar={p?.avatar ?? 0} />}
                <div className="bubble">
                  {!mine && <small>{m.name}</small>}
                  {m.text}
                </div>
              </div>
            );
          }
          if (r.tone === "sep") return <div key={r.key} className="feed-sep"><span>{r.node}</span></div>;
          const p = player(r.playerId);
          return (
            <div key={r.key} className={"feed-line" + (r.tone === "big" ? " big" : "")}>
              {p ? <Avatar name={p.name} avatar={p.avatar} /> : <span className="feed-dot" />}
              <span className="txt">{r.node}</span>
            </div>
          );
        })}
        </div>
      </div>
      <div className="reacts">
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => send(q)}>{q}</button>
        ))}
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input placeholder="Message the table…" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} aria-label="Chat message" />
        <button className="icon-btn" type="submit" aria-label="Send">
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
}
