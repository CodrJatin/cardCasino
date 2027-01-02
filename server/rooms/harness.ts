/** Shared helpers for tests that talk to a real server over sockets. */
import { afterAll, afterEach, beforeAll, expect } from "vitest";
import { io as ioClient, type Socket } from "socket.io-client";
import type { ChatMessage, ClientToServer, GameId, JoinDecision, JoinResult, Nudge, RoomView, ServerToClient, TableLive, TableView } from "../../shared/protocol";
import type { HoldemView } from "../../shared/holdem/types";
import { createServer, type AppServer } from "../app";
import { DISABLED_VOICE } from "../voice";
import { botTiming } from "./table";

export type Client = Socket<ServerToClient, ClientToServer>;

let app: AppServer;
let url = "";
const clients: Client[] = [];
export const server = () => app;

/** Starts one server for the test file and disconnects clients between tests. */
export function useServer(): void {
  beforeAll(async () => {
    app = createServer({ clientDir: "__none__", voice: DISABLED_VOICE });
    url = `http://127.0.0.1:${await app.listen(0)}`;
  });
  afterEach(() => {
    for (const c of clients.splice(0)) c.disconnect();
  });
  afterAll(() => app.close());
}

export class TestClient {
  room: RoomView | null = null;
  game: HoldemView | null = null;
  /** Which table the last game view was for. */
  gameTable: string | null = null;
  games: HoldemView[] = [];
  chat: ChatMessage[] = [];
  kicked: string | null = null;
  joinResults: JoinDecision[] = [];
  nudges: Nudge[] = [];
  lives: { tableId: string; live: TableLive | null }[] = [];

  constructor(readonly s: Client) {
    s.on("room:state", (r) => (this.room = r));
    s.on("game:state", ({ tableId, view }) => {
      this.game = view as HoldemView;
      this.gameTable = tableId;
      this.games.push(view as HoldemView);
    });
    s.on("table:live", (l) => this.lives.push(l));
    s.on("table:nudge", (n) => this.nudges.push(n));
    s.on("chat:message", (m) => this.chat.push(m));
    s.on("room:kicked", (p) => (this.kicked = p.reason));
    s.on("room:joinResult", (r) => this.joinResults.push(r));
  }
  /** The room's first table. */
  get t(): TableView {
    return this.room?.tables[0] as TableView;
  }
  table(id: string): TableView | undefined {
    return this.room?.tables.find((t) => t.id === id);
  }
  member(id: string) {
    return this.room?.members.find((m) => m.id === id);
  }
}

export async function connect(): Promise<TestClient> {
  const s: Client = ioClient(url, { transports: ["websocket"], forceNew: true, reconnection: false });
  clients.push(s);
  const tc = new TestClient(s);
  await new Promise<void>((resolve, reject) => {
    s.once("connect", () => resolve());
    s.once("connect_error", reject);
  });
  return tc;
}

/** Emit with an ack and resolve with the response. */
export function call<T = any>(s: Client, event: string, ...args: unknown[]): Promise<T> {
  return new Promise((resolve) => (s.emit as any)(event, ...args, resolve));
}

export async function waitFor(cond: () => unknown, ms = 3000, label = "condition"): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

export async function createRoom(name = "Alice", settings: unknown = {}, gameId: GameId = "holdem", device?: string) {
  const c = await connect();
  const res = await call<{ ok: true } & JoinResult>(c.s, "room:create", { name, gameId, settings, device });
  expect(res.ok).toBe(true);
  await waitFor(() => c.room?.code === res.code, 3000, "creator room state");
  return { c, res };
}

export async function joinRoom(code: string, name: string, token?: string, device?: string) {
  const c = await connect();
  const res = await call(c.s, "room:join", { code, name, token, device });
  return { c, res };
}

/** Make a table's bots decide instantly. */
export function fastBots(code: string, tableIndex = 0): void {
  botTiming.minThink = 1;
  const table = [...app.rooms.rooms.get(code)!.tables.values()][tableIndex];
  const brain = table.module.bot!;
  table.module = {
    ...table.module,
    bot: { decide: (v, id, mem) => { const d = brain.decide(v, id, mem); return d && { ...d, thinkMs: 1 }; } },
  };
}
