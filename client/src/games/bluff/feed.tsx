import type { ReactNode } from "react";
import type { BluffLog, BluffView } from "../../../../shared/bluff/types";
import { MiniCard } from "../../components/Card";
import type { FeedItem } from "../../components/Feed";
import { asClaim, cardsWord, countOf } from "./format";

/**
 * Turn the game log into feed lines. Items are cached by key so earlier games stay in the
 * feed after a new deal (the server only sends the current game's log).
 */
export function bluffFeed(view: BluffView, meId: string, nameOf: (id: string) => string, cache: Map<string, FeedItem>): FeedItem[] {
  const who = (id: string): ReactNode => (id === meId ? <b>You</b> : <b>{nameOf(id)}</b>);
  const obj = (id: string): ReactNode => (id === meId ? "you" : <b>{nameOf(id)}</b>);
  const v = (id: string, you: string, they: string) => (id === meId ? you : they);

  const line = (e: BluffLog): Omit<FeedItem, "key" | "ts"> | null => {
    switch (e.kind) {
      case "deal":
        return { tone: "sep", node: <>Game #{e.game}{e.decks > 1 ? ` · ${e.decks} decks` : ""}</> };
      case "lead":
        return { playerId: e.playerId, node: <>{who(e.playerId)} {v(e.playerId, "start", "starts")} with {e.count} <em>{asClaim(e.count, e.rank)}</em></> };
      case "play":
        return { playerId: e.playerId, node: <>{who(e.playerId)} {v(e.playerId, "play", "plays")} {e.count} <em>{asClaim(e.count, e.rank)}</em></> };
      case "pass":
        return { playerId: e.playerId, node: <>{who(e.playerId)} {v(e.playerId, "pass", "passes")}</> };
      case "call":
        return { tone: "big", playerId: e.playerId, node: <>{who(e.playerId)} {v(e.playerId, "call", "calls")} bluff on {obj(e.targetId)}</> };
      case "reveal":
        return {
          tone: "big",
          playerId: e.playerId,
          node: (
            <span className={"bf-feed-reveal " + (e.truthful ? "true" : "lie")}>
              {e.cards.map((c, i) => <MiniCard key={i} code={c} />)} <span className="claimed">claimed {countOf(e.cards.length, e.rank)}</span>{" "}
              <strong>{e.truthful ? "True" : "Lie!"}</strong>
            </span>
          ),
        };
      case "pickup":
        return { playerId: e.playerId, node: <>{who(e.playerId)} {v(e.playerId, "pick", "picks")} up {cardsWord(e.count)}</> };
      case "burn":
        return {
          node: (
            <>
              Everyone passed — {cardsWord(e.count)} set aside. {who(e.leaderId)} {v(e.leaderId, "start", "starts")} the next round
            </>
          ),
        };
      case "timeout":
        return { playerId: e.playerId, node: <>{who(e.playerId)} ran out of time</> };
      case "win":
        return { tone: "big", playerId: e.playerId, node: e.playerId === meId ? <><b>You win</b> game #{view.gameNo}!</> : <>{who(e.playerId)} wins game #{view.gameNo}</> };
    }
  };

  // The deal's timestamp tells games apart if numbering restarts (host ended and restarted play).
  const stamp = view.log[0]?.ts ?? 0;
  for (const e of view.log) {
    const key = `b${view.gameNo}-${stamp}-${e.seq}`;
    if (cache.has(key)) continue;
    const l = line(e);
    if (l) cache.set(key, { key, ts: e.ts, ...l });
  }
  // Keep the cache bounded (Feed shows the last 160 rows anyway).
  if (cache.size > 240) {
    const drop = cache.size - 240;
    let i = 0;
    for (const k of cache.keys()) {
      if (i++ >= drop) break;
      cache.delete(k);
    }
  }
  return [...cache.values()];
}
