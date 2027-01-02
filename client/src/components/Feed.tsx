import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RoomView, TableView } from "../../../shared/protocol";
import { actions, markChatRead, useStore } from "../lib/store";
import { toast } from "../lib/ui";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";

/** One game event in the feed. `ts` (server time) orders it among chat messages. */
export interface FeedItem {
  key: string;
  ts: number;
  /** Only "big" items (winner announcements) are shown; "line" / "sep" are kept for older builders and ignored. */
  tone?: "line" | "sep" | "big";
  playerId?: string;
  node: ReactNode;
}

const QUICK_TEXT = ["Nice!", "GG", "Good luck", "Well played", "Oops", "One more!"];
const QUICK_EMOJI = ["😂", "🔥", "😬", "👏", "😮", "😎", "🎉", "😭", "🙏", "👀", "💀", "❤️"];

/** Pause after sending, so quick reacts can't be hammered. */
const SEND_GAP_MS = 900;

/**
 * Table chat: messages, plus the game's winner announcements, oldest first.
 * Move-by-move logs and room notices stay out so the conversation is easy to follow.
 * Enter (outside other controls) focuses the message box; `onWantFocus` lets the shell open it first.
 */
export function Feed({ room, table, items, active = true, onWantFocus }: { room: RoomView; table?: TableView; items: FeedItem[]; active?: boolean; onWantFocus?: () => void }) {
  const chat = useStore((s) => s.chat);
  const meId = useStore((s) => s.me?.playerId);
  const [text, setText] = useState("");
  const [cooling, setCooling] = useState(false);
  const tableId = table?.id;
  const inputRef = useRef<HTMLInputElement>(null);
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
      ...items.filter((it) => it.tone === "big"),
      ...chat.filter((m) => m.kind === "chat" || (m.showInChat && (!m.tableId || m.tableId === tableId))).map((m) => ({ key: `c${m.id}`, ts: m.ts, tone: "line" as const, playerId: m.playerId, node: null, chat: m })),
    ];
    // Stable: items keep their order for equal timestamps.
    return all.map((r, i) => ({ r, i })).sort((a, b) => a.r.ts - b.r.ts || a.i - b.i).map((x) => x.r).slice(-160);
  }, [items, chat, tableId]);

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

  const send = (t: string, fromInput: boolean) => {
    const v = t.trim();
    if (!v || cooling) return;
    setCooling(true);
    setTimeout(() => setCooling(false), SEND_GAP_MS);
    if (fromInput) setText("");
    stick.current = true;
    actions.chat(v).catch((e: Error) => {
      toast(e.message);
      if (fromInput) setText((cur) => cur || v);
    });
  };

  // Enter anywhere on the table jumps to the message box, unless the game used the key (dealing, playing cards).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, button, a, [role=button], [role=dialog], [role=alertdialog], .menu, .card")) return;
      // Game handlers run after this one: decide once the event has been fully dispatched.
      setTimeout(() => {
        if (e.defaultPrevented) return;
        onWantFocus?.();
        requestAnimationFrame(() => inputRef.current?.focus());
      }, 0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onWantFocus]);
  const player = (id?: string) => room.members.find((p) => p.id === id) ?? table?.players.find((p) => p.id === id);
  /** Everyone shares one chat, so say where someone is when it isn't here. */
  const from = (id?: string) => (id && id !== tableId ? room.tables.find((t) => t.id === id) : undefined);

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
        {rows.length === 0 && <p className="empty">Say hi. Everyone in the room sees this chat, whichever table they're at.</p>}
        {rows.map((r) => {
          if (r.chat) {
            const m = r.chat;
            if (m.kind === "system") {
              return (
                <div key={r.key} className="feed-sys">
                  {m.text}
                </div>
              );
            }
            const mine = m.playerId === meId;
            const p = player(m.playerId);
            return (
              <div key={r.key} className={"feed-msg" + (mine ? " me" : "")}>
                {!mine && <Avatar name={m.name || "?"} avatar={p?.avatar ?? 0} />}
                <div className="bubble">
                  {!mine && <small>{m.name}{from(m.tableId) && <span> at {from(m.tableId)!.tableName}</span>}</small>}
                  {m.text}
                </div>
              </div>
            );
          }
          const p = player(r.playerId);
          return (
            <div key={r.key} className="feed-win">
              <span className="trophy" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M7 4h10v3a5 5 0 0 1-10 0V4Zm-3 1h3v2a3 3 0 0 1-3-2Zm13 0h3a3 3 0 0 1-3 2V5ZM10 14h4v3h2.5v3h-9v-3H10v-3Z" fill="currentColor" /></svg>
              </span>
              {p && <Avatar name={p.name} avatar={p.avatar} />}
              <span className="txt">{r.node}</span>
            </div>
          );
        })}
        </div>
      </div>
      <div className="reacts reacts-emoji" aria-label="Emoji reactions">
        {QUICK_EMOJI.map((q) => (
          <button key={q} type="button" className="emoji-btn" disabled={cooling} onClick={() => send(q, false)} aria-label={q}>{q}</button>
        ))}
      </div>
      <div className="reacts reacts-text" aria-label="Quick messages">
        {QUICK_TEXT.map((q) => (
          <button key={q} type="button" disabled={cooling} onClick={() => send(q, false)}>{q}</button>
        ))}
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(text, true);
        }}
      >
        <input
          ref={inputRef}
          placeholder="Message the room"
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Escape, or Enter on an empty box, hands the keyboard back to the game.
            if (e.key === "Escape" || (e.key === "Enter" && !text.trim())) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          aria-label="Chat message"
          enterKeyHint="send"
        />
        <button className="icon-btn" type="submit" aria-label="Send" disabled={cooling || !text.trim()}>
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
}
