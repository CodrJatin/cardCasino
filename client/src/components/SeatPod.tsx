import type { CSSProperties, ReactNode } from "react";
import type { RoomPlayer } from "../../../shared/protocol";
import { pct } from "../lib/geometry";
import { useStore } from "../lib/store";
import { Avatar } from "./Avatar";
import { useIsSpeaking, VoiceAvatarBadge } from "./VoiceControls";

const EMOJI_ONLY = /^[\p{Extended_Pictographic}\s\u200d\ufe0f]+$/u;

export function ChatBubble({ playerId, isMe, pos }: { playerId: string; isMe: boolean; pos: { x: number; y: number } }) {
  const bubble = useStore((s) => s.chatBubbles[playerId]);
  if (!bubble) return null;
  const side = pos.y < 20 ? "side-below" : "side-above";
  const align = pos.x < 28 ? "align-left" : pos.x > 72 ? "align-right" : "align-center";
  const emoji = bubble.text.length <= 8 && EMOJI_ONLY.test(bubble.text.trim());
  const cls = ["chat-bubble", side, align, isMe && "me", emoji && "emoji"].filter(Boolean).join(" ");
  return (
    <div key={bubble.id} className={cls} style={{ ["--ttl" as string]: `${bubble.ttl}ms` } as CSSProperties} aria-hidden="true">
      <span className="chat-bubble-txt">{bubble.text}</span>
    </div>
  );
}

export interface SeatPodProps {
  player: RoomPlayer;
  isMe: boolean;
  /** Position on the table, in % of the table box. */
  pos: { x: number; y: number };
  /** Second line under the name (chips, card count…). */
  sub?: ReactNode;
  /** Small pill above the pod, e.g. { text: "Call", cls: "call" }. */
  badge?: { text: string; cls?: string } | null;
  turn?: boolean;
  /** Server time the current turn ends (null = no clock). */
  deadline?: number | null;
  /** Full length of a turn in seconds (for the ring), when known. */
  turnSeconds?: number;
  skew?: number;
  /** Changes whenever a new turn starts, so the ring restarts. */
  timerKey?: string;
  className?: string;
  /** Rendered inside the seat, before the pod (cards etc). */
  children?: ReactNode;
}

/** A player's seat: avatar with turn ring, name, a sub line and an optional badge. Used by every game. */
export function SeatPod({ player: p, isMe, pos, sub, badge, turn, deadline, turnSeconds = 0, skew = 0, timerKey, className = "", children }: SeatPodProps) {
  const hasChat = useStore((s) => !!s.chatBubbles[p.id]);
  const speaking = useIsSpeaking(p.id, p.bot);
  let ringStyle: CSSProperties | undefined;
  if (turn && deadline) {
    const remaining = Math.max(0, (deadline - (Date.now() + skew)) / 1000);
    const total = Math.max(remaining, turnSeconds || remaining);
    ringStyle = { animation: `timer ${total}s linear forwards`, animationDelay: `-${total - remaining}s` };
  }
  const cls = ["seat", pos.x < 50 && "left-side", turn && "turn", !p.connected && "away", hasChat && "has-chat", speaking && "is-speaking", className].filter(Boolean).join(" ");
  const status = !p.connected ? "Away" : null;
  return (
    <div className={cls} style={pct(pos)}>
      {children}
      <div className="pod">
        <Avatar name={p.name} avatar={p.avatar} className={speaking ? "is-speaking" : ""}>
          <svg className="ring" viewBox="0 0 44 44" aria-hidden="true">
            <circle key={timerKey} cx="22" cy="22" r="20" pathLength={100} style={ringStyle} />
          </svg>
          {p.bot && <span className="bot-tag" title="Computer player">BOT</span>}
          <VoiceAvatarBadge playerId={p.id} isBot={p.bot} />
        </Avatar>
        <div className="info">
          <b>{isMe ? "You" : p.name}</b>
          {sub !== undefined && <span>{sub}</span>}
        </div>
        {badge ? (
          <span className={"badge " + (badge.cls ?? "")} key={badge.text}>{badge.text}</span>
        ) : status ? (
          <span className="badge status">{status}</span>
        ) : null}
      </div>
      <ChatBubble playerId={p.id} isMe={isMe} pos={pos} />
    </div>
  );
}
