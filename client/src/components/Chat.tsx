import { useEffect, useRef, useState } from "react";
import type { RoomView } from "../../../shared/protocol";
import { actions, markChatRead, useStore } from "../lib/store";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";

const QUICK = ["Nice hand", "GG", "Good luck", "🔥", "😂"];

export function Chat({ room, active = true }: { room: RoomView; active?: boolean }) {
  const chat = useStore((s) => s.chat);
  const meId = useStore((s) => s.me?.playerId);
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (active) markChatRead();
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.length, active]);

  const send = (t: string) => {
    const v = t.trim();
    if (!v) return;
    actions.chat(v);
    setText("");
  };
  const avatarOf = (id?: string) => room.players.find((p) => p.id === id)?.avatar ?? 0;

  return (
    <div className="chat">
      <div className="chat-list" ref={listRef} aria-live="polite">
        {chat.length === 0 && <p className="empty">No messages yet. Say hi 👋</p>}
        {chat.map((m) =>
          m.kind === "system" ? (
            <div key={m.id} className="sys-msg">{m.text}</div>
          ) : (
            <div key={m.id} className={"msg" + (m.playerId === meId ? " me" : "")}>
              <Avatar name={m.name || "?"} avatar={avatarOf(m.playerId)} />
              <div className="bubble">
                {m.playerId !== meId && <small>{m.name}</small>}
                {m.text}
              </div>
            </div>
          ),
        )}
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
        <input placeholder="Say something…" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} aria-label="Chat message" />
        <button className="icon-btn" type="submit" aria-label="Send">
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
}
