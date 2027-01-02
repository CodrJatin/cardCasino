import { useEffect, useState } from "react";
import type { GameId } from "../../../shared/protocol";
import { seatPoint } from "../lib/geometry";
import { useMedia } from "../lib/hooks";
import { Avatar } from "./Avatar";
import { MiniCard } from "./Card";

/** A made-up evening that shows what a room is for: people move between tables, seats and chips wait for them. */
const PEOPLE = ["Maya", "Dev", "Sam", "Zoya", "Leo", "Nina", "Omar", "Tara"];
const TABLES: { gameId: GameId; box: [x: number, y: number, w: number, h: number] }[] = [
  { gameId: "holdem", box: [3, 4, 94, 50] },
  { gameId: "bluff", box: [2, 64, 45, 30] },
  { gameId: "joker", box: [53, 64, 45, 30] },
];
/** Per scene: which table each person sits at, and what just happened. */
const SCENES: { at: number[]; say: string; pot: string; cards: string[]; hot: number }[] = [
  { at: [0, 0, 0, 0, 0, 0, 2, 2], say: "Six friends play Hold'em. Two prefer Joker.", pot: "Pot 240", cards: ["Kh", "9c", "4d"], hot: 1 },
  { at: [0, 0, 1, 0, 0, 0, 2, 2], say: "Sam runs out of chips and opens a Bluff table.", pot: "Pot 620", cards: ["Kh", "9c", "4d", "9s"], hot: 4 },
  { at: [0, 0, 1, 0, 1, 1, 2, 2], say: "Leo and Nina join in. Everyone's still on one call.", pot: "Pot 180", cards: ["7d", "Jc", "As"], hot: 0 },
  { at: [0, 0, 0, 0, 0, 0, 2, 2], say: "Chips get reset and their seats are waiting.", pot: "New game", cards: [], hot: 2 },
];

export function RoomDemo() {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const [i, setI] = useState(still ? 2 : 0);
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => !document.hidden && setI((n) => (n + 1) % SCENES.length), 4200);
    return () => clearInterval(t);
  }, [still]);
  const scene = SCENES[i];

  const place = (person: number) => {
    const t = scene.at[person];
    const mates = scene.at.flatMap((x, p) => (x === t ? [p] : []));
    const p = seatPoint(mates.indexOf(person), Math.max(2, mates.length), "seat", false);
    const [x, y, w, h] = TABLES[t].box;
    return { left: `${x + (p.x / 100) * w}%`, top: `${y + (p.y / 100) * h}%` };
  };
  return (
    <figure className="demo">
      <div className="demo-room" role="img" aria-label="A room with three card tables. People move between them during the evening.">
        {TABLES.map((t, n) => {
          const [x, y, w, h] = t.box;
          return (
            <div key={t.gameId} className="demo-table" data-game={t.gameId} style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}>
              <div className={"mini-felt" + (scene.at.includes(n) ? "" : " is-empty")}>
                {n === 0 ? (
                  <>
                    <span className="mini-cards">{scene.cards.map((c) => <MiniCard key={c} code={c} />)}</span>
                    <b>{scene.pot}</b>
                  </>
                ) : (
                  <b>{scene.at.includes(n) ? (n === 1 ? "Bluff" : "Joker") : "Empty"}</b>
                )}
              </div>
            </div>
          );
        })}
        {PEOPLE.map((name, p) => (
          <span key={name} className={"mini-seat" + (scene.hot === p ? " is-turn" : "")} style={place(p)}>
            <Avatar name={name} avatar={p * 2 + 1} />
          </span>
        ))}
      </div>
      <figcaption key={i}>{scene.say}</figcaption>
    </figure>
  );
}
