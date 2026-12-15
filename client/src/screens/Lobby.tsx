import { useMemo, useState } from "react";
import { gameInfo } from "../../../shared/games";
import type { RoomView } from "../../../shared/protocol";
import { Avatar } from "../components/Avatar";
import { Feed } from "../components/Feed";
import { Brand, Icon } from "../components/Icons";
import { SettingsModal } from "../components/SettingsModal";
import { CLIENT_GAMES } from "../games/registry";
import { pct, seatPoint, visualIndex } from "../lib/geometry";
import { inviteUrl, navigate } from "../lib/router";
import { actions, leaveTable, useStore } from "../lib/store";
import { askConfirm, copyText, openModal, shareInvite, toast, useUI } from "../lib/ui";
import { usePortrait } from "../lib/hooks";

export function Lobby({ room }: { room: RoomView }) {
  const meId = useStore((s) => s.me?.playerId);
  const me = room.players.find((p) => p.id === meId);
  const isHost = room.hostId === meId;
  const game = CLIENT_GAMES[room.gameId]!;
  const info = gameInfo(room.gameId);
  const [starting, setStarting] = useState(false);
  const [tab, setTab] = useState<"players" | "chat">("players");
  const unread = useStore((s) => s.unread);
  const settingsOpen = useUI((s) => s.modal === "settings");
  const portrait = usePortrait();
  const url = inviteUrl(room.code);
  const enough = room.players.length >= info.minPlayers;

  const start = async () => {
    setStarting(true);
    try {
      await actions.start();
    } catch (e) {
      toast((e as Error).message);
    }
    setStarting(false);
  };
  const leave = async () => {
    const ok = await askConfirm({ title: "Leave the table?", body: "You can come back with the invite link.", confirmLabel: "Leave table", cancelLabel: "Stay", danger: true });
    if (!ok) return;
    leaveTable();
    navigate("/");
  };
  const full = room.players.length >= room.maxPlayers;
  const addBot = () => actions.addBot().catch((e: Error) => toast(e.message));

  const seats = useMemo(() => {
    const total = room.maxPlayers;
    return Array.from({ length: total }, (_, seat) => {
      const p = room.players.find((x) => x.seat === seat);
      return { seat, p, pos: seatPoint(visualIndex(seat, me?.seat ?? 0, total), total, "seat", portrait) };
    });
  }, [room.players, room.maxPlayers, me?.seat, portrait]);

  return (
    <section className="screen is-active" aria-label="Waiting room">
      <header className="topbar">
        <button className="plain" onClick={leave} aria-label="Leave and go home"><Brand /></button>
        <div className="spacer" />
        {room.gameId === "holdem" && <button className="btn ghost sm" onClick={() => openModal("ranks")}><Icon name="book" />Hand rankings</button>}
        <button className="btn ghost sm" onClick={leave}><Icon name="leave" />Leave</button>
      </header>
      <div className="lobby">
        <div className="panel">
          <h3>Invite friends</h3>
          <div className="invite-code" aria-label={`Table code ${room.code}`}>
            {room.code.split("").map((c, i) => <span key={i}>{c}</span>)}
          </div>
          <p className="host-note" style={{ margin: 0 }}>Friends can type this code on the home page, or open the link.</p>
          <div className="invite-link">
            <Icon name="link" size={14} />
            <span>{url.replace(/^https?:\/\//, "")}</span>
            <button className="btn sm" onClick={() => copyText(url, "Invite link copied")}>Copy</button>
          </div>
          <div className="share-row">
            <button className="btn sm" onClick={() => shareInvite(url, room.tableName)}><Icon name="share" />Share</button>
            <button className="btn sm" onClick={() => copyText(room.code, "Code copied")}><Icon name="copy" />Copy code</button>
          </div>
          <div className="rule-summary">
            {game.summary(room.settings).map(([k, v]) => (
              <div key={k}><span>{k}</span>{v}</div>
            ))}
          </div>
          <div className="grow" />
          {isHost && (
            <button className="btn sm ghost" style={{ alignSelf: "flex-start", marginTop: 16 }} onClick={() => openModal("settings")}>
              <Icon name="gear" />Edit settings
            </button>
          )}
        </div>

        <div className="lobby-stage">
          <div className="stage-head">
            <span className="eyebrow">Waiting room</span>
            <h2>{room.tableName}</h2>
            <p>
              {info.name} · {room.players.length} of {room.maxPlayers} seats taken
              {!enough && <> · need {info.minPlayers - room.players.length} more to start</>}
            </p>
            <p className="stage-blurb">{info.blurb}</p>
          </div>
          <div className="table-wrap">
            <div className="felt"><div className="felt-mark">Deckhouse</div></div>
            {seats.map(({ seat, p, pos }) =>
              p ? (
                <div key={p.id} className={"seat" + (p.connected ? "" : " away")} style={pct(pos)}>
                  <div className="pod">
                    <Avatar name={p.name} avatar={p.avatar} />
                    <div className="info">
                      <b>{p.name}{p.id === meId ? " (you)" : ""}</b>
                      <span>{p.isHost ? "Host" : p.bot ? "Bot" : p.connected ? "Ready" : "Away"}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  key={`open-${seat}`}
                  className="open-seat"
                  style={pct(pos)}
                  onClick={() => (isHost && game.bots ? addBot() : copyText(url, "Invite link copied"))}
                  title={isHost && game.bots ? "Add a bot to this seat" : "Copy invite link"}
                >
                  <i>+</i>{isHost && game.bots ? "Add bot" : "Invite"}
                </button>
              ),
            )}
          </div>
          <div className="stage-foot">
            {isHost ? (
              <button className="btn gold lg" onClick={start} disabled={!enough || starting}>
                {enough ? (starting ? "Dealing…" : room.gameId === "holdem" ? "Deal first hand" : "Deal the cards") : `Waiting for players`} <Icon name="arrow" />
              </button>
            ) : (
              <p className="waiting-host">
                Waiting for {room.players.find((p) => p.isHost)?.name ?? "the host"} to deal<span className="waiting-dots"><i /><i /><i /></span>
              </p>
            )}
          </div>
        </div>

        <div className="panel side">
          <div className="rail-tabs" role="tablist">
            <button role="tab" aria-selected={tab === "players"} className={tab === "players" ? "is-on" : ""} onClick={() => setTab("players")}>
              Players · {room.players.length}
            </button>
            <button role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "is-on" : ""} onClick={() => setTab("chat")}>
              Chat{unread > 0 && tab !== "chat" && <span className="dot" />}
            </button>
          </div>
          {tab === "players" ? (
            <>
              <ul className="plist">
                {room.players
                  .slice()
                  .sort((a, b) => a.seat - b.seat)
                  .map((p) => (
                    <li key={p.id} className="enter">
                      <Avatar name={p.name} avatar={p.avatar} />
                      <div className="nm">
                        <b>
                          {p.name}
                          {p.isHost && <svg className="crown" aria-label="Host"><use href="#i-crown" /></svg>}
                        </b>
                        <small>{p.id === meId ? "You" : p.bot ? "Computer player" : `Seat ${p.seat + 1}`}</small>
                      </div>
                      {p.id === meId ? (
                        <RenameButton current={p.name} />
                      ) : isHost ? (
                        <button className="kick" onClick={() => actions.kick(p.id).catch((e: Error) => toast(e.message))} title={`Remove ${p.name}`}>
                          Remove
                        </button>
                      ) : (
                        <span className={"ready" + (p.connected ? "" : " no")}>{p.connected ? "Here" : "Away"}</span>
                      )}
                    </li>
                  ))}
              </ul>
              {isHost && game.bots && (
                <button className="btn sm ghost add-bot" onClick={addBot} disabled={full}>
                  <Icon name="bot" />{full ? "Table is full" : "Add a bot"}
                </button>
              )}
              <div className="grow" />
              <p className="host-note">
                {isHost
                  ? "You're the host. Start once at least two players are seated. Bots play like casual players and only see their own cards."
                  : "Anyone who joins after the game starts is dealt in from the next round."}
              </p>
            </>
          ) : (
            <Feed room={room} items={[]} />
          )}
        </div>
      </div>
      {settingsOpen && <SettingsModal room={room} />}
    </section>
  );
}

function RenameButton({ current }: { current: string }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(current);
  if (!editing)
    return (
      <button className="kick" onClick={() => { setV(current); setEditing(true); }} title="Change your name">
        <Icon name="pencil" size={13} /> Rename
      </button>
    );
  const save = () => {
    setEditing(false);
    if (v.trim() && v.trim() !== current) actions.rename(v.trim()).catch((e: Error) => toast(e.message));
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input className="rename-input" autoFocus maxLength={16} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} aria-label="Your name" />
    </form>
  );
}
