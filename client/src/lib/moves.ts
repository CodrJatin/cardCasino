/** Getting around a room: sitting, watching, opening tables, leaving. Each asks first when you'd lose something. */
import { flushSync } from "react-dom";
import { gameInfo } from "../../../shared/games";
import type { GameId, TableView } from "../../../shared/protocol";
import { navigate } from "./router";
import { actions, clearNudge, getState, leaveRoom } from "./store";
import { askConfirm, closeModal, toast } from "./ui";

const fail = (e: unknown) => toast((e as Error).message);

/** Tables grow out of the floor and shrink back into it, where the browser can do that. */
async function glide(go: () => Promise<unknown>): Promise<void> {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } };
  const run = async () => {
    await go().catch(fail);
    flushSync(() => {});
  };
  if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return run();
  await doc.startViewTransition(run).finished.catch(() => {});
}

function mySeat(): TableView | undefined {
  const { room, me } = getState();
  return room?.tables.find((t) => t.players.some((p) => p.id === me?.playerId));
}

/** What happens to your place at a running table when you get up. */
export function seatCost(t: TableView): string {
  return t.gameId === "holdem"
    ? `If you're in a hand you'll fold it. Your remaining chips at ${t.tableName} are kept for you.`
    : `Your cards leave the game at ${t.tableName}. You can rejoin for the next one.`;
}

async function mayGetUp(to: string): Promise<boolean> {
  const seat = mySeat();
  if (!seat || seat.status !== "playing") return true;
  return askConfirm({ title: `Leave ${seat.tableName}?`, body: seatCost(seat), confirmLabel: to, cancelLabel: "Stay" });
}

export const look = (tableId: string | null) => glide(() => actions.look(tableId));

export async function sitAt(t: TableView): Promise<void> {
  if (mySeat()?.id !== t.id && !(await mayGetUp(`Move to ${t.tableName}`))) return;
  clearNudge();
  await glide(() => actions.sit(t.id));
}

export async function openTable(gameId: GameId): Promise<void> {
  closeModal();
  if (!(await mayGetUp(`Open a ${gameInfo(gameId).name} table`))) return;
  await glide(() => actions.openTable(gameId));
}

export async function standUp(): Promise<void> {
  const seat = mySeat();
  if (!seat) return;
  if (seat.status === "playing" && !(await askConfirm({ title: "Stand up?", body: `${seatCost(seat)} You'll stay here and watch.`, confirmLabel: "Stand up", cancelLabel: "Keep playing" }))) return;
  await actions.stand().catch(fail);
}

export async function closeTable(t: TableView): Promise<void> {
  const people = t.players.filter((p) => !p.bot).length;
  const body = t.status === "playing" || t.kept.length ? "The game ends and chips at this table are gone." : people > 1 ? "Everyone sitting here goes back to the room." : undefined;
  if (await askConfirm({ title: `Close ${t.tableName}?`, body, confirmLabel: "Close table", danger: true })) await actions.closeTable(t.id).catch(fail);
}

export async function quitRoom(): Promise<void> {
  const seat = mySeat();
  const body = ["You'll leave the voice channel too.", seat?.status === "playing" ? seatCost(seat) : "You can come back with the same link."].join(" ");
  if (!(await askConfirm({ title: "Leave the room?", body, confirmLabel: "Leave room", cancelLabel: "Stay", danger: true }))) return;
  leaveRoom();
  navigate("/");
}
