import { useEffect, useRef, useState } from "react";
import { GAMES } from "../../../shared/games";
import { CODE_LENGTH } from "../../../shared/protocol";
import { Avatar } from "../components/Avatar";
import { Card } from "../components/Card";
import { Brand, Icon } from "../components/Icons";
import { navigate } from "../lib/router";
import { session } from "../lib/session";
import { clearNotice, useStore } from "../lib/store";
import { openModal } from "../lib/ui";

export function Home() {
  const [code, setCode] = useState("");
  const [name, setName] = useState(session.name());
  const [editing, setEditing] = useState(false);
  const notice = useStore((s) => s.notice);
  const artRef = useRef<HTMLDivElement>(null);

  // Gentle parallax on the hero cards
  useEffect(() => {
    const art = artRef.current;
    if (!art || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const floats = [...art.querySelectorAll<HTMLElement>(".float")];
    const onMove = (e: PointerEvent) => {
      const dx = e.clientX / innerWidth - 0.5;
      const dy = e.clientY / innerHeight - 0.5;
      floats.forEach((f) => {
        const d = Number(f.dataset.depth);
        f.style.transform = `translate(${dx * d}px, ${dy * d}px)`;
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useEffect(() => () => void clearNotice(), []);

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length === CODE_LENGTH) navigate(`/t/${code}`);
  };
  const saveName = () => {
    const n = name.trim().slice(0, 16);
    session.setName(n);
    setName(n);
    setEditing(false);
  };

  return (
    <section className="screen is-active" aria-label="Home">
      <header className="topbar">
        <Brand />
        <nav className="topnav">
          <a href="/" className="is-on" onClick={(e) => e.preventDefault()}>Play</a>
          <a href="#rules" onClick={(e) => { e.preventDefault(); openModal("ranks"); }}>Hand rankings</a>
          <a href="#games" onClick={(e) => { e.preventDefault(); document.getElementById("games")?.scrollIntoView({ behavior: "smooth" }); }}>Games</a>
        </nav>
        <div className="spacer" />
        {editing ? (
          <form className="me-chip editing" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
            <input autoFocus value={name} maxLength={16} placeholder="Your name" onChange={(e) => setName(e.target.value)} onBlur={saveName} aria-label="Your name" />
          </form>
        ) : (
          <button className="me-chip" onClick={() => setEditing(true)}>
            <Avatar name={name || "You"} avatar={0} />
            <span className="who">
              <b>{name || "Guest"}</b>
              <small>{name ? "Change name" : "Set your name"}</small>
            </span>
          </button>
        )}
      </header>

      <main className="home">
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button onClick={clearNotice} aria-label="Dismiss"><Icon name="close" size={14} /></button>
          </div>
        )}
        <div className="hero">
          <div>
            <span className="eyebrow">Private tables · Up to 10 players</span>
            <h1>
              Pull up
              <br />
              a chair. <em>We'll&nbsp;deal.</em>
            </h1>
            <p className="lede">Start a card table in seconds and send your friends one link. New to poker? The table explains your hand and every choice as you play.</p>
            <div className="hero-actions">
              <button className="btn gold lg" onClick={() => navigate("/create")}>
                Create a table <Icon name="arrow" />
              </button>
              <form className="join-box" onSubmit={join}>
                <label htmlFor="joincode">Code</label>
                <input
                  id="joincode"
                  maxLength={CODE_LENGTH}
                  placeholder="K7Q2XP"
                  autoComplete="off"
                  spellCheck={false}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                />
                <button className="btn sm" type="submit" disabled={code.length !== CODE_LENGTH}>
                  Join
                </button>
              </form>
            </div>
            <div className="hero-meta">
              <div><b>2–10</b>players per table</div>
              <div><b>No sign-up</b>just a name</div>
              <div><b>Free</b>play-money chips</div>
            </div>
          </div>
          <div className="hero-art" ref={artRef} aria-hidden="true">
            <div className="orbit" />
            <div className="orbit o2" />
            <div className="float c1" data-depth="18"><Card code="Qh" /></div>
            <div className="float c2" data-depth="30"><Card code="As" /></div>
            <div className="float c3" data-depth="22"><Card code="Kc" /></div>
            <svg className="chip-big float" data-depth="40"><use href="#chip-art" /></svg>
            <svg className="chip-big b2 float" data-depth="12"><use href="#chip-art" /></svg>
          </div>
        </div>

        <div className="shelf-head" id="games">
          <div>
            <span className="eyebrow">The card room</span>
            <h2>Pick a game</h2>
          </div>
        </div>
        <div className="shelf">
          {GAMES.map((g) =>
            g.available ? (
              <button key={g.id} className="game-tile featured" onClick={() => navigate("/create")}>
                <GameTileBody g={g} />
              </button>
            ) : (
              <div key={g.id} className="game-tile soon">
                <GameTileBody g={g} />
              </div>
            ),
          )}
        </div>

        <div className="learn-strip">
          <div className="learn-step"><span className="n">i.</span><h4>Create a table</h4><p>Pick the blinds and starting chips. Beginner help is on unless you turn it off.</p></div>
          <div className="learn-step"><span className="n">ii.</span><h4>Share the code</h4><p>Friends open your link or type the six-letter code. Nobody needs an account.</p></div>
          <div className="learn-step"><span className="n">iii.</span><h4>Learn while playing</h4><p>See your hand's name, how strong it is, and what each button does.</p></div>
        </div>
        <footer className="foot">Play-money only. No real money is ever involved.</footer>
      </main>
    </section>
  );
}

function GameTileBody({ g }: { g: (typeof GAMES)[number] }) {
  return (
    <>
      <span className="eyebrow muted">{g.family}</span>
      <h3>{g.name}</h3>
      <p>{g.blurb}</p>
      <div className="tags">
        {g.available ? <span className="tag live">Ready to play</span> : <span className="tag">Coming soon</span>}
        <span className="tag">{g.minPlayers}–{g.maxPlayers} players</span>
      </div>
      <div className="tile-art">
        {g.art.map((c) => (
          <Card key={c} code={c} />
        ))}
      </div>
    </>
  );
}
