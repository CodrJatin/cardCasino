import { useEffect, useMemo, useState } from "react";
import { GAMES, gameInfo } from "../../../shared/games";
import type { GameId, RoomView } from "../../../shared/protocol";
import { Avatar } from "../components/Avatar";
import { MiniCard } from "../components/Card";
import { Feed } from "../components/Feed";
import { PlayersPanel } from "../components/PlayersPanel";
import { Brand, Icon } from "../components/Icons";
import { JoinRequestsToast, usePendingRequests } from "../components/JoinRequests";
import { PingBadge } from "../components/PingBadge";
import { ChatBubble } from "../components/SeatPod";
import { useIsSpeaking, VoiceAvatarBadge, VoiceControls } from "../components/VoiceControls";
import type { RoomPlayer } from "../../../shared/protocol";
import { CLIENT_GAMES } from "../games/registry";
import { compactSeats, pct, seatPoint } from "../lib/geometry";
import { inviteUrl, navigate } from "../lib/router";
import { actions, leaveTable, useStore } from "../lib/store";
import { askConfirm, copyText, openModal, shareInvite, toast } from "../lib/ui";
import { useMedia, usePortrait } from "../lib/hooks";

export function Lobby({ room }: { room: RoomView }) {
  const meId = useStore((s) => s.me?.playerId);
  const me = room.players.find((p) => p.id === meId);
  const isHost = room.hostId === meId;
  const game = CLIENT_GAMES[room.gameId]!;
  const info = gameInfo(room.gameId);
  const [starting, setStarting] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [tab, setTab] = useState<"players" | "chat">("players");
  const unread = useStore((s) => s.unread);
  const pendingRequests = usePendingRequests(room);
  const portrait = usePortrait();
  const wide = useMedia("(min-width: 1181px)");
  const url = inviteUrl(room.code);
  const enough = room.players.length >= info.minPlayers;
  const full = room.players.length >= room.maxPlayers;

  const toggleLock = async () => {
    if (!isHost || lockBusy) return;
    setLockBusy(true);
    try {
      await actions.lock(!room.locked);
    } catch (e) {
      toast((e as Error).message);
    }
    setLockBusy(false);
  };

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
        <PingBadge />
        <VoiceControls />
        {room.gameId === "holdem" && <button className="btn ghost sm topbar-action" onClick={() => openModal("ranks")} aria-label="Hand rankings" title="Hand rankings"><Icon name="book" /><span className="hide-sm">Hand rankings</span></button>}
        <button className="btn ghost sm topbar-action" onClick={leave} aria-label="Leave" title="Leave"><Icon name="leave" /><span className="hide-sm">Leave</span></button>
      </header>
      <div className="lobby">
        <div className="panel lobby-left">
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
          {isHost ? (
            <InlineSettings key={room.gameId} room={room} />
          ) : (
            <div className="rule-summary">
              {game.summary(room.settings).map(([k, v]) => (
                <div key={k}><span>{k}</span>{v}</div>
              ))}
            </div>
          )}
        </div>

        <div className="lobby-stage">
          <div className="stage-head">
            <span className="eyebrow">Waiting room</span>
            <h2>{room.tableName}</h2>
            <p>
              {info.name} · {room.players.length} of {room.maxPlayers} seats taken
              {!enough && <> · need {info.minPlayers - room.players.length} more to start</>}
              {room.locked && (
                <span className="stage-lock-pill" title="New players must ask the host to join">
                  <Icon name="lock" size={11} /> Locked
                </span>
              )}
            </p>
          </div>
          <div className="table-wrap">
            <div className="felt">
              <div className="felt-center">
                <div className="felt-mark">cardCasino</div>
                <p className="stage-blurb">{info.blurb}</p>
              </div>
            </div>
            {seats.map(({ key, p, pos }) =>
              p ? (
                <LobbySeat key={p.id} p={p} isMe={p.id === meId} pos={pos} />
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
              {pendingRequests.length > 0 && <span className="tab-count is-alert">{pendingRequests.length}</span>}
            </button>
            <button role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "is-on" : ""} onClick={() => setTab("chat")}>
              Chat{unread > 0 && tab !== "chat" && <span className="dot" />}
            </button>
          </div>
          {tab === "players" ? (
            <div className="lobby-players-tab">
              <div className="lobby-invite">
                <div className="lobby-invite-top">
                  <span className="lobby-label">Invite friends</span>
                  <button
                    type="button"
                    className="code-pill"
                    onClick={() => copyText(room.code, "Code copied")}
                    title="Copy table code"
                    aria-label={`Copy table code ${room.code}`}
                  >
                    <b>{room.code}</b>
                    <Icon name="copy" size={12} />
                  </button>
                </div>
                <div className="lobby-invite-actions">
                  <button type="button" className="btn sm" onClick={() => copyText(url, "Invite link copied")}>
                    <Icon name="link" size={13} /> Copy link
                  </button>
                  <button type="button" className="btn sm" onClick={() => shareInvite(url, room.tableName)}>
                    <Icon name="share" size={13} /> Share
                  </button>
                </div>
                {isHost && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={room.locked}
                    className={"lock-toggle-row" + (room.locked ? " is-locked" : "")}
                    disabled={lockBusy}
                    onClick={toggleLock}
                  >
                    <span className="lock-toggle-icon" aria-hidden="true">
                      <Icon name={room.locked ? "lock" : "unlock"} size={14} />
                    </span>
                    <span className="lock-toggle-txt">
                      <b>{room.locked ? "Room locked" : "Room open"}</b>
                      <small>{room.locked ? "New players ask to join" : "Anyone with the link can join"}</small>
                    </span>
                    <span className={"mini-switch" + (room.locked ? " on" : "")} aria-hidden="true" />
                  </button>
                )}
              </div>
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
            </div>
          ) : (
            <Feed room={room} items={[]} />
          )}
        </div>
      </div>
      <JoinRequestsToast room={room} hidden={wide && tab === "players"} />
    </section>
  );
}

