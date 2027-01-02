import type { ReactNode } from "react";
import type { GameId, TableView } from "../../../shared/protocol";
import { gameInfo } from "../../../shared/games";
import { seatPoint } from "../lib/geometry";
import { sitAt, look } from "../lib/moves";
import { useStore } from "../lib/store";
import { useIsSpeaking } from "./VoiceControls";
import { Avatar } from "./Avatar";
import { MiniCard } from "./Card";

export interface FeltSeat {
  id: string;
  name: string;
  avatar: number;
  connected?: boolean;
  bot?: boolean;
}

/** A small live table: felt in its game's colour with the people around it. */
export function MiniFelt({ id, gameId, seats, turnId, children }: { id?: string; gameId: GameId; seats: FeltSeat[]; turnId?: string | null; children?: ReactNode }) {
  return (
    <div className={"mini" + (seats.length > 9 ? " is-crowded" : "")} data-game={gameId}>
      <div className="mini-felt" style={id ? { viewTransitionName: `t-${id}` } : undefined}>
        {children}
      </div>
      {seats.map((s, i) => {
        const p = seatPoint(i, Math.max(seats.length, 2), "seat", false);
        return <MiniSeat key={s.id} s={s} x={p.x} y={p.y} turn={turnId === s.id} />;
      })}
    </div>
  );
}

function MiniSeat({ s, x, y, turn }: { s: FeltSeat; x: number; y: number; turn: boolean }) {
  const speaking = useIsSpeaking(s.id, s.bot);
  return (
    <span className={"mini-seat" + (turn ? " is-turn" : "") + (s.connected === false ? " is-away" : "")} style={{ left: `${x}%`, top: `${y}%` }} title={s.name}>
      <Avatar name={s.name} avatar={s.avatar} className={speaking ? "is-speaking" : ""} />
    </span>
  );
}

/** One table on the room floor, printed like a label: number, name, live felt, and the way in. */
export function TableLabel({ table: t }: { table: TableView }) {
  const meId = useStore((s) => s.me?.playerId) ?? "";
  const watching = useStore((s) => s.room?.members.filter((m) => m.at === t.id && m.playing !== t.id).length ?? 0);
  const mine = t.players.some((p) => p.id === meId);
  const kept = t.kept.includes(meId);
  const full = t.players.length >= t.maxPlayers;
  const turnName = t.live?.turnId ? (t.live.turnId === meId ? "Your turn" : `${t.players.find((p) => p.id === t.live!.turnId)?.name ?? "Someone"} to play`) : null;
  const playing = t.status === "playing";
  return (
    <article className={"tcard" + (mine ? " is-mine" : "")} data-game={t.gameId} aria-label={`${t.tableName}, ${gameInfo(t.gameId).name}`}>
      <header>
        <span className="tcard-no" aria-hidden="true">{t.no}</span>
        <div>
          <h3>{t.tableName}</h3>
          <p>{gameInfo(t.gameId).name}</p>
        </div>
        <span className="tcard-state">{playing ? t.live?.label ?? "Playing" : "Not started"}</span>
      </header>
      <button type="button" className="tcard-felt" onClick={() => look(t.id)} aria-label={mine ? `Go to ${t.tableName}` : `Watch ${t.tableName}`}>
        <MiniFelt id={t.id} gameId={t.gameId} seats={t.players} turnId={t.live?.turnId}>
          {t.live?.cards?.length ? <span className="mini-cards">{t.live.cards.map((c) => <MiniCard key={c} code={c} />)}</span> : null}
          <b>{playing ? t.live?.detail ?? "" : t.players.length ? "Waiting to start" : "Empty"}</b>
          {turnName && <small>{turnName}</small>}
        </MiniFelt>
      </button>
      <footer>
        <span className="tcard-count">
          {t.players.length} of {t.maxPlayers} seats
          {watching > 0 && <> · {watching} watching</>}
        </span>
        {mine ? (
          <button type="button" className="btn gold" onClick={() => look(t.id)}>Back to my seat</button>
        ) : (
          <>
            <button type="button" className="btn ghost" onClick={() => look(t.id)}>Watch</button>
            <button type="button" className="btn" disabled={full} onClick={() => sitAt(t)}>{full ? "Full" : kept ? "Take my seat back" : "Sit down"}</button>
          </>
        )}
      </footer>
    </article>
  );
}
