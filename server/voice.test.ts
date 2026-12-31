import { afterEach, describe, expect, it, vi } from "vitest";
import { TrackSource } from "livekit-server-sdk";
import { RoomManager } from "./rooms";
import {
  createVoiceService,
  createVoiceServiceFromEnv,
  DISABLED_VOICE,
  loadVoiceConfig,
  parseVoiceTtlSeconds,
  toRoomServiceHostUrl,
  validateLiveKitUrl,
  type VoiceConfig,
} from "./voice";

function decodeJwtPayload(jwt: string): Record<string, any> {
  const parts = jwt.split(".");
  expect(parts).toHaveLength(3);
  return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
}

const TEST_CONFIG: VoiceConfig = {
  url: "wss://example.livekit.cloud",
  hostUrl: "https://example.livekit.cloud",
  apiKey: "test-api-key",
  apiSecret: "test-api-secret-that-is-at-least-32-chars",
  ttlSeconds: 300,
};

afterEach(() => {
  vi.useRealTimers();
});

describe("voice config", () => {
  it("disables cleanly when env vars are missing or partial", () => {
    expect(loadVoiceConfig({}).ok).toBe(false);
    expect(loadVoiceConfig({ LIVEKIT_URL: "wss://example.livekit.cloud" }).ok).toBe(false);
    expect(
      loadVoiceConfig({
        LIVEKIT_URL: "wss://example.livekit.cloud",
        LIVEKIT_API_KEY: "key",
      }).ok,
    ).toBe(false);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const svc = createVoiceServiceFromEnv({});
      expect(svc.enabled).toBe(false);
      expect(svc).toBe(DISABLED_VOICE);
    } finally {
      warn.mockRestore();
    }
  });

  it("requires wss:// in production and allows ws://localhost only outside production", () => {
    expect(validateLiveKitUrl("wss://my-proj.livekit.cloud/", true)).toBe("wss://my-proj.livekit.cloud");
    expect(validateLiveKitUrl("ws://localhost:7880", true)).toBeNull();
    expect(validateLiveKitUrl("ws://127.0.0.1:7880", true)).toBeNull();
    expect(validateLiveKitUrl("ws://example.com:7880", false)).toBeNull();
    expect(validateLiveKitUrl("https://my-proj.livekit.cloud", false)).toBeNull();
    expect(validateLiveKitUrl("wss://user:pass@my-proj.livekit.cloud", false)).toBeNull();
    expect(validateLiveKitUrl("not a url", false)).toBeNull();

    expect(validateLiveKitUrl("ws://localhost:7880", false)).toBe("ws://localhost:7880");
    expect(validateLiveKitUrl("ws://127.0.0.1:7880/", false)).toBe("ws://127.0.0.1:7880");

    expect(
      loadVoiceConfig({
        NODE_ENV: "production",
        LIVEKIT_URL: "ws://localhost:7880",
        LIVEKIT_API_KEY: "key",
        LIVEKIT_API_SECRET: "secret",
      }).ok,
    ).toBe(false);

    const dev = loadVoiceConfig({
      NODE_ENV: "development",
      LIVEKIT_URL: "ws://localhost:7880/",
      LIVEKIT_API_KEY: "key",
      LIVEKIT_API_SECRET: "secret",
      VOICE_TOKEN_TTL_SECONDS: "180",
    });
    expect(dev).toEqual({
      ok: true,
      config: {
        url: "ws://localhost:7880",
        hostUrl: "http://localhost:7880",
        apiKey: "key",
        apiSecret: "secret",
        ttlSeconds: 180,
      },
    });
  });

  it("converts ws(s):// urls to http(s):// for RoomServiceClient", () => {
    expect(toRoomServiceHostUrl("wss://my-proj.livekit.cloud")).toBe("https://my-proj.livekit.cloud");
    expect(toRoomServiceHostUrl("ws://localhost:7880")).toBe("http://localhost:7880");
  });

  it("clamps TTL seconds to 60..900 with default 300", () => {
    expect(parseVoiceTtlSeconds(undefined)).toBe(300);
    expect(parseVoiceTtlSeconds("")).toBe(300);
    expect(parseVoiceTtlSeconds("abc")).toBe(300);
    expect(parseVoiceTtlSeconds("10")).toBe(60);
    expect(parseVoiceTtlSeconds("60")).toBe(60);
    expect(parseVoiceTtlSeconds("420.4")).toBe(420);
    expect(parseVoiceTtlSeconds("900")).toBe(900);
    expect(parseVoiceTtlSeconds("3600")).toBe(900);
  });
});

