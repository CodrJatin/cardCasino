import { useEffect, useRef, useState } from "react";
import { GAMES } from "../../../shared/games";
import { CODE_LENGTH, MAX_NAME, type GameId } from "../../../shared/protocol";
import { Card } from "../components/Card";
import { Brand, Icon } from "../components/Icons";
import { CLIENT_GAMES } from "../games/registry";
import { navigate } from "../lib/router";
import { session } from "../lib/session";
import { clearNotice, createTable, useStore } from "../lib/store";
import { openModal } from "../lib/ui";

const LAST_GAME = "cardcasino:lastGame";
const HERO_CARDS = ["9c", "Qd", "As", "Kh", "XR"] as const;
const AVAILABLE_GAMES = GAMES.filter((g) => g.available);

const STEPS = [
  {
    n: "01",
    icon: "plus" as const,
    title: "Create a table",
    body: "Pick a game, enter the name your friends know you by, and open a private room in seconds.",
  },
  {
    n: "02",
    icon: "link" as const,
    title: "Share the code",
    body: "Send the 6-letter code or table link so up to ten friends can join straight from their browser.",
  },
  {
    n: "03",
    icon: "bot" as const,
    title: "Play",
    body: "Deal real rounds together at your own pace, and add bots anytime if you're short on players.",
  },
];

export function Home() {
  const [name, setName] = useState(session.name());
  const [gameId, setGameId] = useState<GameId>(() => {
    const last = localStorage.getItem(LAST_GAME) as GameId | null;
    return last && GAMES.some((g) => g.id === last && g.available) ? last : "holdem";
  });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const notice = useStore((s) => s.notice);
  const connected = useStore((s) => s.connected);
  const createBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => () => void clearNotice(), []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError("Type the name other players will see.");
    setBusy(true);
    setError("");
    try {
      localStorage.setItem(LAST_GAME, gameId);
      const res = await createTable(n, gameId, CLIENT_GAMES[gameId]!.defaultSettings);
      navigate(`/t/${res.code}`, true);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) session.setName(name.trim());
    if (code.length === CODE_LENGTH) navigate(`/t/${code}`);
  };

  const pickGame = (id: GameId) => {
    setGameId(id);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    createBtnRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    createBtnRef.current?.focus({ preventScroll: true });
  };

  return (
    <section className="screen is-active landing" aria-label="Home">
      <header className="topbar landing-topbar">
        <Brand />
        <button
          type="button"
          className="home-ranks-link"
          onClick={() => openModal("ranks")}
        >
          <Icon name="cards" size={15} />
          Hand rankings
        </button>
      </header>

      <main className="landing-main">
        {notice && (
          <div className="notice home-notice" role="status">
            <span>{notice}</span>
            <button type="button" onClick={clearNotice} aria-label="Dismiss">
              <Icon name="close" size={14} />
            </button>
          </div>
        )}

        <section className="home-hero" aria-labelledby="home-headline">
          <div className="home-hero-copy">
            <span className="eyebrow">Private card rooms · No sign-up</span>
            <h1 id="home-headline" className="home-headline">
              Pull up a chair. <em>We’ll deal.</em>
            </h1>
            <p className="home-lede">
              Open a private table for Texas Hold’em, Bluff, or Joker and invite friends with a 6-letter code.
            </p>

            <form className="home-quickstart" onSubmit={create} noValidate>
              <label className="home-field">
                <span className="sr-only">Your name</span>
                <input
                  className="text-input home-name-input"
                  value={name}
                  maxLength={MAX_NAME}
                  placeholder="Your name"
                  autoComplete="nickname"
                  onChange={(e) => {
                    setName(e.target.value);
                    setError("");
                  }}
                />
              </label>

              <label className="home-field home-select-wrap">
                <span className="sr-only">Game</span>
                <select
                  className="text-input home-game-select"
                  value={gameId}
                  aria-label="Game"
                  onChange={(e) => setGameId(e.target.value as GameId)}
                >
                  {AVAILABLE_GAMES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>

              <button
                ref={createBtnRef}
                className="btn gold lg home-create-btn"
                type="submit"
                disabled={busy || !connected}
              >
                {busy ? "Setting up…" : !connected ? "Connecting…" : "Create table"}
                <Icon name="arrow" />
              </button>
            </form>

            {error && (
              <p className="form-error home-error" role="alert">
                {error}
              </p>
            )}

            <form className="home-join" onSubmit={join}>
              <label htmlFor="home-join-code" className="home-join-label">
                Have a code?
              </label>
              <input
                id="home-join-code"
                className="home-join-input"
                maxLength={CODE_LENGTH}
                placeholder="K7Q2XP"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              />
              <button
                className="btn sm home-join-btn"
                type="submit"
                disabled={code.length !== CODE_LENGTH}
              >
                Join
              </button>
            </form>
          </div>

          <div className="home-hero-visual" aria-hidden="true">
            <div className="home-felt-glow" />
            <div className="home-felt-ring" />
            <div className="home-hero-fan">
              {HERO_CARDS.map((c, idx) => (
                <div className={`home-fan-slot home-fan-slot-${idx + 1}`} key={c}>
                  <Card code={c} />
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="home-games" aria-labelledby="home-games-heading">
          <div className="home-section-head">
            <span className="eyebrow">The card room</span>
            <h2 id="home-games-heading">Three games, one table link</h2>
          </div>

          <div className="home-tiles">
            {AVAILABLE_GAMES.map((g) => {
              const selected = gameId === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={selected}
                  className={"home-tile" + (selected ? " is-selected" : "")}
                  onClick={() => pickGame(g.id)}
                >
                  <div className="home-tile-body">
                    <div className="home-tile-top">
                      <span className="eyebrow muted">{g.family}</span>
                      {selected && <span className="home-tile-badge">Selected</span>}
                    </div>
                    <h3 className="home-tile-title">{g.name}</h3>
                    <p className="home-tile-blurb">{g.blurb}</p>
                    <div className="home-tile-meta">
                      <span>
                        {g.minPlayers}–{g.maxPlayers} players
                      </span>
                    </div>
                  </div>

                  <div className="home-tile-art" aria-hidden="true">
                    {g.art.map((c) => (
                      <Card key={c} code={c} />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="home-steps-section" aria-labelledby="home-steps-heading">
          <div className="home-section-head">
            <span className="eyebrow">How it works</span>
            <h2 id="home-steps-heading" className="sr-only">
              How it works
            </h2>
          </div>
          <ol className="home-steps">
            {STEPS.map((step) => (
              <li key={step.n} className="home-step">
                <div className="home-step-head">
                  <span className="home-step-num">{step.n}</span>
                  <Icon name={step.icon} size={16} className="home-step-icon" />
                </div>
                <h3 className="home-step-title">{step.title}</h3>
                <p className="home-step-body">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <footer className="foot home-foot">
          Play-money only. No real money is ever involved.
        </footer>
      </main>
    </section>
  );
}
