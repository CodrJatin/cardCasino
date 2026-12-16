import type { ReactNode } from "react";
import type { BluffLog, BluffView } from "../../../../shared/bluff/types";
import type { FeedItem } from "../../components/Feed";

/**
 * Turn the game log into feed lines. Items are cached by key so earlier games stay in the
 * feed after a new deal (the server only sends the current game's log).
 */
export function bluffFeed(view: BluffView, meId: string, nameOf: (id: string) => string, cache: Map<string, FeedItem>): FeedItem[] {
  const who = (id: string): ReactNode => (id === meId ? <b>You</b> : <b>{nameOf(id)}</b>);
  const v = (id: string, you: string, they: string) => (id === meId ? you : they);

  // Only the result goes to the chat: who emptied their hand, and how many cards everyone else was stuck with.
  const line = (e: BluffLog): Omit<FeedItem, "key" | "ts"> | null => {
    if (e.kind !== "win") return null;
    const rest = view.players
      .filter((p) => !p.waiting && p.id !== e.playerId)
      .sort((a, b) => a.count - b.count)
      .map((p) => `${p.id === meId ? "you" : nameOf(p.id)} ${p.count}`)
      .join(" · ");
    return {
      tone: "big",
      playerId: e.playerId,
      node: (
        <>
          {who(e.playerId)} {v(e.playerId, "win", "wins")} game #{view.gameNo} <em>{v(e.playerId, "your hand is empty", "hand empty")}</em>
          {rest && <span className="note">Cards left: {rest}</span>}
        </>
      ),
    };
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
