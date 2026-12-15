import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GameId, RoomView } from "../../../shared/protocol";
import { GAMES, gameInfo } from "../../../shared/games";
import { useMedia } from "../lib/hooks";
import { inviteUrl, navigate } from "../lib/router";
import { actions, leaveTable, setPrefs, useStore } from "../lib/store";
import { askConfirm, copyText, openModal, toast, useUI } from "../lib/ui";
import { Feed, type FeedItem } from "./Feed";
import { Brand, Icon } from "./Icons";
import { SettingsModal } from "./SettingsModal";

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
  className?: string;
}

/** Shared frame for every game's table: top bar, menu, leave confirmation, feed (log + chat) and layout. */
export function TableShell({ room, info, stage, dock, feed, menu, tools, leaveWarning, bots, className = "" }: TableShellProps) {
  const meId = useStore((s) => s.me?.playerId);
  const prefs = useStore((s) => s.prefs);
  const unread = useStore((s) => s.unread);
  const settingsOpen = useUI((s) => s.modal === "settings");
  const narrow = useMedia("(max-width: 1180px)");
  const [railOpen, setRailOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const isHost = room.hostId === meId;
  const phase = useStore((s) => (s.game as { phase?: string } | null)?.phase);
  /** Hands/rounds in progress can't be abandoned by a game switch. */
  const midRound = phase === "hand" || phase === "dealing" || phase === "playing";
  const feedVisible = narrow ? drawerOpen : railOpen;

  useEffect(() => {
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);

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
            <button onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}>Invite</button>
          </div>
          {info && <div className="blind-info">{info}</div>}
          <div className="spacer" />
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
            title={feedVisible ? "Hide table chat" : "Show table chat"}
            aria-label="Table chat and moves"
            aria-expanded={feedVisible}
            onClick={() => (narrow ? setDrawerOpen((o) => !o) : setRailOpen((o) => !o))}
          >
            <Icon name="chat" />
            {unread > 0 && !feedVisible && <span className="count">{unread > 9 ? "9+" : unread}</span>}
          </button>
          <button className="icon-btn" title="Leave table" aria-label="Leave table" onClick={leave}><Icon name="leave" /></button>
        </header>

        <div className="stage">{stage}</div>
        <div className="dock">{dock}</div>

        <aside className={"rail feed-rail" + (narrow ? " drawer" : "") + (drawerOpen ? " is-open" : "")} aria-label="Moves and chat">
          {narrow && (
            <div className="drawer-head">
              <b>Table</b>
              <button className="icon-btn" aria-label="Close" onClick={() => setDrawerOpen(false)}><Icon name="close" /></button>
            </div>
          )}
          <Feed room={room} items={feed} active={feedVisible} />
        </aside>
        {narrow && drawerOpen && <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} />}
      </div>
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
