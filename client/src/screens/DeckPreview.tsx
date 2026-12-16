import { useState, type CSSProperties, type ReactNode } from "react";
import { freshDeck } from "../../../shared/cards";
import { Avatar } from "../components/Avatar";
import { AVATAR_COUNT, AVATAR_NAMES } from "../components/avatars";
import { Card, MiniCard } from "../components/Card";

const SIZES = [30, 44, 64, 92, 140];
const ALL: string[] = [...freshDeck(), "XR", "XB"];
const SUIT_ORDER = ["s", "h", "d", "c"];

const wrap: CSSProperties = { padding: "28px 32px 80px", display: "grid", gap: 40, maxWidth: 1600, margin: "0 auto" };
const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" };
const h2: CSSProperties = { font: "500 22px/1.1 var(--f-display)", margin: "0 0 14px", color: "var(--text)" };
const small: CSSProperties = { font: "600 11px/1 var(--f-ui)", color: "var(--muted)", letterSpacing: ".08em", textTransform: "uppercase" };

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <h2 style={h2}>
        {title} {note && <span style={{ ...small, marginLeft: 8 }}>{note}</span>}
      </h2>
      {children}
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 10 }}>
      {children}
      <span style={small}>{label}</span>
    </div>
  );
}

/** Dev-only sheet of every card face, the back and jokers at several sizes (/dev/cards). */
export function DeckPreview() {
  const [size, setSize] = useState(92);
  const [flipped, setFlipped] = useState(false);
  const [picked, setPicked] = useState<string[]>(["7h"]);
  const toggle = (c: string) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));

  return (
    <main style={wrap}>
      <header style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <h1 style={{ ...h2, fontSize: 30, margin: 0 }}>cardCasino deck</h1>
        <div style={{ display: "flex", gap: 6 }}>
          {SIZES.map((s) => (
            <button key={s} className={"btn sm" + (s === size ? " gold" : " ghost")} onClick={() => setSize(s)}>
              {s}px
            </button>
          ))}
        </div>
      </header>

      <Section title="Full deck" note={`--card-w ${size}px`}>
        <div style={{ display: "grid", gap: 14, ["--card-w" as string]: `${size}px` }}>
          {SUIT_ORDER.map((s) => (
            <div key={s} style={row}>
              {ALL.filter((c) => c[1] === s).map((c) => (
                <Card key={c} code={c} />
              ))}
            </div>
          ))}
          <div style={row}>
            <Card code="XR" />
            <Card code="XB" />
            <Card code={null} />
          </div>
        </div>
      </Section>

      <Section title="Sizes" note="30 · 44 · 64 · 92 · 140">
        <div style={{ ...row, gap: 22 }}>
          {SIZES.map((w) => (
            <div key={w} style={{ ...row, gap: 6, ["--card-w" as string]: `${w}px` }}>
              {["As", "Td", "Kh", "Qs", "Jc", "XB"].map((c) => (
                <Card key={c} code={c} />
              ))}
              <Card code={null} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="States" note="92px">
        <div style={{ ...row, gap: 26, ["--card-w" as string]: "92px", paddingTop: 24 }}>
          <Labeled label={flipped ? "down (click)" : "up (click)"}>
            <Card code="Ah" down={flipped} onClick={() => setFlipped((f) => !f)} />
          </Labeled>
          <Labeled label="down">
            <Card code="Ah" down />
          </Labeled>
          <Labeled label="win">
            <Card code="Ks" className="win" />
          </Labeled>
          <Labeled label="key">
            <Card code="Qd" className="key" />
          </Labeled>
          <Labeled label="dim">
            <Card code="9c" className="dim" />
          </Labeled>
          <Labeled label="selected">
            <Card code="7h" selected />
          </Labeled>
          <Labeled label="playable">
            <Card code="5s" playable />
          </Labeled>
          <Labeled label="disabled">
            <Card code="Jh" disabled />
          </Labeled>
          <Labeled label="rotated (game transform)">
            <Card code="8d" style={{ transform: "rotateY(0deg) rotate(-6deg) translateY(4px)" }} />
          </Labeled>
          <Labeled label="rotated down">
            <Card code="8d" down style={{ transform: "rotateY(180deg) rotate(6deg) translateY(4px)" }} />
          </Labeled>
        </div>
      </Section>

      <Section title="Pick to play" note="click to select (Bluff)">
        <div style={{ display: "flex", ["--card-w" as string]: "84px", paddingTop: 22 }}>
          {["2c", "7h", "7d", "Qs", "Ac", "XR"].map((c, i) => (
            <div key={c} style={{ marginLeft: i ? -30 : 0 }}>
              <Card code={c} selected={picked.includes(c)} onClick={() => toggle(c)} disabled={c === "2c"} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Face-down fans">
        <div style={{ ...row, gap: 60 }}>
          {[30, 44, 64].map((w) => (
            <div key={w} style={{ position: "relative", width: w * 3.2, height: w * 1.9, ["--card-w" as string]: `${w}px` }}>
              {Array.from({ length: 7 }, (_, i) => (
                <div
                  key={i}
                  style={{ position: "absolute", left: w * 1.1, bottom: 0, transformOrigin: "50% 120%", transform: `rotate(${(i - 3) * 9}deg)` }}
                >
                  <Card code={null} style={{ boxShadow: "0 6px 14px -6px rgba(0,0,0,.7)" }} />
                </div>
              ))}
            </div>
          ))}
          <div style={{ display: "flex", ["--card-w" as string]: "30px" }}>
            {[0, 1].map((i) => (
              <div key={i} style={{ marginLeft: i ? -12 : 0 }}>
                <Card code={null} style={{ transform: `rotateY(180deg) rotate(${i ? 6 : -8}deg)` }} />
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section title="MiniCards">
        <p style={{ color: "var(--text-2)", fontSize: 14, lineHeight: 1.9, maxWidth: 760, margin: 0 }}>
          Mara shows <MiniCard code="As" /> <MiniCard code="Kh" /> <em>Two pair</em>. Board: <MiniCard code="Td" />{" "}
          <MiniCard code="7c" /> <MiniCard code="2h" /> <MiniCard code="Qs" dim /> <MiniCard code="9d" dim />. Old Maid:{" "}
          <MiniCard code="XR" /> <MiniCard code="XB" />
          <br />
          <span style={{ fontSize: 12 }}>
            12px: <MiniCard code="Jc" /> <MiniCard code="8h" /> <MiniCard code="Ad" />
          </span>
        </p>
      </Section>

      <Section title="Avatars" note={`${AVATAR_COUNT} portraits · 52px & 28px`}>
        <style>{`.dp-av28 .avatar { width: 28px; height: 28px; }`}</style>
        <div style={{ display: "grid", gap: 18 }}>
          <div style={{ ...row, gap: 16 }}>
            {Array.from({ length: AVATAR_COUNT }, (_, i) => (
              <Labeled key={i} label={`${i} ${AVATAR_NAMES[i]}`}>
                <Avatar name={AVATAR_NAMES[i]} avatar={i} size="lg" />
              </Labeled>
            ))}
          </div>
          <div className="dp-av28" style={{ ...row, gap: 10 }}>
            {Array.from({ length: AVATAR_COUNT }, (_, i) => (
              <Avatar key={i} name={AVATAR_NAMES[i]} avatar={i} />
            ))}
          </div>
        </div>
      </Section>
    </main>
  );
}
