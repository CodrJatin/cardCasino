import { useState, type ReactNode } from "react";
import type { RoomPlayer, RoomView } from "../../../shared/protocol";
import { actions, useStore } from "../lib/store";
import { askConfirm, toast } from "../lib/ui";
import { setLocalParticipantVolume, toggleLocalParticipantMute, useVoice } from "../lib/voice";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";
import { JoinRequestsSection } from "./JoinRequests";

export interface PlayersPanelProps {
  room: RoomView;
  /** Game-specific second line (chips, cards left…). Falls back to the player's role. */
  meta?: (p: RoomPlayer) => ReactNode;
  /** Shown under the list (add a bot, host notes). */
  footer?: ReactNode;
}

/** Everyone at the table, with rename for yourself and remove / ban for the host. */
export function PlayersPanel({ room, meta, footer }: PlayersPanelProps) {
  const meId = useStore((s) => s.me?.playerId);
  const isHost = room.hostId === meId;
  const players = room.players.slice().sort((a, b) => a.seat - b.seat);
  const [expandedAudioId, setExpandedAudioId] = useState<string | null>(null);

  const remove = async (p: RoomPlayer, ban: boolean) => {
    const ok = await askConfirm(
      ban
        ? {
            title: `Ban ${p.name}?`,
            body: `${p.name} leaves the table now and can't join it again, even with the invite link.`,
            confirmLabel: "Ban player",
            danger: true,
          }
        : {
            title: `Remove ${p.name}?`,
            body: p.bot ? "The bot leaves the table." : `${p.name} leaves the table. They can come back with the invite link.`,
            confirmLabel: "Remove",
            danger: true,
          },
    );
    if (ok) actions.kick(p.id, ban).then(() => toast(ban ? `${p.name} is banned` : `${p.name} was removed`)).catch((e: Error) => toast(e.message));
  };

  return (
    <div className="players-panel">
      <JoinRequestsSection room={room} />
      <ul className="plist">
        {players.map((p) => {
          const mine = p.id === meId;
          const role = mine ? "You" : p.bot ? "Computer player" : p.connected ? "At the table" : "Away";
          return (
            <PlayerRow
              key={p.id}
              p={p}
              mine={mine}
              isHost={isHost}
              role={role}
              meta={meta}
              expanded={expandedAudioId === p.id}
              onToggleAudio={() => setExpandedAudioId((cur) => (cur === p.id ? null : p.id))}
              onRemove={remove}
            />
          );
        })}
      </ul>
      {footer}
    </div>
  );
}

