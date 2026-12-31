/**
 * LiveKit Cloud voice service: validates env config, signs short-lived
 * audio-only JWTs, and exposes best-effort revocation helpers.
 *
 * Audio flows directly between browsers and LiveKit Cloud (SFU).
 * This module never logs API secrets or signed JWTs.
 */
import { AccessToken, RoomServiceClient, TrackSource, TrackType } from "livekit-server-sdk";
import type { VoiceTokenResult } from "../shared/protocol";

const DEFAULT_TTL_SECONDS = 300;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 900;
const REVOCATION_TIMEOUT_MS = 3_000;

export interface VoiceConfig {
  url: string;
  hostUrl: string;
  apiKey: string;
  apiSecret: string;
  ttlSeconds: number;
}

export interface IssueVoiceTokenOptions {
  voiceRoomId: string;
  playerId: string;
  name: string;
  listenOnly?: boolean;
}

export interface VoiceService {
  readonly enabled: boolean;
  issueToken(opts: IssueVoiceTokenOptions): Promise<VoiceTokenResult>;
  muteParticipant(voiceRoomId: string, playerId: string): Promise<boolean>;
  kickParticipant(voiceRoomId: string, playerId: string): Promise<void>;
  closeRoom(voiceRoomId: string): Promise<void>;
}

/** Disabled no-op service used when LiveKit env vars are absent or invalid. */
export const DISABLED_VOICE: VoiceService = {
  enabled: false,
  async issueToken() {
    throw new Error("Voice chat isn't enabled on this server.");
  },
  async muteParticipant() {
    return false;
  },
  async kickParticipant() {},
  async closeRoom() {},
};

/** Clamp TTL to 60..900 seconds, defaulting to 300s. */
export function parseVoiceTtlSeconds(raw: string | undefined): number {
  if (!raw || !raw.trim()) return DEFAULT_TTL_SECONDS;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed)) return DEFAULT_TTL_SECONDS;
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, Math.round(parsed)));
}

/** Validate a LiveKit WebSocket URL (wss:// required in production; ws://localhost allowed in dev). */
export function validateLiveKitUrl(raw: string, isProduction: boolean): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (!parsed.hostname || parsed.username || parsed.password) return null;
  if (parsed.protocol === "wss:") return trimmed;
  if (parsed.protocol === "ws:" && !isProduction && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
    return trimmed;
  }
  return null;
}

/** Convert a ws(s):// LiveKit URL to the http(s):// host URL required by RoomServiceClient. */
export function toRoomServiceHostUrl(livekitUrl: string): string {
  return livekitUrl.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
}

export type VoiceConfigResult = { ok: true; config: VoiceConfig } | { ok: false; reason: string };

/** Parse and validate LiveKit configuration from an environment map. */
export function loadVoiceConfig(env: NodeJS.ProcessEnv = process.env): VoiceConfigResult {
  const rawUrl = env.LIVEKIT_URL?.trim() ?? "";
  const apiKey = env.LIVEKIT_API_KEY?.trim() ?? "";
  const apiSecret = env.LIVEKIT_API_SECRET?.trim() ?? "";

  if (!rawUrl && !apiKey && !apiSecret) {
    return { ok: false, reason: "LiveKit environment variables are not set." };
  }
  if (!rawUrl || !apiKey || !apiSecret) {
    return { ok: false, reason: "LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET must all be set." };
  }

  const isProduction = env.NODE_ENV === "production";
  const url = validateLiveKitUrl(rawUrl, isProduction);
  if (!url) {
    return {
      ok: false,
      reason: isProduction
        ? "LIVEKIT_URL must be a valid wss:// URL in production."
        : "LIVEKIT_URL must be a valid wss:// URL (or ws://localhost / ws://127.0.0.1 in development).",
    };
  }

  return {
    ok: true,
    config: {
      url,
      hostUrl: toRoomServiceHostUrl(url),
      apiKey,
      apiSecret,
      ttlSeconds: parseVoiceTtlSeconds(env.VOICE_TOKEN_TTL_SECONDS),
    },
  };
}

function isNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: unknown } | null)?.code;
  return code === "not_found" || code === 5 || /does not exist|not found/i.test(msg);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Build a live VoiceService from validated config. */
export function createVoiceService(config: VoiceConfig): VoiceService {
  const roomService = new RoomServiceClient(config.hostUrl, config.apiKey, config.apiSecret);

  return {
    enabled: true,

    async issueToken({ voiceRoomId, playerId, name, listenOnly = false }) {
      const at = new AccessToken(config.apiKey, config.apiSecret, {
        identity: playerId,
        name,
        ttl: config.ttlSeconds,
      });
      at.addGrant({
        roomJoin: true,
        room: voiceRoomId,
        canPublish: !listenOnly,
        canSubscribe: true,
        canPublishData: false,
        canPublishSources: listenOnly ? [] : [TrackSource.MICROPHONE],
        hidden: false,
        recorder: false,
      });
      const token = await at.toJwt();
      return {
        url: config.url,
        token,
        expiresIn: config.ttlSeconds,
      };
    },

    async muteParticipant(voiceRoomId, playerId) {
      try {
        const participant = await withTimeout(
          roomService.getParticipant(voiceRoomId, playerId),
          REVOCATION_TIMEOUT_MS,
          "LiveKit getParticipant",
        );
        const activeMicTracks = participant.tracks.filter(
          (t) => (t.type === TrackType.AUDIO || t.source === TrackSource.MICROPHONE) && !t.muted && t.sid,
        );
        if (activeMicTracks.length === 0) return false;
        await Promise.all(
          activeMicTracks.map((t) =>
            withTimeout(
              roomService.mutePublishedTrack(voiceRoomId, playerId, t.sid, true),
              REVOCATION_TIMEOUT_MS,
              "LiveKit mutePublishedTrack",
            ),
          ),
        );
        return true;
      } catch (err) {
        console.warn("[voice] failed to mute participant", err instanceof Error ? err.message : String(err));
        return false;
      }
    },

    async kickParticipant(voiceRoomId, playerId) {
      try {
        await withTimeout(
          roomService.removeParticipant(voiceRoomId, playerId),
          REVOCATION_TIMEOUT_MS,
          "LiveKit removeParticipant",
        );
      } catch (err) {
        if (!isNotFoundError(err)) {
          console.warn("[voice] failed to remove participant", err instanceof Error ? err.message : String(err));
        }
      }
    },

    async closeRoom(voiceRoomId) {
      try {
        await withTimeout(
          roomService.deleteRoom(voiceRoomId),
          REVOCATION_TIMEOUT_MS,
          "LiveKit deleteRoom",
        );
      } catch (err) {
        if (!isNotFoundError(err)) {
          console.warn("[voice] failed to delete room", err instanceof Error ? err.message : String(err));
        }
      }
    },
  };
}

let warnedDisabled = false;

/** Create a VoiceService from process env, falling back to DISABLED_VOICE with a single warning. */
export function createVoiceServiceFromEnv(env: NodeJS.ProcessEnv = process.env): VoiceService {
  const loaded = loadVoiceConfig(env);
  if (!loaded.ok) {
    if (!warnedDisabled) {
      warnedDisabled = true;
      console.warn(`[voice] disabled: ${loaded.reason}`);
    }
    return DISABLED_VOICE;
  }
  return createVoiceService(loaded.config);
}
