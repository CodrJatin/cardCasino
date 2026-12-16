import { useEffect, useRef, useState } from "react";
import { gameInfo } from "../../../shared/games";
import type { GameId } from "../../../shared/protocol";
import { Brand, Icon } from "../components/Icons";
import { Shuffle } from "../components/Shuffle";
import { CLIENT_GAMES } from "../games/registry";
import { navigate } from "../lib/router";
import { session } from "../lib/session";
import { joinTable, peekTable, useStore } from "../lib/store";
import { toast } from "../lib/ui";
import { Lobby } from "./Lobby";

/** /t/CODE — joins (or re-joins) the table, then shows the lobby or the running game. */
export function TableRoute({ code }: { code: string }) {
  const me = useStore((s) => s.me);
  const room = useStore((s) => s.room);
  const connected = useStore((s) => s.connected);
  const notice = useStore((s) => s.notice);
  const inRoom = me?.code === code && room?.code === code;

  // Removed from the table (kicked / table gone) → home with the notice.
  useEffect(() => {
    if (notice && !me) navigate("/", true);
  }, [notice, me]);

  if (inRoom) return <InRoom />;
  return <JoinGate code={code} connected={connected} />;
}

/** Room notices (joins, leaves, host changes) aren't in the chat any more: show new ones as a brief toast. */
function useRoomNotices() {
  const chat = useStore((s) => s.chat);
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const last = chat[chat.length - 1]?.id ?? 0;
    if (seen.current === null) {
      seen.current = last; // history from joining: already happened
      return;
    }
    const fresh = chat.filter((m) => m.id > seen.current! && m.kind === "system");
    seen.current = Math.max(seen.current, last);
    if (fresh.length) toast(fresh[fresh.length - 1].text);
  }, [chat]);
}

function InRoom() {
  const room = useStore((s) => s.room)!;
  useRoomNotices();
  const [shuffling, setShuffling] = useState(false);
  const prev = useRef(room.status);
  useEffect(() => {
    if (prev.current === "lobby" && room.status === "playing") {
      setShuffling(true);
      const t = setTimeout(() => setShuffling(false), 1700);
      prev.current = room.status;
      return () => clearTimeout(t);
    }
    prev.current = room.status;
  }, [room.status]);

  const game = CLIENT_GAMES[room.gameId];
  if (room.status === "lobby" || !game) return <Lobby room={room} />;
  return (
    <>
      <game.Table room={room} />
      {shuffling && <Shuffle label="Shuffling the deck" sub={room.tableName} />}
    </>
  );
}

function JoinGate({ code, connected }: { code: string; connected: boolean }) {
  const saved = session.seat(code);
  const [name, setName] = useState(session.name());
  const [info, setInfo] = useState<{ tableName: string; gameId: GameId; players: number; maxPlayers: number; status: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);

  // Rejoin silently if we already hold a seat at this table.
  useEffect(() => {
    if (!connected || tried.current) return;
    tried.current = true;
    if (saved) {
      setBusy(true);
      joinTable(code, session.name() || "Player").catch(() => {
        session.forgetSeat(code);
        setBusy(false);
        loadInfo();
      });
    } else loadInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  function loadInfo() {
    peekTable(code)
      .then(setInfo)
      .catch((e: Error) => setError(e.message));
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await joinTable(code, name.trim());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  if (busy && saved) return <Shuffle label="Finding your seat" sub={`Table ${code}`} />;

  const full = info && info.players >= info.maxPlayers;
  return (
    <section className="screen is-active" aria-label="Join table">
      <header className="topbar">
        <button className="plain" onClick={() => navigate("/")} aria-label="Home"><Brand /></button>
      </header>
      <div className="join-wrap">
        <form className="join-card" onSubmit={submit}>
          <span className="eyebrow">You're invited</span>
          {info ? (
            <>
              <h2>{info.tableName}</h2>
              <p className="muted">
                {gameInfo(info.gameId).name} · {info.players} of {info.maxPlayers} seats taken{info.status === "playing" ? " · game in progress" : ""}
              </p>
            </>
          ) : error ? (
            <>
              <h2>Table not found</h2>
              <p className="muted">{error} Check the code with whoever invited you.</p>
            </>
          ) : (
            <>
              <h2>Table {code}</h2>
              <p className="muted">Looking up the table<span className="waiting-dots"><i /><i /><i /></span></p>
            </>
          )}
          <div className="code-chip" aria-label={`Table code ${code}`}>{code}</div>
          {info && !full && (
            <>
              <label className="field">
                <div className="lbl"><b>Your name</b><small>What others will see</small></div>
                <input className="text-input" autoFocus value={name} maxLength={16} placeholder="e.g. Sam" onChange={(e) => setName(e.target.value)} />
              </label>
              {info.status === "playing" && <p className="hint">The game's already running. You'll be dealt in from the next hand.</p>}
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="btn gold lg" disabled={busy || !name.trim()}>
                {busy ? "Joining…" : "Take a seat"} <Icon name="arrow" />
              </button>
            </>
          )}
          {full && <p className="form-error">This table is full.</p>}
          {(error && !info) || full ? (
            <button type="button" className="btn" onClick={() => navigate("/")}>Back to home</button>
          ) : null}
        </form>
      </div>
    </section>
  );
}
