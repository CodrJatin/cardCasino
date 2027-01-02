import { useEffect, useRef, useState } from "react";
import { gameInfo } from "../../../shared/games";
import type { RoomPeekResult, RoomView } from "../../../shared/protocol";
import { NudgeCard, TurnAlert } from "../components/Alerts";
import { Brand, Icon } from "../components/Icons";
import { OpenTableModal } from "../components/OpenTable";
import { Shuffle } from "../components/Shuffle";
import { CLIENT_GAMES } from "../games/registry";
import { navigate, roomPath } from "../lib/router";
import { session } from "../lib/session";
import { actions, cancelJoin, clearJoinError, joinRoom, peekRoom, useMe, useShownTable, useStore } from "../lib/store";
import { toast } from "../lib/ui";
import { Floor } from "./Floor";
import { Waiting } from "./Waiting";

/** /t/CODE and /t/CODE/2: gets you into the room, then shows the floor or the table you're looking at. */
export function RoomRoute({ code, tableNo }: { code: string; tableNo: number | null }) {
  const me = useStore((s) => s.me);
  const room = useStore((s) => s.room);
  const connected = useStore((s) => s.connected);
  const notice = useStore((s) => s.notice);

  // Removed from the room (or it's gone): home, with the reason.
  useEffect(() => {
    if (notice && !me) navigate("/", true);
  }, [notice, me]);

  if (me?.code === code && room?.code === code) return <InRoom room={room} tableNo={tableNo} />;
  return <JoinGate code={code} connected={connected} />;
}

/** Notices (joins, leaves, host changes) show as a brief toast, unless they're about a table you can't see. */
function useRoomNotices(shownId: string | undefined) {
  const chat = useStore((s) => s.chat);
  const playing = useMe()?.playing;
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const last = chat[chat.length - 1]?.id ?? 0;
    if (seen.current === null) {
      seen.current = last; // history from joining: already happened
      return;
    }
    const fresh = chat.filter((m) => m.id > seen.current! && m.kind === "system" && (!m.tableId || m.tableId === shownId || m.tableId === playing));
    seen.current = Math.max(seen.current, last);
    if (fresh.length) toast(fresh[fresh.length - 1].text);
  }, [chat, shownId, playing]);
}

