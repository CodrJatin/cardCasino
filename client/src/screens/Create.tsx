import { useState } from "react";
import { GAMES } from "../../../shared/games";
import type { GameId } from "../../../shared/protocol";
import { Card } from "../components/Card";
import { Brand, Icon } from "../components/Icons";
import { CLIENT_GAMES } from "../games/registry";
import { navigate } from "../lib/router";
import { session } from "../lib/session";
import { createTable } from "../lib/store";

export function Create() {
  const [gameId, setGameId] = useState<GameId>("holdem");
  const game = CLIENT_GAMES[gameId]!;
  const [settings, setSettings] = useState<unknown>(game.defaultSettings);
  const [name, setName] = useState(session.name());
  const [tableName, setTableName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Enter the name other players will see.");
    setBusy(true);
    setError("");
    try {
      const res = await createTable(name.trim(), gameId, settings, tableName.trim() || undefined);
      navigate(`/t/${res.code}`, true);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="screen is-active" aria-label="Create table">
      <div className="sheet-wrap">
        <form className="sheet" onSubmit={submit}>
          <aside className="sheet-side">
            <button type="button" className="plain" onClick={() => navigate("/")} aria-label="Back to home">
              <Brand />
            </button>
            <h2>
              Set the
              <br />
              table.
            </h2>
            <p>Pick these now. As host, you can change them later between hands.</p>
            <div className="preview-cards" aria-hidden="true">
              <Card code="As" />
              <Card code="Kd" />
            </div>
          </aside>
          <div className="sheet-main">
            <div className="field">
              <div className="lbl"><b>Game</b><small>More games coming soon</small></div>
              <div className="game-pick">
                {GAMES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={g.id === gameId ? "is-on" : ""}
                    disabled={!g.available}
                    onClick={() => {
                      setGameId(g.id);
                      setSettings(CLIENT_GAMES[g.id]!.defaultSettings);
                    }}
                  >
                    <b>{g.name}</b>
                    <small>{g.available ? (g.id === "holdem" ? "No-limit" : g.family) : "Soon"}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="field-row">
              <label className="field">
                <div className="lbl"><b>Your name</b></div>
                <input className="text-input" value={name} maxLength={16} placeholder="e.g. Sam" onChange={(e) => setName(e.target.value)} autoFocus={!name} />
              </label>
              <label className="field">
                <div className="lbl"><b>Table name</b><small>Optional</small></div>
                <input className="text-input" value={tableName} maxLength={32} placeholder="Friday night table" onChange={(e) => setTableName(e.target.value)} />
              </label>
            </div>
            <game.SettingsForm value={settings} onChange={setSettings} />
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="sheet-foot">
              <button type="button" className="btn ghost" onClick={() => navigate("/")}>Cancel</button>
              <button className="btn gold" disabled={busy}>
                {busy ? "Creating…" : "Create table & get link"} <Icon name="arrow" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
