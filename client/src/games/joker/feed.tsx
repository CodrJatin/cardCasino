import { RANK_WORD, rankOf, type Card as CardCode } from "../../../../shared/cards";
import type { JokerView } from "../../../../shared/joker/types";
import type { TableView } from "../../../../shared/protocol";
import { MiniCard } from "../../components/Card";
import type { FeedItem } from "../../components/Feed";

/** "Queens", "Sixes", "Aces". */
export function rankPlural(c: CardCode) {
  const w = RANK_WORD[rankOf(c)];
  return w === "Six" ? "Sixes" : w + "s";
}

/**
 * Table feed for Joker: only the end-of-game result (who was left holding the joker, plus the
 * order everyone else went safe). Per-move lines are left out so the feed stays mostly chat.
 */
export function jokerFeed(view: JokerView, table: TableView, meId: string): FeedItem[] {
  const name = (id: string) => (id === meId ? "You" : table.players.find((p) => p.id === id)?.name ?? "A player who left");
  const out: FeedItem[] = [];
  const safe: string[] = [];
  for (const e of view.log) {
    if (e.kind === "safe") safe.push(e.playerId);
    if (e.kind !== "lose") continue;
    out.push({
      key: `j${view.gameNo}-${e.seq}`,
      ts: e.ts,
      tone: "big",
      playerId: e.playerId,
      node: (
        <>
          <b>{name(e.playerId)}</b> {e.playerId === meId ? "lose" : "lost"} holding the joker <MiniCard code="XR" />
          {safe.length > 0 && <> · safe: {safe.map(name).join(", ")}</>}
        </>
      ),
    });
  }
  return out;
}
