import { describe, expect, it, vi } from "vitest";
import { io as ioClient } from "socket.io-client";
import type { ChatMessage, JoinResult, RoomView } from "../../shared/protocol";
import { createServer } from "../app";
import { createVoiceService, type VoiceService } from "../voice";
import { call, connect, createRoom, server, useServer, waitFor, type Client } from "./harness";

useServer();

describe("voice:token", () => {
  it("reports voiceEnabled false and rejects requests when voice is disabled", async () => {
    const { c: host } = await createRoom("Alice");
    expect(host.room!.voiceEnabled).toBe(false);
    expect(await call(host.s, "voice:token")).toEqual({ ok: false, error: "Voice chat isn't enabled on this server." });
  });

  it("issues scoped JWTs, handles omitted payloads, ignores spoofed fields, and rate limits", async () => {
    const voice = createVoiceService({
      url: "wss://example.livekit.cloud",
      hostUrl: "https://example.livekit.cloud",
      apiKey: "test-key",
      apiSecret: "test-secret-that-is-at-least-32-chars",
      ttlSeconds: 300,
    });
    const voiceServer = createServer({ clientDir: "__none__", voice });
    const port = await voiceServer.listen(0);
    const voiceUrl = `http://127.0.0.1:${port}`;
    const localClients: Client[] = [];

    const connectVoice = async () => {
      const s: Client = ioClient(voiceUrl, { transports: ["websocket"], forceNew: true, reconnection: false });
      localClients.push(s);
      let room: RoomView | null = null;
      s.on("room:state", (r) => (room = r));
      await new Promise<void>((resolve, reject) => {
        s.once("connect", () => resolve());
        s.once("connect_error", reject);
      });
      return { s, getRoom: () => room };
    };

    try {
      const unseated = await connectVoice();
      expect(await call(unseated.s, "voice:token")).toEqual({ ok: false, error: "You're not in a room." });

      const host = await connectVoice();
      const created = await call<{ ok: true } & JoinResult>(host.s, "room:create", {
        name: "Alice",
        gameId: "holdem",
        settings: {},
      });
      expect(created.ok).toBe(true);
      await waitFor(() => host.getRoom()?.code === created.code);
      expect(host.getRoom()!.voiceEnabled).toBe(true);

      const room = voiceServer.rooms.rooms.get(created.code)!;

      // Omitted payload (ack as first arg) works and ignores any client-supplied identity.
      const res1 = await call(host.s, "voice:token");
      expect(res1.ok).toBe(true);
      expect(res1.url).toBe("wss://example.livekit.cloud");
      expect(res1.expiresIn).toBe(300);
      const p1 = JSON.parse(Buffer.from(res1.token.split(".")[1], "base64url").toString("utf8"));
      expect(p1.sub).toBe(created.playerId);
      expect(p1.name).toBe("Alice");
      expect(p1.video.room).toBe(room.voiceRoomId);
      expect(p1.video.room).not.toBe(created.code);
      expect(p1.video.canPublish).toBe(true);
      expect(p1.video.canPublishSources).toEqual(["microphone"]);

      // Immediate second request from same seat is rate limited.
      expect(await call(host.s, "voice:token", { listenOnly: true })).toEqual({
        ok: false,
        error: "Please wait a moment before rejoining voice.",
      });

      // Another seated player can request listen-only with spoofed fields ignored.
      const bob = await connectVoice();
      const bJoined = await call<{ ok: true } & JoinResult>(bob.s, "room:join", { code: created.code, name: "Bob" });
      expect(bJoined.ok).toBe(true);
      const res2 = await call(bob.s, "voice:token", {
        listenOnly: true,
        roomCode: "ZZZZZZ",
        playerId: created.playerId,
        name: "Alice",
      });
      expect(res2.ok).toBe(true);
      const p2 = JSON.parse(Buffer.from(res2.token.split(".")[1], "base64url").toString("utf8"));
      expect(p2.sub).toBe(bJoined.playerId);
      expect(p2.name).toBe("Bob");
      expect(p2.video.room).toBe(room.voiceRoomId);
      expect(p2.video.canPublish).toBe(false);
      expect(p2.video.canPublishSources).toEqual([]);
    } finally {
      for (const s of localClients) s.disconnect();
      await voiceServer.close();
    }
  });

  it("revokes participants on leave, kick, ban, timeout, and closes room on delete without breaking room actions", async () => {
    const kickParticipant = vi.fn<VoiceService["kickParticipant"]>(async () => {});
    const closeRoom = vi.fn<VoiceService["closeRoom"]>(async () => {});
    const mockVoice: VoiceService = {
      enabled: true,
      issueToken: async ({ voiceRoomId, playerId }) => ({
        url: "wss://example.livekit.cloud",
        token: `${voiceRoomId}:${playerId}`,
        expiresIn: 300,
      }),
      muteParticipant: async () => true,
      kickParticipant,
      closeRoom,
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const revServer = createServer({ clientDir: "__none__", voice: mockVoice, roomTiming: { lobbyGraceMs: 40 } });
    const port = await revServer.listen(0);
    const revUrl = `http://127.0.0.1:${port}`;
    const localClients: Client[] = [];

    const connectRev = async () => {
      const s: Client = ioClient(revUrl, { transports: ["websocket"], forceNew: true, reconnection: false });
      localClients.push(s);
      let room: RoomView | null = null;
      s.on("room:state", (r) => (room = r));
      await new Promise<void>((resolve, reject) => {
        s.once("connect", () => resolve());
        s.once("connect_error", reject);
      });
      return { s, getRoom: () => room };
    };

    try {
      const host = await connectRev();
      const created = await call<{ ok: true } & JoinResult>(host.s, "room:create", {
        name: "Alice",
        gameId: "holdem",
        settings: {},
      });
      expect(created.ok).toBe(true);
      await waitFor(() => host.getRoom()?.code === created.code);
      const voiceRoomId = revServer.rooms.rooms.get(created.code)!.voiceRoomId;

      // Add and kick a bot -> kickParticipant must NOT be called for bots.
      expect((await call(host.s, "table:addBot", {})).ok).toBe(true);
      const seated = () => host.getRoom()!.tables[0].players;
      await waitFor(() => seated().length === 2);
      expect((await call(host.s, "table:remove", { playerId: seated().find((p) => p.bot)!.id })).ok).toBe(true);
      await waitFor(() => seated().length === 1);
      expect(kickParticipant).not.toHaveBeenCalled();

      // Leave -> kickParticipant called.
      const bob = await connectRev();
      const bJoined = await call<{ ok: true } & JoinResult>(bob.s, "room:join", { code: created.code, name: "Bob" });
      await waitFor(() => host.getRoom()!.members.length === 2);
      bob.s.emit("room:leave");
      await waitFor(() => host.getRoom()!.members.length === 1);
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, bJoined.playerId);

      // Kick -> kickParticipant called even if revocation rejects.
      kickParticipant.mockRejectedValueOnce(new Error("livekit down"));
      const cara = await connectRev();
      const cJoined = await call<{ ok: true } & JoinResult>(cara.s, "room:join", { code: created.code, name: "Cara" });
      await waitFor(() => host.getRoom()!.members.length === 2);
      expect((await call(host.s, "room:kick", { playerId: cJoined.playerId })).ok).toBe(true);
      await waitFor(() => host.getRoom()!.members.length === 1);
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, cJoined.playerId);
      expect((await call(cara.s, "voice:token")).ok).toBe(false);

      // Ban -> kickParticipant called, and banned player cannot rejoin or mint tokens.
      const dan = await connectRev();
      const dJoined = await call<{ ok: true } & JoinResult>(dan.s, "room:join", {
        code: created.code,
        name: "Dan",
        device: "device-dan-9876",
      });
      await waitFor(() => host.getRoom()!.members.length === 2);
      expect((await call(host.s, "room:kick", { playerId: dJoined.playerId, ban: true })).ok).toBe(true);
      await waitFor(() => host.getRoom()!.members.length === 1);
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, dJoined.playerId);
      expect((await call(dan.s, "room:join", { code: created.code, name: "Dan", token: dJoined.token })).ok).toBe(false);
      expect((await call(dan.s, "voice:token")).ok).toBe(false);

      // Disconnect timeout -> kickParticipant called.
      const eve = await connectRev();
      const eJoined = await call<{ ok: true } & JoinResult>(eve.s, "room:join", { code: created.code, name: "Eve" });
      await waitFor(() => host.getRoom()!.members.length === 2);
      eve.s.disconnect();
      await waitFor(() => host.getRoom()!.members.length === 1, 2000, "timeout removal");
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, eJoined.playerId);

      // Last human player leaves -> room deleted and closeRoom called even if closeRoom rejects.
      closeRoom.mockRejectedValueOnce(new Error("livekit down"));
      host.s.emit("room:leave");
      await waitFor(() => !revServer.rooms.rooms.has(created.code));
      expect(kickParticipant).toHaveBeenCalledWith(voiceRoomId, created.playerId);
      expect(closeRoom).toHaveBeenCalledWith(voiceRoomId);
    } finally {
      for (const s of localClients) s.disconnect();
      await revServer.close();
      warn.mockRestore();
    }
  });

  it("allows only the host to mute another player in voice and announces it in chat", async () => {
    const muteParticipant = vi.fn<VoiceService["muteParticipant"]>(async () => true);
    const mockVoice: VoiceService = {
      enabled: true,
      issueToken: async ({ voiceRoomId, playerId }) => ({
        url: "wss://example.livekit.cloud",
        token: `${voiceRoomId}:${playerId}`,
        expiresIn: 300,
      }),
      muteParticipant,
      kickParticipant: async () => {},
      closeRoom: async () => {},
    };
    const modServer = createServer({ clientDir: "__none__", voice: mockVoice });
    const port = await modServer.listen(0);
    const modUrl = `http://127.0.0.1:${port}`;
    const localClients: Client[] = [];

    const connectMod = async () => {
      const s: Client = ioClient(modUrl, { transports: ["websocket"], forceNew: true, reconnection: false });
      localClients.push(s);
      const chat: ChatMessage[] = [];
      let room: RoomView | null = null;
      s.on("room:state", (r) => (room = r));
      s.on("chat:message", (m) => chat.push(m));
      await new Promise<void>((resolve, reject) => {
        s.once("connect", () => resolve());
        s.once("connect_error", reject);
      });
      return { s, chat, getRoom: () => room };
    };

    try {
      const host = await connectMod();
      const created = await call<{ ok: true } & JoinResult>(host.s, "room:create", {
        name: "Alice",
        gameId: "holdem",
        settings: {},
      });
      await waitFor(() => host.getRoom()?.code === created.code);
      const voiceRoomId = modServer.rooms.rooms.get(created.code)!.voiceRoomId;

      const bob = await connectMod();
      const bJoined = await call<{ ok: true } & JoinResult>(bob.s, "room:join", { code: created.code, name: "Bob" });
      await waitFor(() => host.getRoom()!.members.length === 2);

      // Non-host rejected.
      expect(await call(bob.s, "voice:mute", { playerId: created.playerId })).toEqual({
        ok: false,
        error: "Only the host can do that.",
      });
      // Host cannot mute self.
      expect(await call(host.s, "voice:mute", { playerId: created.playerId })).toEqual({
        ok: false,
        error: "Use the mute button to mute yourself.",
      });
      // Host mutes Bob -> calls LiveKit service and announces in chat.
      expect((await call(host.s, "voice:mute", { playerId: bJoined.playerId })).ok).toBe(true);
      expect(muteParticipant).toHaveBeenCalledWith(voiceRoomId, bJoined.playerId);
      await waitFor(() => host.chat.some((m) => m.showInChat && m.text === "Alice muted Bob in voice."));

      // Already muted / offline -> friendly error.
      muteParticipant.mockResolvedValueOnce(false);
      expect(await call(host.s, "voice:mute", { playerId: bJoined.playerId })).toEqual({
        ok: false,
        error: "Bob isn't unmuted in voice.",
      });
    } finally {
      for (const s of localClients) s.disconnect();
      await modServer.close();
    }
  });
});
