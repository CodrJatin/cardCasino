import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GAMES } from "../../../shared/games";
import type { GameId, RoomPlayer, TableView } from "../../../shared/protocol";
import { useMedia } from "../lib/hooks";
import { closeTable, quitRoom, standUp } from "../lib/moves";
import { inviteUrl } from "../lib/router";
import { actions, setPrefs, useStore } from "../lib/store";
import { askConfirm, copyText, openModal, toast, useUI } from "../lib/ui";
import { refreshAudioInputs, setAudioInput, setVoiceMode, toggleDeafen, useVoice } from "../lib/voice";
import { Feed, type FeedItem } from "./Feed";
import { Icon } from "./Icons";
import { JoinRequestsToast, usePendingRequests } from "./JoinRequests";
import { PeoplePanel } from "./PeoplePanel";
import { PingBadge } from "./PingBadge";
import { SettingsModal } from "./SettingsModal";
import { TableTabs } from "./TableTabs";
import { VoiceControls } from "./VoiceControls";

export interface RoomShellProps {
  /** The table on screen; absent on the floor. */
  table?: TableView;
  /** Short facts for the top bar (blinds, hand number…). */
  info?: ReactNode;
  stage: ReactNode;
  dock?: ReactNode;
  /** Game announcements for the chat. */
  feed?: FeedItem[];
  /** Extra items for the menu (buttons with role="menuitem"). */
  menu?: ReactNode;
  tools?: ReactNode;
  playerMeta?: (p: RoomPlayer) => ReactNode;
  playersFooter?: ReactNode;
  className?: string;
}

const fail = (e: Error) => toast(e.message);
const NO_FEED: FeedItem[] = [];

/** The frame around everything inside a room: where you are, voice, menu, chat and people. */
export function RoomShell({ table, info, stage, dock, feed = NO_FEED, menu, tools, playerMeta, playersFooter, className = "" }: RoomShellProps) {
  const room = useStore((s) => s.room)!;
  const unread = useStore((s) => s.unread);
  const settingsOpen = useUI((s) => s.modal === "settings");
  const narrow = useMedia("(max-width: 1180px)");
  const compact = useMedia("(max-width: 1020px)");
  const [railOpen, setRailOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "people">(table ? "chat" : "people");
  const requests = usePendingRequests(room);
  const visible = narrow ? drawerOpen : railOpen;
  const chatVisible = visible && tab === "chat";
  const showChat = useCallback(() => {
    setTab("chat");
    if (narrow) setDrawerOpen(true);
    else setRailOpen(true);
  }, [narrow]);
  useEffect(() => {
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);

  const style = table ? ({ ["--vt-felt"]: `t-${table.id}` } as CSSProperties) : undefined;
  return (
    <section className={"screen " + className} data-game={table?.gameId} style={style} aria-label={table ? table.tableName : room.name}>
      <div className={"game" + (railOpen ? "" : " rail-closed") + (dock ? "" : " no-dock")}>
        <header className="gbar">
          <TableTabs room={room} compact={compact} />
          {info && <div className="blind-info">{info}</div>}
          <div className="spacer" />
          <PingBadge />
          <VoiceControls />
          {tools}
          <div className="menu-wrap">
            <button className="icon-btn" title="Menu" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}><Icon name="gear" /></button>
            {menuOpen && <ShellMenu table={table} extra={menu} onClose={() => setMenuOpen(false)} />}
          </div>
          <button
            className="icon-btn feed-toggle"
            title={visible ? "Hide chat and people" : "Show chat and people"}
            aria-label="Chat and people"
            aria-expanded={visible}
            onClick={() => (narrow ? setDrawerOpen((o) => !o) : setRailOpen((o) => !o))}
          >
            <Icon name="chat" />
            {requests.length > 0 && !(visible && tab === "people") ? (
              <span className="count is-alert">{requests.length}</span>
            ) : (
              unread > 0 && !chatVisible && <span className="count">{unread > 9 ? "9+" : unread}</span>
            )}
          </button>
        </header>

        <div className="stage">{stage}</div>
        {dock && <div className="dock">{dock}</div>}

        <aside className={"rail" + (narrow ? " drawer" : "") + (drawerOpen ? " is-open" : "")} aria-label="Chat and people">
          <div className="rail-head">
            <div className="rail-tabs" role="tablist">
              <button role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>
                Chat{unread > 0 && tab !== "chat" && <span className="tab-count">{unread > 9 ? "9+" : unread}</span>}
              </button>
              <button role="tab" aria-selected={tab === "people"} onClick={() => setTab("people")}>
                People <span className={"tab-count" + (requests.length ? " is-alert" : "")}>{requests.length || room.members.length}</span>
              </button>
            </div>
            {narrow && <button className="icon-btn" aria-label="Close" onClick={() => setDrawerOpen(false)}><Icon name="close" /></button>}
          </div>
          <div className="rail-body" hidden={tab !== "chat"}>
            <Feed room={room} table={table} items={feed} active={chatVisible} onWantFocus={showChat} />
          </div>
          {tab === "people" && (
            <div className="rail-body">
              <PeoplePanel room={room} table={table} meta={playerMeta} footer={playersFooter} />
            </div>
          )}
        </aside>
        {narrow && drawerOpen && <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} />}
      </div>
      <JoinRequestsToast room={room} hidden={visible && tab === "people"} />
      {settingsOpen && table && <SettingsModal table={table} />}
    </section>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button role="menuitemcheckbox" aria-checked={on} onClick={onClick}>
      <span>{children}</span>
      <i className={"mini-switch" + (on ? " on" : "")} />
    </button>
  );
}

