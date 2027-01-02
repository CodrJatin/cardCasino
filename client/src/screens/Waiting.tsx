import { useMemo, useState } from "react";
import { GAMES, gameInfo } from "../../../shared/games";
import type { TableView } from "../../../shared/protocol";
import { MiniCard } from "../components/Card";
import { Icon } from "../components/Icons";
import { RoomShell } from "../components/RoomShell";
import { SeatPod } from "../components/SeatPod";
import { WatchBar } from "../components/TableShell";
import { CLIENT_GAMES } from "../games/registry";
import { compactSeats, pct, seatPoint } from "../lib/geometry";
import { usePortrait } from "../lib/hooks";
import { inviteUrl } from "../lib/router";
import { actions, useStore } from "../lib/store";
import { openModal, shareInvite, toast } from "../lib/ui";

const fail = (e: Error) => toast(e.message);

/** A table before its game starts: who's here, which game, and the button that deals. */
export function Waiting({ table }: { table: TableView }) {
  const meId = useStore((s) => s.me?.playerId);
  const roomHostId = useStore((s) => s.room?.hostId);
  // Same people the server will reach: anyone else not in the middle of a game.
  const free = useStore((s) => s.room?.members.filter((m) => m.id !== meId && m.connected && m.playing !== table.id && s.room!.tables.find((t) => t.id === m.playing)?.status !== "playing").length ?? 0);
  const me = table.players.find((p) => p.id === meId);
  const runs = table.hostId === meId || (roomHostId === meId && !!me);
  const info = gameInfo(table.gameId);
  const game = CLIENT_GAMES[table.gameId]!;
  const portrait = usePortrait();
  const [starting, setStarting] = useState(false);
  const missing = info.minPlayers - table.players.length;
  const full = table.players.length >= table.maxPlayers;

  const seats = useMemo(() => {
    const { index, total } = compactSeats(table.players.map((p) => p.seat), me?.seat ?? null, full ? 0 : 1);
    return { taken: table.players.map((p) => ({ p, pos: seatPoint(index.get(p.seat) ?? 0, total, "seat", portrait) })), open: full ? null : seatPoint(total - 1, total, "seat", portrait) };
  }, [table.players, full, me?.seat, portrait]);

  const start = async () => {
    setStarting(true);
    await actions.start(table.id).catch(fail);
    setStarting(false);
  };
  const host = table.players.find((p) => p.isHost);

  const stage = (
    <div className="table-wrap">
      <div className="felt">
        <div className="felt-center">
          <h1>{info.name}</h1>
          <p>{info.blurb}</p>
        </div>
      </div>
      {seats.taken.map(({ p, pos }) => (
        <SeatPod key={p.id} player={p} isMe={p.id === meId} pos={pos} sub={p.isHost ? "Host" : p.bot ? "Bot" : "Ready"} />
      ))}
      {seats.open && (
        <button className="open-seat" style={pct(seats.open)} onClick={() => (runs ? actions.addBot(table.id).catch(fail) : shareInvite(inviteUrl(table.code), table.tableName))}>
          <Icon name="plus" size={18} />
          {runs ? "Add a bot" : "Invite"}
        </button>
      )}
    </div>
  );

  const dock = !me ? (
    <WatchBar table={table} />
  ) : (
    <div className="start-bar">
      {runs ? (
        <div className="game-pick" role="radiogroup" aria-label="Game">
          {GAMES.filter((g) => g.available).map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={g.id === table.gameId} data-game={g.id} onClick={() => g.id !== table.gameId && actions.switchGame(table.id, g.id).catch(fail)}>
              <span aria-hidden="true">{g.art.slice(0, 2).map((c) => <MiniCard key={c} code={c} />)}</span>
              {g.name}
            </button>
          ))}
        </div>
      ) : (
        <dl className="rules">
          {game.summary(table.settings).slice(1, 5).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      <div className="start-main">
        {runs ? (
          <button className="btn gold lg" onClick={start} disabled={missing > 0 || starting}>
            {missing > 0 ? `Needs ${missing} more ${missing === 1 ? "player" : "players"}` : starting ? "Dealing…" : "Deal the cards"}
          </button>
        ) : (
          <p className="waiting-host">Waiting for {host?.name ?? "the host"} to deal</p>
        )}
      </div>
      <div className="start-side">
        {free > 0 && <button className="btn" onClick={() => actions.call(table.id).then(() => toast("Called everyone who's free"), fail)}>Call everyone over</button>}
        {runs && <button className="btn" onClick={() => openModal("settings")}>Settings</button>}
      </div>
    </div>
  );
  return <RoomShell table={table} className="waiting-screen" stage={stage} dock={dock} info={<span>{table.players.length} of {table.maxPlayers} seats</span>} />;
}
