import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { GameId, RoomPlayer, RoomView } from "../../../shared/protocol";
import { GAMES, gameInfo } from "../../../shared/games";
import { useMedia } from "../lib/hooks";
import { inviteUrl, navigate } from "../lib/router";
import { actions, leaveTable, setPrefs, useStore } from "../lib/store";
import { askConfirm, copyText, openModal, toast, useUI } from "../lib/ui";
import { Feed, type FeedItem } from "./Feed";
import { Brand, Icon } from "./Icons";
import { JoinRequestsToast, usePendingRequests } from "./JoinRequests";
import { PingBadge } from "./PingBadge";
import { PlayersPanel } from "./PlayersPanel";
import { SettingsModal } from "./SettingsModal";
import { VoiceControls } from "./VoiceControls";
import { refreshAudioInputs, setAudioInput, setVoiceMode, useVoice } from "../lib/voice";

export interface TableShellProps {
  room: RoomView;
  /** Short facts for the top bar (blinds, hand number…). */
  info?: ReactNode;
  /** The felt / play area. */
  stage: ReactNode;
  /** Bottom area: your cards and actions. */
  dock: ReactNode;
  /** Game events for the feed (merged with chat). */
  feed: FeedItem[];
  /** Extra items for the table menu (buttons with role="menuitem"). */
  menu?: ReactNode;
  /** Extra icon buttons in the top bar (e.g. hand rankings). */
  tools?: ReactNode;
  /** Added to the leave confirmation, e.g. "You'll fold this hand." */
  leaveWarning?: string;
  /** Whether this game supports bots (shows "Add a bot" to the host). */
  bots?: boolean;
  /** Second line for each player in the Players tab (chips, cards left…). */
  playerMeta?: (p: RoomPlayer) => ReactNode;
  /** Extra buttons under the player list (e.g. Manage chips). */
  playersFooter?: ReactNode;
  className?: string;
}