function ShellMenu({ table, extra, onClose }: { table?: TableView; extra?: ReactNode; onClose: () => void }) {
  const room = useStore((s) => s.room)!;
  const meId = useStore((s) => s.me?.playerId);
  const prefs = useStore((s) => s.prefs);
  const phase = useStore((s) => (s.game as { phase?: string } | null)?.phase);
  const inVoice = useVoice((s) => s.status === "connected");
  const deafened = useVoice((s) => s.deafened);
  const inputs = useVoice((s) => s.audioInputs);
  const inputId = useVoice((s) => s.selectedInputId);
  const ref = useRef<HTMLDivElement>(null);
  const seated = !!table?.players.some((p) => p.id === meId);
  const runs = !!table && (table.hostId === meId || room.hostId === meId);
  const playing = table?.status === "playing";
  /** Hands/rounds in progress can't be abandoned by a game switch. */
  const midRound = phase === "hand" || phase === "dealing" || phase === "playing";

  useEffect(() => {
    if (room.voiceEnabled) void refreshAudioInputs();
  }, [room.voiceEnabled]);
  useEffect(() => {
    const away = (e: PointerEvent) => !(e.target as HTMLElement).closest(".menu-wrap") && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);

  const switchGame = async (id: GameId, name: string) => {
    const ok = await askConfirm({ title: `Switch to ${name}?`, body: "Everyone keeps their seat and the new game starts right away. Chips and scores don't carry over.", confirmLabel: `Play ${name}` });
    if (ok) actions.switchGame(table!.id, id).catch(fail);
  };
  const end = async () => {
    if (await askConfirm({ title: "End the game?", body: "The table goes back to waiting, and chips and scores reset.", confirmLabel: "End game", danger: true })) actions.end(table!.id).catch(fail);
  };

  return (
    // Choosing an item closes the menu; switches stay open so you can see them flip.
    <div className="menu" ref={ref} role="menu" onClick={(e) => (e.target as HTMLElement).closest('[role="menuitem"]') && onClose()}>
      {extra}
      {extra && <hr />}
      {runs && (
        <>
          {playing &&
            GAMES.filter((g) => g.available && g.id !== table.gameId).map((g) => (
              <button key={g.id} role="menuitem" disabled={midRound} onClick={() => switchGame(g.id, g.name)}>
                Switch to {g.name} {midRound && <small>after this round</small>}
              </button>
            ))}
          <button role="menuitem" disabled={table.players.length >= table.maxPlayers} onClick={() => actions.addBot(table.id).catch(fail)}>Add a bot</button>
          <button role="menuitem" onClick={() => openModal("settings")}>Table settings</button>
          {playing && <button role="menuitem" onClick={end}>End game</button>}
          <button role="menuitem" onClick={() => closeTable(table)}>Close table</button>
          <hr />
        </>
      )}
      <Toggle on={prefs.sound} onClick={() => setPrefs({ sound: !prefs.sound })}>Sounds</Toggle>
      {room.voiceEnabled && (
        <>
          <Toggle on={prefs.voiceMode === "ptt"} onClick={() => setVoiceMode(prefs.voiceMode === "ptt" ? "open" : "ptt")}>Push to talk <small>Space</small></Toggle>
          {inVoice && <Toggle on={deafened} onClick={toggleDeafen}>Deafen</Toggle>}
          {inputs.length > 1 && (
            <label className="menu-device">
              Microphone
              <select value={inputId} onChange={(e) => void setAudioInput(e.target.value)}>
                <option value="">System default</option>
                {inputs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
              </select>
            </label>
          )}
        </>
      )}
      <hr />
      <button role="menuitem" onClick={() => copyText(inviteUrl(room.code), "Invite link copied")}>Copy invite link</button>
      {table && seated && <button role="menuitem" onClick={standUp}>Stand up and watch</button>}
      <button role="menuitem" className="danger-text" onClick={quitRoom}>Leave the room</button>
    </div>
  );
}
