import { describe, expect, it } from "vitest";
import type { BluffView } from "../../shared/bluff/types";
import type { JokerView } from "../../shared/joker/types";
import { timing } from "../games/holdem/module";
import { turnTiming } from "../games/turnGame";
import { call, createRoom, fastBots, joinRoom, useServer, waitFor } from "./harness";

useServer();

describe("turn games with bots", () => {
  it("plays Bluff to a winner, then the host deals again", async () => {
    turnTiming.dealing = 10;
    const { c: host, res } = await createRoom("Ann", { turnSeconds: 0 });
    await call(host.s, "table:settings", { settings: { turnSeconds: 0, maxPlayers: 6 } });
    // createRoom makes a Hold'em table; make a Bluff one directly instead.
    host.s.emit("room:leave");
    const made = await call<any>(host.s, "room:create", { name: "Ann", gameId: "bluff", settings: { turnSeconds: 0 } });
    expect(made.ok).toBe(true);
    fastBots(made.code);
    for (let i = 0; i < 3; i++) expect((await call(host.s, "table:addBot", {})).ok).toBe(true);
    host.s.on("game:state", ({ view: raw }) => {
      const v = raw as BluffView;
      if (v.phase !== "playing" || v.turnId !== made.playerId || !v.you) return;
      const a = v.you.mustLead ? { type: "play", cards: [v.you.hand[0]], rank: v.you.hand[0][0] } : { type: "pass" };
      host.s.emit("game:action", a, () => {});
    });
    expect((await call(host.s, "table:start", {})).ok).toBe(true);
    await waitFor(() => (host.game as any)?.phase === "over", 20000, "bluff game over");
    const v = host.game as unknown as BluffView;
    expect(v.winnerId).not.toBeNull();
    expect(v.canDeal).toBe(true);
    // Settings changed between games apply to the next deal.
    expect((await call(host.s, "table:settings", { settings: { decks: 2, turnSeconds: 0, maxPlayers: 8 } })).ok).toBe(true);
    expect((await call(host.s, "game:command", { type: "deal" })).ok).toBe(true);
    await waitFor(() => (host.game as any)?.gameNo === 2);
    expect((host.game as unknown as BluffView).decks).toBe(2);
    void res;
  }, 30000);

  it("lets the host switch games between rounds, but not mid-round", async () => {
    turnTiming.dealing = 10;
    const { c: host } = await createRoom("Ann");
    host.s.emit("room:leave");
    const made = await call<any>(host.s, "room:create", { name: "Ann", gameId: "joker", settings: { turnSeconds: 0 } });
    fastBots(made.code);
    for (let i = 0; i < 2; i++) expect((await call(host.s, "table:addBot", {})).ok).toBe(true);
    // In the lobby a switch just changes the game.
    expect((await call(host.s, "table:switchGame", { gameId: "bluff" })).ok).toBe(true);
    await waitFor(() => host.t?.gameId === "bluff");
    expect((await call(host.s, "table:switchGame", { gameId: "joker" })).ok).toBe(true);
    await waitFor(() => host.t?.gameId === "joker");
    fastBots(made.code); // the switch brought back the real (human-paced) module
    host.s.on("game:state", ({ view: raw }) => {
      const v = raw as JokerView;
      if (v.game === "joker" && v.phase === "playing" && v.you?.canDraw) host.s.emit("game:action", { type: "draw", index: 0 }, () => {});
    });
    expect((await call(host.s, "table:start", {})).ok).toBe(true);
    await waitFor(() => (host.game as any)?.phase === "playing");
    const refused = await call<any>(host.s, "table:switchGame", { gameId: "holdem" });
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/round/);
    await waitFor(() => (host.game as any)?.phase === "over", 20000, "joker game over");
    expect((await call(host.s, "table:switchGame", { gameId: "holdem" })).ok).toBe(true);
    await waitFor(() => host.t?.gameId === "holdem" && (host.game as any)?.game === "holdem");
    expect(host.t?.status).toBe("playing");
    expect(host.t?.players.length).toBe(3);
  }, 30000);

  it("announces settings changes in chat and skips unchanged saves", async () => {
    const { c: host, res } = await createRoom("Alice", { bigBlind: 20, smallBlind: 10, autoDealSeconds: 10 });
    expect((await call(host.s, "table:settings", { settings: { bigBlind: 50, smallBlind: 25, autoDealSeconds: 5 } })).ok).toBe(true);
    await waitFor(() => host.chat.some((m) => m.kind === "system" && m.showInChat && m.text.includes("Blinds 10/20 → 25/50")));
    const msg = host.chat.find((m) => m.showInChat)!;
    expect(msg.text).toContain("Next hand Auto (10s) → Auto (5s)");
    const before = host.chat.filter((m) => m.showInChat).length;
    expect((await call(host.s, "table:settings", { settings: { bigBlind: 50, smallBlind: 25, autoDealSeconds: 5 } })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(host.chat.filter((m) => m.showInChat).length).toBe(before);
    void res;
  });

  it("lets the host dynamically adjust chips for everyone and per player between hands", async () => {
    const prevFirstHand = timing.firstHand;
    timing.firstHand = 10_000;
    try {
      const { c: host, res } = await createRoom("Alice", { startingStack: 1000, autoDealSeconds: 0 });
      const { c: bob, res: bres } = await joinRoom(res.code, "Bob");
      expect((await call(host.s, "table:start", {})).ok).toBe(true);
      await waitFor(() => host.game !== null && bob.game !== null);

      // Non-host cannot adjust chips.
      expect((await call(bob.s, "game:command", { type: "adjust-chips", target: "all", mode: "add", amount: 500 })).ok).toBe(false);

      // Add 2,000 to everyone.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: "all", mode: "add", amount: 2000 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[res.playerId] === 3000 && host.game!.stacks[bres.playerId] === 3000);
      await waitFor(() => host.chat.some((m) => m.showInChat && m.text === "Alice gave 2,000 chips to everyone."));

      // Deduct 500 from Bob.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: bres.playerId, mode: "deduct", amount: 500 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[bres.playerId] === 2500);

      // Over-deduct Bob -> clamped to 0 and marked busted.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: bres.playerId, mode: "deduct", amount: 9000 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[bres.playerId] === 0 && host.game!.status[bres.playerId] === "busted");

      // Set Bob back to 1,500 -> restored from busted.
      expect((await call(host.s, "game:command", { type: "adjust-chips", target: bres.playerId, mode: "set", amount: 1500 })).ok).toBe(true);
      await waitFor(() => host.game!.stacks[bres.playerId] === 1500 && host.game!.status[bres.playerId] === "waiting");
    } finally {
      timing.firstHand = prevFirstHand;
    }
  });
});
