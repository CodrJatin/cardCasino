import { useMemo, useState } from "react";
import { GAMES, gameInfo } from "../../../shared/games";
import type { GameId, RoomView } from "../../../shared/protocol";
import { Avatar } from "../components/Avatar";
import { MiniCard } from "../components/Card";
import { Feed } from "../components/Feed";
import { PlayersPanel } from "../components/PlayersPanel";
import { Brand, Icon } from "../components/Icons";
import { SettingsModal } from "../components/SettingsModal";
import { CLIENT_GAMES } from "../games/registry";
import { compactSeats, pct, seatPoint } from "../lib/geometry";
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
  const full = room.players.length >= room.maxPlayers;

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
  const addBot = () => actions.addBot().catch((e: Error) => toast(e.message));

  // Players spread evenly around the table, plus one open chair while there's room.
  const seats = useMemo(() => {
    const { index, total } = compactSeats(room.players.map((p) => p.seat), me?.seat ?? null, full ? 0 : 1);
    const taken = room.players.map((p) => ({ key: p.id, p, pos: seatPoint(index.get(p.seat) ?? 0, total, "seat", portrait) }));
    if (full) return taken;
    return [...taken, { key: "open", p: undefined, pos: seatPoint(total - 1, total, "seat", portrait) }];
  }, [room.players, full, me?.seat, portrait]);

  const switchGame = async (id: GameId) => {
    if (id === room.gameId || !isHost) return;
    actions.switchGame(id).then(() => toast(`Switched to ${gameInfo(id).name}`)).catch((e: Error) => toast(e.message));
  };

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
          <div className="lobby-games" role={isHost ? "radiogroup" : undefined} aria-label="Game">
            <span className="lobby-label">{isHost ? "Pick the game" : "Game"}</span>
            {GAMES.filter((g) => g.available && (isHost || g.id === room.gameId)).map((g) => (
              <button
                key={g.id}
                type="button"
                role={isHost ? "radio" : undefined}
                aria-checked={isHost ? g.id === room.gameId : undefined}
                className={"lobby-game" + (g.id === room.gameId ? " is-on" : "")}
                disabled={!isHost}
                onClick={() => switchGame(g.id)}
              >
                <span className="art" aria-hidden="true">
                  {g.art.map((c, i) => <MiniCard key={i} code={c} />)}
                </span>
                <span className="txt">
                  <b>{g.name}</b>
                  <small>{g.family} · {g.minPlayers}–{g.maxPlayers} players</small>
                </span>
                {isHost && <i className="radio" aria-hidden="true" />}
              </button>
            ))}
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
            <div className="felt"><div className="felt-mark">cardCasino</div></div>
            {seats.map(({ key, p, pos }) =>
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
                  key={key}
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
            <PlayersPanel
              room={room}
              meta={(p) => (p.id === meId ? "You" : p.bot ? "Computer player" : p.isHost ? "Host" : p.connected ? "Ready" : "Away")}
              footer={
                <>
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
              }
            />
          ) : (
            <Feed room={room} items={[]} />
          )}
        </div>
      </div>
      {settingsOpen && <SettingsModal room={room} />}
    </section>
  );
}
