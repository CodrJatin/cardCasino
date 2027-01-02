import { describe, expect, it } from "vitest";
import type { JokerView } from "../../shared/joker/types";
import { turnTiming } from "../games/turnGame";
import { call, createRoom, fastBots, useServer, waitFor } from "./harness";

useServer();

describe("joker with bots", () => {
  it("plays Joker until someone is left with the joker", async () => {
    turnTiming.dealing = 10;
    const { c: host } = await createRoom("Ann");
    host.s.emit("room:leave");
    const made = await call<any>(host.s, "room:create", { name: "Ann", gameId: "joker", settings: { turnSeconds: 0 } });
    expect(made.ok).toBe(true);
    fastBots(made.code);
    for (let i = 0; i < 4; i++) expect((await call(host.s, "table:addBot", {})).ok).toBe(true);
    host.s.on("game:state", ({ view: raw }) => {
      const v = raw as JokerView;
      if (v.phase === "playing" && v.you?.canDraw) host.s.emit("game:action", { type: "draw", index: 0 }, () => {});
    });
    expect((await call(host.s, "table:start", {})).ok).toBe(true);
    await waitFor(() => (host.game as any)?.phase === "over", 20000, "joker game over");
    const v = host.game as unknown as JokerView;
    expect(v.players.filter((p) => p.count > 0).length).toBeLessThanOrEqual(1);
    // Hidden cards never leak: the host only ever sees its own hand.
    expect(JSON.stringify(v.players)).not.toMatch(/hand/);
  }, 30000);
});
