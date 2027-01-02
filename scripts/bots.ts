/**
 * Dev helper: fill a room with simple people so you can test alone.
 *   npx tsx scripts/bots.ts <CODE> [count=3] [--tables] [--url=http://127.0.0.1:3011]
 * They join like real guests and play badly. With --tables, some of them open
 * a Bluff and a Joker table and one only watches.
 */
import { io } from "socket.io-client";
import type { GameId, RoomView } from "../shared/protocol";

const args = process.argv.slice(2);
const [code, countArg] = args.filter((a) => !a.startsWith("--"));
if (!code) {
  console.log("usage: npx tsx scripts/bots.ts <CODE> [count] [--tables] [--url=...]");
  process.exit(1);
}
const url = args.find((a) => a.startsWith("--url="))?.slice(6) ?? "http://127.0.0.1:3011";
const spread = args.includes("--tables");
const NAMES = ["Mira", "Kabir", "Tara", "Ollie", "Sana", "Jonas", "Ines", "Ravi", "Lena"];

/** The simplest legal-ish move for whichever game this is, or null when it isn't our turn. */
function pick(v: any, me: string): unknown {
  if (v.game === "holdem") {
    const legal = v.hand?.you?.legal;
    if (!legal || v.hand.toActId !== me) return null;
    const r = Math.random();
    if (legal.canRaise && r < 0.18) return { type: legal.raiseKind, amount: Math.min(legal.maxRaiseTo, legal.minRaiseTo + Math.floor(Math.random() * 3) * v.settings.bigBlind) };
    if (!legal.canCheck && r > 0.9) return { type: "fold" };
    return { type: legal.canCheck ? "check" : "call" };
  }
  if (v.phase !== "playing" || v.turnId !== me || !v.you) return null;
  if (v.game === "joker") return { type: "draw", index: 0 };
  return v.you.mustLead ? { type: "play", cards: [v.you.hand[0]], rank: v.you.hand[0][0] } : { type: "pass" };
}

function guest(name: string, plan?: GameId | "watch" | "join"): Promise<void> {
  const s = io(url, { transports: ["websocket"] });
  let me = "";
  let room: RoomView | null = null;
  let acting = "";
  const ask = (event: string, ...a: unknown[]) => new Promise<any>((done) => (s.emit as any)(event, ...a, (r: any) => { if (!r.ok) console.log(name, r.error); done(r); }));
  s.on("room:state", (r: RoomView) => (room = r));
  s.on("game:state", ({ view: v }: any) => {
    if (v.game === "holdem" && v.status[me] === "busted" && v.settings.allowRebuy) void ask("game:command", { type: "rebuy" });
    const move = pick(v, me);
    const key = `${v.hand?.handNo ?? v.gameNo}-${(v.hand?.log ?? v.log)?.length}`;
    if (!move || acting === key) return;
    acting = key;
    setTimeout(() => void ask("game:action", move), 900 + Math.random() * 1500);
  });
  s.on("room:kicked", () => s.close());
  return new Promise((ready) => {
    s.on("connect", async () => {
      const r = await ask("room:join", { code, name });
      if (!r.ok) return ready();
      me = r.playerId;
      console.log(`${name} joined ${code}`);
      if (plan === "watch") await ask("table:stand");
      else if (plan === "join") {
        const t = room?.tables[room.tables.length - 1];
        if (t) await ask("table:sit", { tableId: t.id });
      } else if (plan) {
        await ask("table:create", { gameId: plan });
        await ask("table:addBot", {});
        await ask("table:addBot", {});
        await ask("table:start", {});
      }
      ready();
    });
  });
}

const count = Number(countArg) || 3;
for (let i = 0; i < count; i++) await guest(NAMES[i % NAMES.length]);
if (spread) {
  await guest("Priya", "watch");
  await guest("Arun", "bluff");
  await guest("Noor", "join");
  await guest("Theo", "joker");
}
