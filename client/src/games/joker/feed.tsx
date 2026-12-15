import { RANK_WORD, rankOf, type Card as CardCode } from "../../../../shared/cards";
import type { JokerView } from "../../../../shared/joker/types";
import type { RoomView } from "../../../../shared/protocol";
import { MiniCard } from "../../components/Card";
import type { FeedItem } from "../../components/Feed";
import { ordinal } from "./fan";

/** "Queens", "Sixes", "Aces". */
export function rankPlural(c: CardCode) {
  const w = RANK_WORD[rankOf(c)];
  return w === "Six" ? "Sixes" : w + "s";
}

/** Every Joker log entry as a feed line. "You" + matching verb forms for the viewer. */
export function jokerFeed(view: JokerView, room: RoomView, meId: string): FeedItem[] {
  const name = (id: string) => (id === meId ? "You" : room.players.find((p) => p.id === id)?.name ?? "A player who left");
  const obj = (id: string) => (id === meId ? "you" : name(id));
  const me = (id: string) => id === meId;
  const out: FeedItem[] = [];
  for (const e of view.log) {
    const key = `j${view.gameNo}-${e.seq}`;
    switch (e.kind) {
      case "deal":
        out.push({ key, ts: e.ts, tone: "sep", node: `Game #${e.game}` });
        break;
      case "opening-pairs": {
        const n = e.pairs.length;
        out.push({
          key,
          ts: e.ts,
          playerId: e.playerId,
          node: (
            <>
              <b>{name(e.playerId)}</b> {me(e.playerId) ? "throw" : "throws"} away {n} {n === 1 ? "pair" : "pairs"}{" "}
              {e.pairs.map((p) => (
                <MiniCard key={p[0]} code={p[0]} />
              ))}
            </>
          ),
        });
        break;
      }
      case "draw":
        out.push({
          key,
          ts: e.ts,
          playerId: e.playerId,
          node: (
            <>
              <b>{name(e.playerId)}</b> {me(e.playerId) ? "take" : "takes"} a card from <b>{obj(e.fromId)}</b>
              {e.paired && (
                <>
                  {" "}and <em>pair {rankPlural(e.paired[0])}</em> <MiniCard code={e.paired[0]} />
                  <MiniCard code={e.paired[1]} />
                </>
              )}
            </>
          ),
        });
        break;
      case "shuffle":
        out.push({
          key,
          ts: e.ts,
          playerId: e.playerId,
          node: (
            <>
              <b>{name(e.playerId)}</b> {me(e.playerId) ? "shuffle your" : "shuffles their"} hand
            </>
          ),
        });
        break;
      case "timeout":
        out.push({
          key,
          ts: e.ts,
          playerId: e.playerId,
          node: (
            <>
              <b>{name(e.playerId)}</b> ran out of time, so a card was picked at random
            </>
          ),
        });
        break;
      case "safe":
        out.push({
          key,
          ts: e.ts,
          playerId: e.playerId,
          node: (
            <>
              <b>{name(e.playerId)}</b> {me(e.playerId) ? "are" : "is"} out of cards and safe <em>({ordinal(e.place)})</em>
            </>
          ),
        });
        break;
      case "lose":
        out.push({
          key,
          ts: e.ts,
          tone: "big",
          playerId: e.playerId,
          node: (
            <>
              <b>{name(e.playerId)}</b> {me(e.playerId) ? "are" : "is"} left holding the joker <MiniCard code="XR" />
            </>
          ),
        });
        break;
    }
  }
  return out;
}