/** The address bar follows what's on screen, and back/forward (or a table link) moves the screen. */
function useAddress(room: RoomView, tableNo: number | null) {
  const shown = useShownTable();
  const no = shown?.no ?? null;
  const first = useRef(true);
  const asked = useRef<number | null | undefined>(undefined);
  const lastNo = useRef(tableNo);
  useEffect(() => {
    // Opened through a link to one table: go there instead of wherever the server put us.
    if (first.current && tableNo && tableNo !== no && room.tables.some((t) => t.no === tableNo)) return;
    asked.current = undefined;
    navigate(roomPath(room.code, no), first.current);
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [no, room.code]);
  useEffect(() => {
    // A plain room link names no table: stay where the server put us.
    const roomLink = tableNo === null && lastNo.current === null;
    lastNo.current = tableNo;
    if (roomLink || tableNo === no || asked.current === tableNo) return;
    first.current = false;
    const t = tableNo ? room.tables.find((x) => x.no === tableNo) : null;
    if (t === undefined) return navigate(roomPath(room.code, no), true);
    asked.current = tableNo;
    actions.look(t?.id ?? null).catch((e: Error) => toast(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableNo]);
}

function InRoom({ room, tableNo }: { room: RoomView; tableNo: number | null }) {
  const table = useShownTable();
  useRoomNotices(table?.id);
  useAddress(room, tableNo);

  // A short shuffle when the table you're at starts.
  const [shuffling, setShuffling] = useState(false);
  const prev = useRef({ id: table?.id, status: table?.status });
  useEffect(() => {
    const started = prev.current.id === table?.id && prev.current.status === "lobby" && table?.status === "playing";
    prev.current = { id: table?.id, status: table?.status };
    if (!started) return setShuffling(false);
    setShuffling(true);
    const t = setTimeout(() => setShuffling(false), 1700);
    return () => clearTimeout(t);
  }, [table?.id, table?.status]);

  const Game = table && CLIENT_GAMES[table.gameId]?.Table;
  return (
    <>
      {!table ? <Floor room={room} /> : table.status === "playing" && Game ? <Game key={`${table.id}-${table.gameId}`} table={table} /> : <Waiting key={table.id} table={table} />}
      {shuffling && <Shuffle label="Shuffling the deck" sub={table?.tableName} />}
      <TurnAlert />
      <NudgeCard />
      <OpenTableModal />
    </>
  );
}

function JoinGate({ code, connected }: { code: string; connected: boolean }) {
  const saved = session.seat(code);
  const pendingJoin = useStore((s) => s.pendingJoin);
  const joinError = useStore((s) => s.joinError);
  const waiting = pendingJoin?.code === code;
  const [name, setName] = useState(session.name());
  const [info, setInfo] = useState<RoomPeekResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);

  const loadInfo = () =>
    peekRoom(code).then(setInfo, (e: Error) => {
      setInfo(null);
      setError(e.message);
    });

  // Walk straight back in if this browser is already in the room.
  useEffect(() => {
    if (!connected || tried.current) return;
    tried.current = true;
    if (!saved) return void loadInfo();
    setBusy(true);
    joinRoom(code, session.name() || "Player").catch(() => {
      session.forgetSeat(code);
      setBusy(false);
      void loadInfo();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  // The host answered (or we lost connection while waiting).
  useEffect(() => {
    if (waiting || !joinError) return;
    setBusy(false);
    setError(joinError);
    void loadInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, joinError]);
  useEffect(() => () => void clearJoinError(), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await joinRoom(code, name.trim());
      if ("pending" in res) setBusy(false);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const goHome = () => {
    if (waiting) cancelJoin();
    navigate("/");
  };

  if (busy && saved) return <Shuffle label="Finding your seat" sub={`Room ${code}`} />;
  const full = !!info && info.people >= info.maxPeople;

  return (
    <section className="screen gate" aria-label="Join a room">
      <button className="plain" onClick={goHome} aria-label="Home"><Brand /></button>
      {waiting ? (
        <div className="gate-card" role="status" aria-live="polite">
          <h1>Knocking on the door</h1>
          <p>{pendingJoin.roomName} is locked. The host has been asked to let you in as <b>{pendingJoin.name}</b>.</p>
          <button type="button" className="btn" onClick={() => { cancelJoin(); setBusy(false); setError(""); void loadInfo(); }}>Stop asking</button>
        </div>
      ) : !info ? (
        <div className="gate-card">
          <h1>{error ? "Room not found" : `Room ${code}`}</h1>
          <p>{error ? "It may have closed, or the code may be mistyped. Ask whoever invited you for a new link." : "Looking for the room…"}</p>
          {error && <button type="button" className="btn" onClick={goHome}>Go to the start page</button>}
        </div>
      ) : (
        <form className="gate-card" onSubmit={submit}>
          <h1>{info.roomName}</h1>
          <p>{info.people === 1 ? "1 person is" : `${info.people} people are`} here{info.locked && ". The room is locked, so the host will be asked to let you in"}.</p>
          {info.tables.length > 0 && (
            <ul className="gate-tables">
              {info.tables.map((t) => (
                <li key={t.no} data-game={t.gameId}><i className="tno">{t.no}</i>{gameInfo(t.gameId).name}<small>{t.players} playing</small></li>
              ))}
            </ul>
          )}
          {full ? (
            <p className="form-error">This room is full ({info.maxPeople} people).</p>
          ) : (
            <>
              <label className="field">
                <b>Your name</b>
                <input className="text-input" autoFocus value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
              </label>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="btn gold lg" disabled={busy || !name.trim()}>
                {info.locked && <Icon name="lock" size={18} />}
                {busy ? "One moment…" : info.locked ? "Ask to join" : "Join the room"}
              </button>
            </>
          )}
        </form>
      )}
    </section>
  );
}
