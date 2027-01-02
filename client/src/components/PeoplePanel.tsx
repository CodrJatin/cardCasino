import { useState, type ReactNode } from "react";
import { MAX_ROOM_PEOPLE, type RoomPlayer, type RoomView, type TableView } from "../../../shared/protocol";
import { look } from "../lib/moves";
import { inviteUrl } from "../lib/router";
import { actions, useStore } from "../lib/store";
import { askConfirm, copyText, shareInvite, toast } from "../lib/ui";
import { setLocalParticipantVolume, setVoiceFocus, toggleLocalParticipantMute, useVoice } from "../lib/voice";
import { Avatar } from "./Avatar";
import { Icon } from "./Icons";
import { JoinRequestsSection } from "./JoinRequests";

interface Person {
  id: string;
  name: string;
  avatar: number;
  connected: boolean;
  bot?: boolean;
}

const fail = (e: Error) => toast(e.message);

/** Everyone in the room, grouped by where they are. Tap someone for volume and host actions. */
export function PeoplePanel({ room, table, meta, footer }: { room: RoomView; table?: TableView; meta?: (p: RoomPlayer) => ReactNode; footer?: ReactNode }) {
  const inVoice = useVoice((s) => s.status === "connected");
  const focus = useStore((s) => s.prefs.voiceFocus);
  const [openId, setOpenId] = useState<string | null>(null);
  const isRoomHost = useStore((s) => s.me?.playerId === room.hostId);
  const row = (p: Person, t?: TableView, sub?: ReactNode) => (
    <PersonRow key={p.id} p={p} room={room} table={t} sub={sub} open={openId === p.id} onToggle={() => setOpenId((c) => (c === p.id ? null : p.id))} />
  );
  const tables = table ? [table, ...room.tables.filter((t) => t.id !== table.id)] : room.tables;
  const loose = room.members.filter((m) => !m.playing);

  return (
    <div className="people">
      <JoinRequestsSection room={room} />
      <div className="invite">
        <button type="button" className="code" onClick={() => copyText(room.code, "Code copied")} title="Copy room code" aria-label={`Copy room code ${room.code}`}>
          {room.code} <Icon name="copy" size={15} />
        </button>
        <button type="button" className="btn sm gold" onClick={() => shareInvite(inviteUrl(room.code), room.name)}><Icon name="link" size={15} /> Invite</button>
        {isRoomHost ? (
          <button type="button" role="switch" aria-checked={room.locked} className="switch-row" onClick={() => actions.lock(!room.locked).catch(fail)}>
            <span>Lock the room<small>{room.locked ? "New people ask to join" : "Anyone with the link can join"}</small></span>
            <i className={"mini-switch" + (room.locked ? " on" : "")} />
          </button>
        ) : (
          room.locked && <p className="hint"><Icon name="lock" size={13} /> Locked. New people ask the host.</p>
        )}
        {inVoice && room.tables.length > 1 && (
          <button type="button" role="switch" aria-checked={focus} className="switch-row" onClick={() => setVoiceFocus(!focus)}>
            <span>Focus on my table<small>Turns down voices from other tables</small></span>
            <i className={"mini-switch" + (focus ? " on" : "")} />
          </button>
        )}
      </div>

      {tables.map((t) => (
        <section key={t.id} className="pgroup" data-game={t.gameId}>
          <h4>
            <button type="button" onClick={() => look(t.id)} disabled={t.id === table?.id}><i className="tno">{t.no}</i>{t.tableName}</button>
            <span>{t.players.length}</span>
          </h4>
          {t.players.length ? <ul>{t.players.map((p) => row(p, t, t.id === table?.id ? meta?.(p) : undefined))}</ul> : <p className="hint">Nobody's sitting here.</p>}
          {t.id === table?.id && footer}
        </section>
      ))}
      {loose.length > 0 && (
        <section className="pgroup">
          <h4>Not playing <span>{loose.length}</span></h4>
          <ul>{loose.map((m) => row(m, undefined, m.at ? `Watching ${room.tables.find((t) => t.id === m.at)?.tableName ?? ""}` : "On the floor"))}</ul>
        </section>
      )}
      <p className="hint people-count">{room.members.length} of {MAX_ROOM_PEOPLE} people</p>
    </div>
  );
}

function PersonRow({ p, room, table, sub, open, onToggle }: { p: Person; room: RoomView; table?: TableView; sub?: ReactNode; open: boolean; onToggle: () => void }) {
  const meId = useStore((s) => s.me?.playerId);
  const vp = useVoice((s) => (p.bot ? undefined : s.participants[p.id]));
  const mine = p.id === meId;
  const roomHost = meId === room.hostId;
  const runsTable = !!table && (table.hostId === meId || roomHost);
  const inVoice = !!vp?.connected;
  const canMix = inVoice && !mine;
  const expandable = mine || canMix || runsTable || (roomHost && !p.bot);
  const voiceIcon = vp?.localMuted ? "mute" : vp?.listenOnly ? "headphones" : vp?.muted ? "micOff" : "mic";
  const roles = [!p.connected && "Away", p.bot && "Bot", p.id === room.hostId && "Room host", table?.hostId === p.id && "Table host"].filter(Boolean).join(" · ");

  const removeFromRoom = async (ban: boolean) => {
    const ok = await askConfirm({
      title: ban ? `Ban ${p.name}?` : `Remove ${p.name} from the room?`,
      body: ban ? "They leave now and can't come back, even with the link." : "They can come back with the invite link.",
      confirmLabel: ban ? "Ban" : "Remove",
      danger: true,
    });
    if (ok) actions.kick(p.id, ban).catch(fail);
  };

  const face = (
    <>
      <Avatar name={p.name} avatar={p.avatar} className={vp?.speaking ? "is-speaking" : ""} />
      <span className="pname">
        <b>{p.name}{mine && " (you)"}</b>
        <small>{[sub, roles].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}</small>
      </span>
      {inVoice && <span className={"pvoice" + (vp!.muted || vp!.localMuted ? " is-off" : vp!.speaking ? " is-speaking" : "")} aria-label={vp!.muted ? "Muted" : "In voice"}><Icon name={voiceIcon} size={16} /></span>}
    </>
  );
  return (
    <li className={(p.connected ? "" : "is-away") + (open ? " is-open" : "")}>
      {expandable ? (
        <button type="button" className="prow" aria-expanded={open} onClick={onToggle}>{face}<Icon name="chevron" size={14} /></button>
      ) : (
        <div className="prow">{face}</div>
      )}
      {open && expandable && (
        <div className="pmore">
          {mine && <Rename current={p.name} />}
          {canMix && (
            <div className="pmix">
              <button type="button" className="btn sm" aria-pressed={vp!.localMuted} onClick={() => toggleLocalParticipantMute(p.id)}>{vp!.localMuted ? "Unmute for me" : "Mute for me"}</button>
              <input type="range" min={0} max={100} value={Math.round(vp!.localVolume * 100)} style={{ ["--p" as string]: `${vp!.localVolume * 100}%` }} aria-label={`Volume for ${p.name}`} onChange={(e) => setLocalParticipantVolume(p.id, Number(e.target.value) / 100)} />
            </div>
          )}
          {roomHost && canMix && !vp!.muted && !vp!.listenOnly && <button type="button" className="btn sm" onClick={() => actions.voiceMute(p.id).catch(fail)}>Mute for everyone</button>}
          {runsTable && !mine && <button type="button" className="btn sm" onClick={() => actions.unseat(table!.id, p.id).catch(fail)}>{p.bot ? "Remove bot" : "Move off this table"}</button>}
          {roomHost && !mine && !p.bot && (
            <>
              <button type="button" className="btn sm" onClick={() => removeFromRoom(false)}>Remove from room</button>
              <button type="button" className="btn sm danger-text" onClick={() => removeFromRoom(true)}>Ban</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Rename({ current }: { current: string }) {
  const [v, setV] = useState(current);
  return (
    <form
      className="rename"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim() && v.trim() !== current) actions.rename(v.trim()).then(() => toast("Name changed")).catch(fail);
      }}
    >
      <input className="text-input" maxLength={16} value={v} onChange={(e) => setV(e.target.value)} aria-label="Your name" />
      <button className="btn sm" disabled={!v.trim() || v.trim() === current}>Rename</button>
    </form>
  );
}
