import { useEffect, useState } from "react";
import { CODE_LENGTH, type GameId } from "../../../shared/protocol";
import { GAMES } from "../../../shared/games";
import { Card, MiniCard } from "../components/Card";
import { Brand, Icon } from "../components/Icons";
import { RoomDemo } from "../components/RoomDemo";
import { navigate, roomPath } from "../lib/router";
import { session } from "../lib/session";
import { clearNotice, createRoom, peekRoom, useStore } from "../lib/store";
import { openModal } from "../lib/ui";

export function Home() {
  const notice = useStore((s) => s.notice);
  return (
    <section className="screen home" aria-label="cardCasino">
      {notice && (
        <div className="notice" role="status">
          {notice} <button className="icon-btn" aria-label="Dismiss" onClick={clearNotice}><Icon name="close" size={16} /></button>
        </div>
      )}
      <div className="home-top">
        <div className="home-start">
          <Brand />
          <h1>Card night, all in <em>one room.</em></h1>
          <p>Open a room, send the link, play cards. Out of chips? Start another table while the rest finish.</p>
          <StartForm />
          <JoinForm />
        </div>
        <RoomDemo />
      </div>
      <ul className="home-games">
        {GAMES.filter((g) => g.available).map((g) => (
          <li key={g.id} data-game={g.id}>
            <div className="home-art" aria-hidden="true">{g.art.map((c) => <Card key={c} code={c} />)}</div>
            <h2>{g.name}</h2>
            <p>{g.blurb}</p>
            {g.id === "holdem" && <button className="btn ghost sm" onClick={() => openModal("ranks")}>See which hands win</button>}
          </li>
        ))}
      </ul>
      <footer className="home-foot">No sign-up, no real money. Rooms disappear when everyone leaves.</footer>
    </section>
  );
}

function StartForm() {
  const connected = useStore((s) => s.connected);
  const [name, setName] = useState(session.name());
  const [game, setGame] = useState<GameId>("holdem");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Add your name so friends know who you are.");
    setBusy(true);
    setError("");
    try {
      const res = await createRoom(name.trim(), game);
      navigate(roomPath(res.code, 1));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="start" onSubmit={submit}>
      <label className="field">
        <b>Your name</b>
        <input className="text-input" value={name} maxLength={16} autoComplete="nickname" aria-invalid={!!error} aria-describedby={error ? "start-err" : undefined} onChange={(e) => setName(e.target.value)} />
      </label>
      <fieldset className="field">
        <legend>First table</legend>
        <div className="game-pick" role="radiogroup" aria-label="First table">
          {GAMES.filter((g) => g.available).map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={g.id === game} data-game={g.id} onClick={() => setGame(g.id)}>
              <span aria-hidden="true">{g.art.slice(0, 2).map((c) => <MiniCard key={c} code={c} />)}</span>
              {g.name}
            </button>
          ))}
        </div>
      </fieldset>
      {error && <p className="form-error" id="start-err" role="alert">{error}</p>}
      <button className="btn gold lg" disabled={busy || !connected}>{busy ? "Opening…" : connected ? "Open a room" : "Connecting…"}</button>
    </form>
  );
}

function JoinForm() {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  useEffect(() => setError(""), [code]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== CODE_LENGTH) return setError(`Codes have ${CODE_LENGTH} characters.`);
    await peekRoom(code).then(() => navigate(roomPath(code)), (err: Error) => setError(err.message));
  };
  /** Accepts a code or a whole pasted link. */
  const clean = (v: string) => (v.match(/\/t\/([A-Za-z0-9]+)/)?.[1] ?? v).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
  return (
    <form className="join" onSubmit={submit}>
      <label htmlFor="code">Got a code?</label>
      <input id="code" className="text-input code-input" value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-describedby={error ? "code-err" : undefined} onChange={(e) => setCode(clean(e.target.value))} />
      <button className="btn" disabled={!code}>Join</button>
      {error && <p className="form-error" id="code-err" role="alert">{error}</p>}
    </form>
  );
}