function LobbySeat({ p, isMe, pos }: { p: RoomPlayer; isMe: boolean; pos: { x: number; y: number } }) {
  const speaking = useIsSpeaking(p.id, p.bot);
  return (
    <div className={"seat" + (p.connected ? "" : " away") + (speaking ? " is-speaking" : "")} style={pct(pos)}>
      <div className="pod">
        <Avatar name={p.name} avatar={p.avatar} className={speaking ? "is-speaking" : ""}>
          {p.bot && <span className="bot-tag" title="Computer player">BOT</span>}
          <VoiceAvatarBadge playerId={p.id} isBot={p.bot} />
        </Avatar>
        <div className="info">
          <b>{p.name}{isMe ? " (you)" : ""}</b>
          <span>{p.isHost ? "Host" : p.bot ? "Bot" : p.connected ? "Ready" : "Away"}</span>
        </div>
      </div>
      <ChatBubble playerId={p.id} isMe={isMe} pos={pos} />
    </div>
  );
}

function InlineSettings({ room }: { room: RoomView }) {
  const game = CLIENT_GAMES[room.gameId]!;
  const [settings, setSettings] = useState<unknown>(room.settings);
  const [tableName, setTableName] = useState(room.tableName);
  const [busy, setBusy] = useState(false);

  const dirty = tableName.trim() !== room.tableName || JSON.stringify(settings) !== JSON.stringify(room.settings);

  useEffect(() => {
    if (!dirty) {
      setSettings(room.settings);
      setTableName(room.tableName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.settings, room.tableName]);

  const save = async () => {
    if (!dirty || busy) return;
    setBusy(true);
    try {
      await actions.settings(settings, tableName.trim() || undefined);
      toast("Settings saved");
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };

  const reset = () => {
    setSettings(room.settings);
    setTableName(room.tableName);
  };

  return (
    <form
      className="lobby-settings"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="lobby-settings-head">
        <span className="lobby-label">Table settings</span>
        {dirty && <span className="unsaved-tag">Unsaved</span>}
      </div>
      <label className="field">
        <div className="lbl"><b>Table name</b></div>
        <input className="text-input" value={tableName} maxLength={32} onChange={(e) => setTableName(e.target.value)} />
      </label>
      <game.SettingsForm value={settings} onChange={setSettings} minSeats={Math.max(2, room.players.length)} />
      <div className="lobby-settings-actions">
        {dirty && (
          <button type="button" className="btn sm ghost" onClick={reset} disabled={busy}>
            Reset
          </button>
        )}
        <button type="submit" className="btn sm gold" disabled={!dirty || busy}>
          {busy ? "Saving…" : dirty ? "Save settings" : "Saved"}
        </button>
      </div>
    </form>
  );
}