describe("voice token signing", () => {
  it("mints least-privilege microphone-only JWTs", async () => {
    const svc = createVoiceService(TEST_CONFIG);
    const res = await svc.issueToken({
      voiceRoomId: "random-room-id-123",
      playerId: "player-uuid-1",
      name: "Alice",
      listenOnly: false,
    });
    expect(res.url).toBe(TEST_CONFIG.url);
    expect(res.expiresIn).toBe(300);

    const payload = decodeJwtPayload(res.token);
    expect(payload.iss).toBe(TEST_CONFIG.apiKey);
    expect(payload.sub).toBe("player-uuid-1");
    expect(payload.name).toBe("Alice");
    expect(payload.exp - payload.nbf).toBe(300);
    expect(payload.video).toEqual({
      roomJoin: true,
      room: "random-room-id-123",
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: ["microphone"],
      hidden: false,
      recorder: false,
    });
    expect(payload.video.roomAdmin).toBeUndefined();
    expect(payload.video.roomCreate).toBeUndefined();
    expect(payload.video.roomList).toBeUndefined();
    expect(payload.video.ingressAdmin).toBeUndefined();
    expect(TrackSource.MICROPHONE).toBeDefined();
  });

  it("mints listen-only JWTs that cannot publish", async () => {
    const svc = createVoiceService(TEST_CONFIG);
    const res = await svc.issueToken({
      voiceRoomId: "random-room-id-456",
      playerId: "player-uuid-2",
      name: "Bob",
      listenOnly: true,
    });
    const payload = decodeJwtPayload(res.token);
    expect(payload.video.canPublish).toBe(false);
    expect(payload.video.canSubscribe).toBe(true);
    expect(payload.video.canPublishData).toBe(false);
    expect(payload.video.canPublishSources).toEqual([]);
    expect(payload.video.recorder).toBe(false);
  });
});

describe("RoomManager voiceToken", () => {
  it("enforces 1 token per 5s and 10 tokens per 60s", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const svc = createVoiceService(TEST_CONFIG);
    const mgr = new RoomManager({ emit: () => {}, disconnect: () => {} }, {}, svc);
    try {
      const joined = mgr.create("sock-1", { name: "Alice", gameId: "holdem", settings: {} });
      const room = mgr.rooms.get(joined.code)!;

      // First token succeeds and uses voiceRoomId rather than the 6-letter code.
      const first = await mgr.voiceToken("sock-1");
      const firstPayload = decodeJwtPayload(first.token);
      expect(firstPayload.video.room).toBe(room.voiceRoomId);
      expect(firstPayload.video.room).not.toBe(room.code);

      // Immediate retry (< 5s) is rejected.
      await expect(mgr.voiceToken("sock-1")).rejects.toThrow("Please wait a moment before rejoining voice.");

      // Advance 5s per request until hitting the 10-per-60s cap.
      for (let i = 1; i < 10; i++) {
        vi.advanceTimersByTime(5_000);
        await expect(mgr.voiceToken("sock-1")).resolves.toMatchObject({ url: TEST_CONFIG.url });
      }
      // At t = 45s we already issued 10 tokens within the last 60s.
      vi.advanceTimersByTime(5_000);
      await expect(mgr.voiceToken("sock-1")).rejects.toThrow("Please wait a moment before rejoining voice.");

      // Once the oldest token falls past 60s, another token is allowed.
      vi.advanceTimersByTime(10_000);
      await expect(mgr.voiceToken("sock-1")).resolves.toMatchObject({ url: TEST_CONFIG.url });
    } finally {
      mgr.disposeAll();
    }
  });
});