/** Shared frame for every game's table: top bar, menu, leave confirmation, feed (log + chat) and layout. */
export function TableShell({ room, info, stage, dock, feed, menu, tools, leaveWarning, bots, playerMeta, playersFooter, className = "" }: TableShellProps) {
  const meId = useStore((s) => s.me?.playerId);
  const prefs = useStore((s) => s.prefs);
  const unread = useStore((s) => s.unread);
  const settingsOpen = useUI((s) => s.modal === "settings");
  const narrow = useMedia("(max-width: 1180px)");
  const [railOpen, setRailOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "players">("chat");
  const isHost = room.hostId === meId;
  const pendingRequests = usePendingRequests(room);
  const audioInputs = useVoice((s) => s.audioInputs);
  const selectedInputId = useVoice((s) => s.selectedInputId);
  const phase = useStore((s) => (s.game as { phase?: string } | null)?.phase);
  /** Hands/rounds in progress can't be abandoned by a game switch. */
  const midRound = phase === "hand" || phase === "dealing" || phase === "playing";
  const panelVisible = narrow ? drawerOpen : railOpen;
  const feedVisible = panelVisible && tab === "chat";
  /** Enter on the table: make sure the chat is on screen before the box is focused. */
  const showChat = useCallback(() => {
    setTab("chat");
    if (narrow) setDrawerOpen(true);
    else setRailOpen(true);
  }, [narrow]);

  useEffect(() => {
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);

  useEffect(() => {
    if (menuOpen && room.voiceEnabled && !narrow) void refreshAudioInputs();
  }, [menuOpen, room.voiceEnabled, narrow]);

  const leave = async () => {
    const ok = await askConfirm({
      title: "Leave the table?",
      body: [leaveWarning, "You can come back with the invite link, but you'll take a new seat."].filter(Boolean).join(" "),
      confirmLabel: "Leave table",
      cancelLabel: "Stay",
      danger: true,
    });
    if (!ok) return;
    leaveTable();
    navigate("/");
  };

  const full = room.players.length >= room.maxPlayers;

  const switchGame = async (id: GameId) => {
    setMenuOpen(false);
    if (id === room.gameId) return;
    const name = gameInfo(id).name;
    const ok = await askConfirm({
      title: `Switch to ${name}?`,
      body: `Everyone stays seated and the first ${id === "holdem" ? "hand" : "round"} of ${name} starts right away. Chips and scores from this game don't carry over.`,
      confirmLabel: `Play ${name}`,
    });
    if (ok) actions.switchGame(id).catch((e: Error) => toast(e.message));
  };

  return (
    <section className={"screen is-active " + className} id="screen-table" aria-label={`${gameInfo(room.gameId).name} table`}>
      <div className={"game" + (railOpen ? "" : " rail-closed")}>
        <header className="gbar">
          <button className="plain brand-btn" onClick={leave} aria-label="Leave table"><Brand /></button>
          <span className="div" />
          <div className="room-chip">
            <span className="hide-sm">{gameInfo(room.gameId).name}</span> <b>{room.code}</b>
            {room.locked && (
              <span
                className="room-lock-badge"
                title="Room is locked — new players must ask the host to join"
                aria-label="Room is locked"
              >
                <Icon name="lock" size={12} />
              </span>
            )}
            <button onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}>Invite</button>
          </div>
          {info && <div className="blind-info">{info}</div>}
          <div className="spacer" />
          <PingBadge />
          <VoiceControls />
          {tools}
          <button className="icon-btn hide-sm" title={prefs.sound ? "Mute sounds" : "Turn sounds on"} aria-label="Toggle sound" onClick={() => setPrefs({ sound: !prefs.sound })}>
            <Icon name={prefs.sound ? "sound" : "mute"} />
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" title="Table menu" aria-label="Table menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}><Icon name="gear" /></button>
            {menuOpen && (
              <TableMenu onClose={() => setMenuOpen(false)}>
                <button role="menuitemcheckbox" aria-checked={prefs.sound} onClick={() => setPrefs({ sound: !prefs.sound })}>
                  <span>Sounds</span>
                  <span className={"mini-switch" + (prefs.sound ? " on" : "")} />
                </button>
                {room.voiceEnabled && (
                  <>
                    <button
                      role="menuitemcheckbox"
                      aria-checked={prefs.voiceMode === "ptt"}
                      onClick={() => setVoiceMode(prefs.voiceMode === "ptt" ? "open" : "ptt")}
                    >
                      <span>Push to talk <small>(Space)</small></span>
                      <span className={"mini-switch" + (prefs.voiceMode === "ptt" ? " on" : "")} />
                    </button>
                    {!narrow && audioInputs.length > 0 && (
                      <div className="menu-device">
                        <label htmlFor="voice-mic-select">Microphone</label>
                        <select
                          id="voice-mic-select"
                          value={selectedInputId}
                          onChange={(e) => void setAudioInput(e.target.value)}
                        >
                          <option value="">System default</option>
                          {audioInputs.map((d) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}
                <button role="menuitem" onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}>Copy invite link</button>
                {menu && <hr />}
                {menu}
                {isHost && (
                  <>
                    <hr />
                    <span className="menu-label">Game{midRound && <small> · switch after this round</small>}</span>
                    {GAMES.filter((g) => g.available).map((g) => (
                      <button
                        key={g.id}
                        role="menuitemradio"
                        aria-checked={g.id === room.gameId}
                        disabled={midRound && g.id !== room.gameId}
                        className={"game-opt" + (g.id === room.gameId ? " is-on" : "")}
                        onClick={() => switchGame(g.id)}
                      >
                        <span>{g.name}</span>
                        <i className="radio" aria-hidden="true" />
                      </button>
                    ))}
                    <hr />
                    <span className="menu-label">Host</span>
                    <button
                      role="menuitemcheckbox"
                      aria-checked={room.locked}
                      onClick={() => actions.lock(!room.locked).catch((e: Error) => toast(e.message))}
                    >
                      <span>
                        Lock room <small>(Ask to join)</small>
                      </span>
                      <span className={"mini-switch" + (room.locked ? " on" : "")} />
                    </button>
                    {bots && (
                      <button role="menuitem" disabled={full} onClick={() => actions.addBot().catch((e: Error) => toast(e.message))}>
                        Add a bot {full && <small>Table full</small>}
                      </button>
                    )}
                    <button role="menuitem" onClick={() => openModal("settings")}>Table settings</button>
                    <button
                      role="menuitem"
                      className="danger"
                      onClick={async () => {
                        const ok = await askConfirm({ title: "End the game?", body: "Everyone goes back to the waiting room and scores reset.", confirmLabel: "End game", danger: true });
                        if (ok) actions.end().catch((e: Error) => toast(e.message));
                      }}
                    >
                      End game
                    </button>
                  </>
                )}
              </TableMenu>
            )}
          </div>
          <button
            className="icon-btn feed-toggle"
            title={panelVisible ? "Hide chat and players" : "Show chat and players"}
            aria-label="Table chat and players"
            aria-expanded={panelVisible}
            onClick={() => (narrow ? setDrawerOpen((o) => !o) : setRailOpen((o) => !o))}
          >
            <Icon name="chat" />
            {pendingRequests.length > 0 && !(panelVisible && tab === "players") ? (
              <span className="count is-alert">{pendingRequests.length > 9 ? "9+" : pendingRequests.length}</span>
            ) : (
              unread > 0 && !feedVisible && <span className="count">{unread > 9 ? "9+" : unread}</span>
            )}
          </button>
          <button className="icon-btn" title="Leave table" aria-label="Leave table" onClick={leave}><Icon name="leave" /></button>
        </header>

        <div className="stage">{stage}</div>
        <div className="dock">{dock}</div>

        <aside className={"rail feed-rail" + (narrow ? " drawer" : "") + (drawerOpen ? " is-open" : "")} aria-label="Chat and players">
          <div className="rail-head">
            <div className="rail-tabs" role="tablist">
              <button role="tab" aria-selected={tab === "chat"} className={tab === "chat" ? "is-on" : ""} onClick={() => setTab("chat")}>
                Chat{unread > 0 && tab !== "chat" && <span className="dot" />}
              </button>
              <button role="tab" aria-selected={tab === "players"} className={tab === "players" ? "is-on" : ""} onClick={() => setTab("players")}>
                Players <span className="tab-count">{room.players.length}</span>
                {pendingRequests.length > 0 && <span className="tab-count is-alert">{pendingRequests.length}</span>}
              </button>
            </div>
            {narrow && (
              <button className="icon-btn" aria-label="Close" onClick={() => setDrawerOpen(false)}><Icon name="close" /></button>
            )}
          </div>
          <div className="rail-body" hidden={tab !== "chat"}>
            <Feed room={room} items={feed} active={feedVisible} onWantFocus={showChat} />
          </div>
          {tab === "players" && (
            <div className="rail-body">
              <PlayersPanel
                room={room}
                meta={playerMeta}
                footer={
                  (isHost && bots) || playersFooter ? (
                    <div className="players-footer">
                      {isHost && bots && (
                        <button className="btn sm ghost add-bot" disabled={full} onClick={() => actions.addBot().catch((e: Error) => toast(e.message))}>
                          <Icon name="bot" />{full ? "Table is full" : "Add a bot"}
                        </button>
                      )}
                      {playersFooter}
                    </div>
                  ) : null
                }
              />
            </div>
          )}
        </aside>
        {narrow && drawerOpen && <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} />}
      </div>
      <JoinRequestsToast room={room} hidden={panelVisible && tab === "players"} />
      {settingsOpen && <SettingsModal room={room} />}
    </section>
  );
}

function TableMenu({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: PointerEvent) => !(e.target as HTMLElement).closest(".menu-wrap") && onClose();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    // Clicking an item closes the menu (switches stay open so you can see them flip).
    <div className="menu" ref={ref} role="menu" onClick={(e) => (e.target as HTMLElement).closest('[role="menuitem"]') && onClose()}>
      {children}
    </div>
  );
}
