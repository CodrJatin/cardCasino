/**
 * Dev helper: fill a table with simple bots so you can test alone.
 *   npx tsx scripts/bots.ts <CODE> [count=3] [url=http://127.0.0.1:3011]
 * Bots mostly check/call, sometimes raise, occasionally fold, and chat a little.
 */
import { io } from "socket.io-client";
import type { HoldemView } from "../shared/holdem/types";

const [code, countArg, urlArg] = process.argv.slice(2);
if (!code) {
  console.log("usage: npx tsx scripts/bots.ts <CODE> [count] [url]");
  process.exit(1);
}
const count = Number(countArg) || 3;
const url = urlArg || "http://127.0.0.1:3011";
const NAMES = ["Mira", "Kabir", "Tara", "Ollie", "Sana", "Jonas", "Ines", "Ravi", "Lena"];

for (let i = 0; i < count; i++) {
  const name = NAMES[i % NAMES.length];
  const s = io(url, { transports: ["websocket"] });
  let me = "";
  let acting = "";
  s.on("connect", () => {
    s.emit("room:join", { code, name }, (r: any) => {
      if (!r.ok) return console.log(name, "join failed:", r.error);
      me = r.playerId;
      console.log(`${name} joined ${code}`);
    });
  });
  s.on("game:state", (v: HoldemView) => {
    if (v.status[me] === "busted" && v.settings.allowRebuy) s.emit("game:command", { type: "rebuy" }, () => {});
    const h = v.hand;
    const legal = h?.you?.legal;
    if (!h || h.toActId !== me || !legal) return;
    const key = `${h.handNo}-${h.log.length}`;
    if (acting === key) return;
    acting = key;
    const r = Math.random();
    let action: any;
    if (legal.canRaise && r < 0.18) {
      const to = Math.min(legal.maxRaiseTo, legal.minRaiseTo + Math.floor(Math.random() * 3) * v.settings.bigBlind);
      action = { type: legal.raiseKind, amount: to };
    } else if (!legal.canCheck && r > 0.9) action = { type: "fold" };
    else action = { type: legal.canCheck ? "check" : "call" };
    setTimeout(() => s.emit("game:action", action, (res: any) => !res.ok && console.log(name, res.error)), 700 + Math.random() * 1300);
  });
  s.on("chat:message", (m: any) => {
    if (m.kind === "chat" && m.playerId !== me && /hi|hello|hey/i.test(m.text) && Math.random() < 0.5)
      setTimeout(() => s.emit("chat:send", { text: `hey ${m.name} 👋` }), 1200);
  });
  s.on("room:kicked", () => {
    console.log(name, "was removed");
    s.close();
  });
}