function PlayerRow({
  p,
  mine,
  isHost,
  role,
  meta,
  expanded,
  onToggleAudio,
  onRemove,
}: {
  p: RoomPlayer;
  mine: boolean;
  isHost: boolean;
  role: string;
  meta?: (p: RoomPlayer) => ReactNode;
  expanded: boolean;
  onToggleAudio: () => void;
  onRemove: (p: RoomPlayer, ban: boolean) => void;
}) {
  const vp = useVoice((s) => (p.bot ? undefined : s.participants[p.id]));
  const inVoice = !p.bot && !!vp?.connected;
  const canMix = inVoice && !mine;
  const voiceIcon = vp?.listenOnly ? "headphones" : vp?.muted ? "micOff" : "mic";
  const voiceCls = vp?.listenOnly ? "is-listen" : vp?.speaking ? "is-speaking" : vp?.muted ? "is-muted" : "is-live";
  const voiceLabel = vp?.listenOnly ? "Listen-only" : vp?.muted ? "Muted" : vp?.speaking ? "Speaking" : "In voice";
  const pctVal = Math.round((vp?.localVolume ?? 1) * 100);
  const weakSignal = vp?.quality === "poor" || vp?.quality === "lost";
  const canHostMute = isHost && canMix && !vp?.listenOnly && !vp?.muted;

  return (
    <li className={"enter" + (p.connected ? "" : " away") + (expanded && canMix ? " has-audio-open" : "")}>
      <div className="plist-row-main">
        <Avatar name={p.name} avatar={p.avatar} className={vp?.speaking ? "is-speaking" : ""}>
          {p.bot && <span className="bot-tag" title="Computer player">BOT</span>}
        </Avatar>
        <div className="nm">
          <b>
            <span className="nm-text">{p.name}</span>
            {p.isHost && <svg className="crown" aria-label="Host"><use href="#i-crown" /></svg>}
            {inVoice &&
              (canMix ? (
                <button
                  type="button"
                  className={"vp-voice-btn " + voiceCls + (vp?.localMuted ? " is-local-muted" : "")}
                  onClick={onToggleAudio}
                  aria-expanded={expanded}
                  aria-label={`${p.name} voice: ${voiceLabel}. Click to adjust volume for you.`}
                  title={`${voiceLabel} — click to adjust volume`}
                >
                  <Icon name={vp?.localMuted ? "mute" : voiceIcon} size={12} />
                </button>
              ) : (
                <span className={"vp-voice " + voiceCls} title={voiceLabel} aria-label={voiceLabel}>
                  <Icon name={voiceIcon} size={12} />
                </span>
              ))}
            {inVoice && weakSignal && (
              <span
                className={"voice-quality inline is-" + vp!.quality}
                title={vp!.quality === "lost" ? "Voice connection lost" : "Weak voice connection"}
                aria-label={vp!.quality === "lost" ? "Voice connection lost" : "Weak voice connection"}
              />
            )}
          </b>
          <small>
            {meta ? meta(p) ?? role : role}
            {!p.connected && meta && <> · Away</>}
          </small>
        </div>
        {mine ? (
          <RenameButton current={p.name} />
        ) : isHost ? (
          <div className="p-actions">
            <button className="kick" onClick={() => onRemove(p, false)} title={`Remove ${p.name} from the table`}>
              Remove
            </button>
            {!p.bot && (
              <button className="kick ban" onClick={() => onRemove(p, true)} title={`Ban ${p.name} from this table`}>
                Ban
              </button>
            )}
          </div>
        ) : (
          <span className={"ready" + (p.connected ? "" : " no")}>{p.connected ? "Here" : "Away"}</span>
        )}
      </div>
      {canMix && expanded && (
        <div className="vp-audio-controls">
          <button
            type="button"
            className={"vp-local-mute" + (vp?.localMuted ? " is-on" : "")}
            aria-pressed={!!vp?.localMuted}
            onClick={() => toggleLocalParticipantMute(p.id)}
            aria-label={vp?.localMuted ? `Unmute ${p.name} for you` : `Mute ${p.name} for you`}
          >
            <Icon name={vp?.localMuted ? "mute" : "sound"} size={13} />
            <span>{vp?.localMuted ? "Muted" : "Mute"}</span>
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={pctVal}
            aria-label={`Volume for ${p.name}`}
            onChange={(e) => setLocalParticipantVolume(p.id, Number(e.target.value) / 100)}
          />
          <span className="vp-vol-pct">{pctVal}%</span>
          {canHostMute && (
            <button
              type="button"
              className="vp-host-mute"
              onClick={() => actions.voiceMute(p.id).catch((e: Error) => toast(e.message))}
              title={`Mute ${p.name} for everyone`}
              aria-label={`Mute ${p.name} for everyone`}
            >
              Mute all
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function RenameButton({ current }: { current: string }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(current);
  if (!editing)
    return (
      <button
        className="kick"
        onClick={() => {
          setV(current);
          setEditing(true);
        }}
        title="Change your name"
      >
        <Icon name="pencil" size={13} /> Rename
      </button>
    );
  const save = () => {
    setEditing(false);
    if (v.trim() && v.trim() !== current) actions.rename(v.trim()).catch((e: Error) => toast(e.message));
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        className="rename-input"
        autoFocus
        maxLength={16}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        aria-label="Your name"
      />
    </form>
  );
}
