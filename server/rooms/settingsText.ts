/** Plain-language summary of what a host changed, for the chat. */
import type { GameId } from "../../shared/protocol";

const fmtNum = (n: number) => n.toLocaleString("en-US");
const fmtSec = (s: number) => (s > 0 ? `${s}s` : "No limit");
const fmtAuto = (s: number) => (s > 0 ? `Auto (${s}s)` : "Manual");
const fmtDecks = (d: number) => (d === 0 ? "Auto" : d === 1 ? "1 deck" : "2 decks");

export function describeSettingsDiff(
  gameId: GameId,
  prevName: string,
  prevRaw: unknown,
  nextName: string,
  nextRaw: unknown,
): string[] {
  const changes: string[] = [];
  if (prevName !== nextName) changes.push(`Table name → "${nextName}"`);
  const p = (prevRaw ?? {}) as Record<string, number | boolean>;
  const n = (nextRaw ?? {}) as Record<string, number | boolean>;
  if (gameId === "holdem") {
    if (p.startingStack !== n.startingStack) changes.push(`Starting chips ${fmtNum(p.startingStack as number)} → ${fmtNum(n.startingStack as number)}`);
    if (p.smallBlind !== n.smallBlind || p.bigBlind !== n.bigBlind) changes.push(`Blinds ${p.smallBlind}/${p.bigBlind} → ${n.smallBlind}/${n.bigBlind}`);
    if (p.turnSeconds !== n.turnSeconds) changes.push(`Time to act ${fmtSec(p.turnSeconds as number)} → ${fmtSec(n.turnSeconds as number)}`);
    if (p.autoDealSeconds !== n.autoDealSeconds) changes.push(`Next hand ${fmtAuto(p.autoDealSeconds as number)} → ${fmtAuto(n.autoDealSeconds as number)}`);
    if (p.allowRebuy !== n.allowRebuy) changes.push(`Rebuys ${n.allowRebuy ? "on" : "off"}`);
    if (p.beginnerHelp !== n.beginnerHelp) changes.push(`Hand names ${n.beginnerHelp ? "shown" : "hidden"}`);
  } else if (gameId === "bluff") {
    if (p.decks !== n.decks) changes.push(`Decks ${fmtDecks(p.decks as number)} → ${fmtDecks(n.decks as number)}`);
    if (p.turnSeconds !== n.turnSeconds) changes.push(`Time to act ${fmtSec(p.turnSeconds as number)} → ${fmtSec(n.turnSeconds as number)}`);
    if (p.autoDealSeconds !== n.autoDealSeconds) changes.push(`Next game ${fmtAuto(p.autoDealSeconds as number)} → ${fmtAuto(n.autoDealSeconds as number)}`);
  } else if (gameId === "joker") {
    if (p.turnSeconds !== n.turnSeconds) changes.push(`Time to pick ${fmtSec(p.turnSeconds as number)} → ${fmtSec(n.turnSeconds as number)}`);
    if (p.autoDealSeconds !== n.autoDealSeconds) changes.push(`Next game ${fmtAuto(p.autoDealSeconds as number)} → ${fmtAuto(n.autoDealSeconds as number)}`);
  }
  return changes;
}
