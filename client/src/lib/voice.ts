/**
 * Client-side LiveKit voice engine isolated from React components.
 * Uses useSyncExternalStore (matching store.ts). Tokens stay in memory only
 * and are never persisted to storage, URLs, or logs.
 *
 * Default mic state on join is muted so joining voice never captures a
 * microphone until the player explicitly unmutes.
 */
import { useSyncExternalStore } from "react";
import type {
  Participant,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
} from "livekit-client";
import type { VoiceTokenResult } from "../../../shared/protocol";
import { getState, request, setPrefs, socket } from "./store";
import { toast } from "./ui";

type LiveKitModule = typeof import("livekit-client");

let livekitPromise: Promise<LiveKitModule> | null = null;
let livekitMod: LiveKitModule | null = null;

function loadLiveKit(): Promise<LiveKitModule> {
  if (livekitMod) return Promise.resolve(livekitMod);
  if (!livekitPromise) {
    livekitPromise = import("livekit-client").then(
      (mod) => {
        livekitMod = mod;
        return mod;
      },
      (err) => {
        // Allow retry if the chunk failed to load (e.g. flaky network).
        livekitPromise = null;
        throw err;
      },
    );
  }
  return livekitPromise;
}

export type VoiceQuality = "good" | "poor" | "lost" | "unknown";

export interface AudioInputOption {
  deviceId: string;
  label: string;
}

export interface VoiceParticipantState {
  speaking: boolean;
  muted: boolean;
  listenOnly: boolean;
  connected: boolean;
  quality: VoiceQuality;
  localVolume: number; // 0..1 (client-only)
  localMuted: boolean; // client-only
}

export interface VoiceState {
  status: "idle" | "connecting" | "connected" | "reconnecting" | "error";
  /** Short status text shown while loading the voice SDK or connecting. */
  connectingStep: string | null;
  /** True while activating/toggling the microphone or waiting on permission. */
  micBusy: boolean;
  /** True while holding Space in push-to-talk mode. */
  pttActive: boolean;
  listenOnly: boolean;
  micMuted: boolean;
  deafened: boolean;
  needsAudioUnlock: boolean;
  quality: VoiceQuality;
  audioInputs: AudioInputOption[];
  selectedInputId: string;
  error: string | null;
  participants: Record<string, VoiceParticipantState>; // keyed by playerId
}

const INITIAL_STATE: VoiceState = {
  status: "idle",
  connectingStep: null,
  micBusy: false,
  pttActive: false,
  listenOnly: false,
  micMuted: true,
  deafened: false,
  needsAudioUnlock: false,
  quality: "unknown",
  audioInputs: [],
  selectedInputId: "",
  error: null,
  participants: {},
};

let state: VoiceState = { ...INITIAL_STATE };
const listeners = new Set<() => void>();

function set(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const getVoiceState = () => state;

export function useVoice<T>(sel: (s: VoiceState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(state),
  );
}

/* ---------------- internal runtime state ---------------- */

let activeRoom: Room | null = null;
let sessionSeq = 0;
let autoRetryUsed = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let speakingIds = new Set<string>();
let participantQualities = new Map<string, VoiceQuality>();
let selfMuting = false;
let audioRoot: HTMLDivElement | null = null;
let deviceChangeBound = false;

const PTT_IGNORE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="dialog"], [role="alertdialog"], .menu';

function mapQuality(q: string | undefined): VoiceQuality {
  if (q === "poor") return "poor";
  if (q === "lost") return "lost";
  if (q === "good" || q === "excellent") return "good";
  return "unknown";
}

function resetKeepDevicePrefs(patch: Partial<VoiceState> = {}): VoiceState {
  return {
    ...INITIAL_STATE,
    audioInputs: state.audioInputs,
    selectedInputId: getState().prefs.voiceInputId || state.selectedInputId,
    ...patch,
  };
}

/** Track remote <audio> elements per player so volume/mute/cleanup stay exact. */
const participantAudio = new Map<string, Set<HTMLMediaElement>>();
/** Keep each remote track's attached element so TrackUnsubscribed removes only that element. */
const trackElements = new Map<string, { playerId: string; el: HTMLMediaElement }>();
/** Client-only per-player volume/mute prefs preserved across reconnects and track churn. */
const localAudioPrefs = new Map<string, { localVolume: number; localMuted: boolean }>();

function getPrefs(playerId: string): { localVolume: number; localMuted: boolean } {
  let p = localAudioPrefs.get(playerId);
  if (!p) {
    p = { localVolume: 1, localMuted: false };
    localAudioPrefs.set(playerId, p);
  }
  return p;
}

function allowedPlayerIds(): Set<string> {
  return new Set((getState().room?.members ?? []).map((m) => m.id));
}

function ensureAudioRoot(): HTMLDivElement {
  if (!audioRoot || !document.body.contains(audioRoot)) {
    audioRoot = document.createElement("div");
    audioRoot.id = "voice-audio-root";
    audioRoot.hidden = true;
    audioRoot.setAttribute("aria-hidden", "true");
    document.body.appendChild(audioRoot);
  }
  return audioRoot;
}

/** How loud people at other tables are while "focus my table" is on. */
const FOCUS_VOLUME = 0.2;

/** With focus on: is this person looking at a different table (or the floor)? */
function isElsewhere(playerId: string): boolean {
  const { room, me, prefs } = getState();
  if (!prefs.voiceFocus || !room) return false;
  const at = (id?: string) => room.members.find((m) => m.id === id)?.at ?? null;
  return at(playerId) !== at(me?.playerId);
}

export function setVoiceFocus(on: boolean): void {
  setPrefs({ voiceFocus: on });
  applyAllAudioStates();
}

function applyAudioElementState(el: HTMLMediaElement, playerId: string) {
  const pref = getPrefs(playerId);
  const quiet = isElsewhere(playerId);
  el.volume = Math.max(0, Math.min(1, pref.localVolume * (quiet ? FOCUS_VOLUME : 1)));
  // iPhones ignore volume set from a page: mute instead, so focus still does something there.
  el.muted = state.deafened || pref.localMuted || (quiet && el.volume > FOCUS_VOLUME);
}

function applyAllAudioStates() {
  for (const [playerId, els] of participantAudio) {
    for (const el of els) applyAudioElementState(el, playerId);
  }
}

function detachParticipantAudio(playerId: string) {
  const els = participantAudio.get(playerId);
  if (!els) return;
  for (const el of els) {
    el.pause();
    el.srcObject = null;
    el.remove();
  }
  participantAudio.delete(playerId);
  for (const [key, entry] of trackElements) {
    if (entry.playerId === playerId) trackElements.delete(key);
  }
}

function clearAllAudioElements() {
  for (const els of participantAudio.values()) {
    for (const el of els) {
      el.pause();
      el.srcObject = null;
      el.remove();
    }
  }
  participantAudio.clear();
  trackElements.clear();
  if (audioRoot) {
    audioRoot.remove();
    audioRoot = null;
  }
}

function validateVoiceUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (!parsed.hostname || parsed.username || parsed.password) return null;
  if (parsed.protocol === "wss:") return raw;
  if (
    parsed.protocol === "ws:" &&
    import.meta.env.DEV &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return raw;
  }
  return null;
}

function isMicUnavailableError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  return name === "NotAllowedError" || name === "NotFoundError" || name === "NotReadableError" || name === "PermissionDeniedError";
}

function clearRetryTimer() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function teardownRoom(room: Room | null) {
  if (!room) return;
  try {
    if (livekitMod) room.localParticipant.getTrackPublication(livekitMod.Track.Source.Microphone)?.track?.stop();
  } catch {
    /* ignore cleanup errors */
  }
  try {
    room.removeAllListeners();
  } catch {
    /* ignore */
  }
  room.disconnect(true).catch(() => {});
}

function buildParticipants(room: Room | null): Record<string, VoiceParticipantState> {
  if (!room) return {};
  const allowed = allowedPlayerIds();
  const next: Record<string, VoiceParticipantState> = {};

  const record = (p: Participant, isLocal: boolean) => {
    const id = p.identity;
    if (!id || !allowed.has(id)) return;
    const pref = getPrefs(id);
    const listenOnly = isLocal ? state.listenOnly || p.permissions?.canPublish === false : p.permissions?.canPublish === false;
    const micEnabled = isLocal ? !state.micMuted && p.isMicrophoneEnabled : p.isMicrophoneEnabled;
    next[id] = {
      speaking: speakingIds.has(id),
      muted: listenOnly ? true : !micEnabled,
      listenOnly,
      connected: true,
      quality: participantQualities.get(id) ?? "unknown",
      localVolume: pref.localVolume,
      localMuted: pref.localMuted,
    };
  };

  record(room.localParticipant, true);
  for (const rp of room.remoteParticipants.values()) record(rp, false);
  return next;
}

function refreshParticipants() {
  set({ participants: buildParticipants(activeRoom) });
}

function attachRemoteAudio(track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant, lk: LiveKitModule) {
  if (track.kind !== lk.Track.Kind.Audio) return;
  const playerId = participant.identity;
  if (!allowedPlayerIds().has(playerId)) return;
  const key = pub.trackSid || `${playerId}:${Math.random()}`;
  const prev = trackElements.get(key);
  if (prev) {
    prev.el.pause();
    prev.el.srcObject = null;
    prev.el.remove();
    participantAudio.get(prev.playerId)?.delete(prev.el);
    trackElements.delete(key);
  }
  const el = track.attach();
  el.setAttribute("playsinline", "true");
  el.setAttribute("data-voice-player", playerId);
  applyAudioElementState(el, playerId);
  ensureAudioRoot().appendChild(el);
  let setForPlayer = participantAudio.get(playerId);
  if (!setForPlayer) {
    setForPlayer = new Set();
    participantAudio.set(playerId, setForPlayer);
  }
  setForPlayer.add(el);
  trackElements.set(key, { playerId, el });
}

function detachRemoteAudio(track: RemoteTrack, pub: RemoteTrackPublication, lk: LiveKitModule) {
  if (track.kind !== lk.Track.Kind.Audio) return;
  const key = pub.trackSid;
  const entry = key ? trackElements.get(key) : undefined;
  if (entry) {
    track.detach(entry.el);
    entry.el.pause();
    entry.el.srcObject = null;
    entry.el.remove();
    participantAudio.get(entry.playerId)?.delete(entry.el);
    if (participantAudio.get(entry.playerId)?.size === 0) participantAudio.delete(entry.playerId);
    trackElements.delete(key);
  } else {
    for (const el of track.detach()) el.remove();
  }
}

function attachAlreadySubscribedAudio(room: Room, lk: LiveKitModule) {
  for (const rp of room.remoteParticipants.values()) {
    for (const pub of rp.audioTrackPublications.values()) {
      if (pub.isSubscribed && pub.track) {
        attachRemoteAudio(pub.track as RemoteTrack, pub, rp, lk);
      }
    }
  }
}

function wireRoomEvents(room: Room, lk: LiveKitModule, mySeq: number) {
  const { DisconnectReason, RoomEvent } = lk;
  const isCurrent = () => mySeq === sessionSeq && activeRoom === room;

  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
    if (!isCurrent()) return;
    speakingIds = new Set(speakers.map((s) => s.identity));
    refreshParticipants();
  });

  room.on(RoomEvent.ParticipantConnected, () => {
    if (!isCurrent()) return;
    refreshParticipants();
  });

  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    if (!isCurrent()) return;
    speakingIds.delete(participant.identity);
    participantQualities.delete(participant.identity);
    detachParticipantAudio(participant.identity);
    refreshParticipants();
  });

  room.on(RoomEvent.TrackMuted, (pub, participant) => {
    if (!isCurrent()) return;
    if (participant.identity === room.localParticipant.identity && pub.source === lk.Track.Source.Microphone) {
      if (!state.micMuted && !selfMuting) {
        set({ micMuted: true, pttActive: false });
        toast("The host muted your microphone.");
      }
    }
    refreshParticipants();
  });

  room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
    if (!isCurrent()) return;
    const mapped = mapQuality(quality);
    participantQualities.set(participant.identity, mapped);
    if (participant.identity === room.localParticipant.identity) {
      set({ quality: mapped });
    }
    refreshParticipants();
  });

  room.on(RoomEvent.TrackUnmuted, () => {
    if (!isCurrent()) return;
    refreshParticipants();
  });

  room.on(RoomEvent.LocalTrackPublished, () => {
    if (!isCurrent()) return;
    refreshParticipants();
  });

  room.on(RoomEvent.LocalTrackUnpublished, () => {
    if (!isCurrent()) return;
    refreshParticipants();
  });

  room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
    if (!isCurrent()) return;
    attachRemoteAudio(track, pub, participant, lk);
    refreshParticipants();
  });

  room.on(RoomEvent.TrackUnsubscribed, (track, pub) => {
    if (!isCurrent()) return;
    detachRemoteAudio(track, pub, lk);
    refreshParticipants();
  });

  room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
    if (!isCurrent()) return;
    set({ needsAudioUnlock: !room.canPlaybackAudio });
  });

  room.on(RoomEvent.Reconnecting, () => {
    if (!isCurrent()) return;
    set({ status: "reconnecting" });
  });

  room.on(RoomEvent.Reconnected, () => {
    if (!isCurrent()) return;
    autoRetryUsed = false;
    set({ status: "connected", error: null, needsAudioUnlock: !room.canPlaybackAudio });
    refreshParticipants();
  });

  room.on(RoomEvent.Disconnected, (reason) => {
    if (!isCurrent()) return;
    activeRoom = null;
    speakingIds.clear();
    participantQualities.clear();
    clearAllAudioElements();
    teardownRoom(room);

    const terminal =
      reason === DisconnectReason.PARTICIPANT_REMOVED ||
      reason === DisconnectReason.ROOM_DELETED ||
      reason === DisconnectReason.DUPLICATE_IDENTITY;

    const appRoom = getState().room;
    if (terminal || !appRoom?.voiceEnabled || autoRetryUsed) {
      set(resetKeepDevicePrefs({ error: terminal ? null : "Voice connection lost." }));
      if (terminal) toast("Disconnected from voice.");
      return;
    }

    // Fetch a fresh token instead of reusing an expired JWT.
    autoRetryUsed = true;
    const prevListenOnly = state.listenOnly;
    set({ status: "reconnecting", pttActive: false, micMuted: true, quality: "unknown", error: null, participants: {} });
    clearRetryTimer();
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (mySeq !== sessionSeq || !getState().room?.voiceEnabled) return;
      void connectInternal({ listenOnly: prevListenOnly, unmuteOnConnect: false, isRetry: true });
    }, 800);
  });
}

async function connectInternal(opts: { listenOnly: boolean; unmuteOnConnect: boolean; isRetry?: boolean }): Promise<void> {
  clearRetryTimer();
  const prevRoom = activeRoom;
  activeRoom = null;
  if (prevRoom) teardownRoom(prevRoom);
  clearAllAudioElements();
  speakingIds.clear();
  participantQualities.clear();

  const mySeq = ++sessionSeq;
  if (!opts.isRetry) autoRetryUsed = false;
  const savedInputId = getState().prefs.voiceInputId || "";
  set({
    status: opts.isRetry ? "reconnecting" : "connecting",
    connectingStep: opts.isRetry ? "Reconnecting…" : livekitMod ? "Connecting…" : "Loading voice…",
    micBusy: opts.unmuteOnConnect,
    pttActive: false,
    listenOnly: opts.listenOnly,
    micMuted: true,
    quality: "unknown",
    selectedInputId: savedInputId,
    error: null,
    needsAudioUnlock: false,
    participants: {},
  });

  let room: Room | null = null;
  try {
    // Load the LiveKit SDK chunk and request the seat token in parallel.
    const [lk, res] = await Promise.all([
      loadLiveKit(),
      request<VoiceTokenResult>((ack) => socket.emit("voice:token", { listenOnly: opts.listenOnly }, ack)),
    ]);
    if (mySeq !== sessionSeq) return;

    const validUrl = validateVoiceUrl(res.url);
    if (!validUrl) throw new Error("Voice server URL is invalid.");

    set({ connectingStep: opts.isRetry ? "Reconnecting…" : "Connecting…" });

    room = new lk.Room({
      adaptiveStream: false,
      dynacast: false,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(savedInputId ? { deviceId: { ideal: savedInputId } } : {}),
      },
    });
    activeRoom = room;
    wireRoomEvents(room, lk, mySeq);

    await room.connect(validUrl, res.token);
    if (mySeq !== sessionSeq) {
      teardownRoom(room);
      return;
    }

    await room.startAudio().catch(() => {});
    if (mySeq !== sessionSeq) {
      teardownRoom(room);
      return;
    }

    attachAlreadySubscribedAudio(room, lk);

    let effectiveListenOnly = opts.listenOnly;
    let effectiveMicMuted = true;

    // Default mic state is muted on join. Only capture mic when explicitly upgrading/unmuting.
    if (!opts.listenOnly && opts.unmuteOnConnect) {
      set({ connectingStep: "Enabling mic…" });
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
        effectiveMicMuted = false;
        void refreshAudioInputs();
      } catch (err) {
        if (isMicUnavailableError(err)) {
          effectiveListenOnly = true;
          effectiveMicMuted = true;
          toast("Microphone unavailable. Joined listen-only");
        } else {
          throw err;
        }
      }
      if (mySeq !== sessionSeq) {
        teardownRoom(room);
        return;
      }
    }

    autoRetryUsed = false;
    set({
      status: "connected",
      connectingStep: null,
      micBusy: false,
      listenOnly: effectiveListenOnly,
      micMuted: effectiveMicMuted,
      deafened: effectiveMicMuted ? state.deafened : false,
      needsAudioUnlock: !room.canPlaybackAudio,
      error: null,
    });
    refreshParticipants();
  } catch (err) {
    if (mySeq !== sessionSeq) {
      if (room) teardownRoom(room);
      return;
    }
    if (room && activeRoom === room) activeRoom = null;
    if (room) teardownRoom(room);
    clearAllAudioElements();
    speakingIds.clear();
    participantQualities.clear();
    const message = err instanceof Error ? err.message : "Could not join voice.";
    set(resetKeepDevicePrefs({ status: "error", error: message }));
    toast(message);
  }
}

/* ---------------- public actions ---------------- */

export async function joinVoice(opts: { listenOnly?: boolean } = {}): Promise<void> {
  if (!getState().room?.voiceEnabled) return;
  if (state.status === "connecting" || state.status === "connected" || state.status === "reconnecting") return;
  await connectInternal({ listenOnly: opts.listenOnly === true, unmuteOnConnect: false });
}

export function leaveVoice(): void {
  sessionSeq++;
  clearRetryTimer();
  autoRetryUsed = false;
  const room = activeRoom;
  activeRoom = null;
  speakingIds.clear();
  participantQualities.clear();
  clearAllAudioElements();
  teardownRoom(room);
  localAudioPrefs.clear();
  if (state.status !== "idle" || state.error !== null || Object.keys(state.participants).length > 0) {
    set(resetKeepDevicePrefs());
  }
}

export async function toggleMic(): Promise<void> {
  if (state.status !== "connected" || !activeRoom || state.micBusy) return;

  // A listen-only JWT cannot publish, so fetch a fresh publish-capable token to upgrade.
  // If the current JWT already permits publishing (e.g., mic was previously denied),
  // retry local capture directly without reconnecting or hitting the token rate limit.
  if (state.listenOnly && activeRoom.localParticipant.permissions?.canPublish !== true) {
    await connectInternal({ listenOnly: false, unmuteOnConnect: true });
    return;
  }

  const room = activeRoom;
  const mySeq = sessionSeq;
  const wantUnmute = state.listenOnly || state.micMuted;
  set({ micBusy: true });
  try {
    if (wantUnmute) {
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
        if (mySeq !== sessionSeq || activeRoom !== room) return;
        set({ listenOnly: false, micMuted: false, deafened: false, pttActive: false });
        applyAllAudioStates();
        refreshParticipants();
        void refreshAudioInputs();
      } catch (err) {
        if (mySeq !== sessionSeq || activeRoom !== room) return;
        if (isMicUnavailableError(err)) {
          set({ listenOnly: true, micMuted: true, pttActive: false });
          toast("Microphone unavailable. Staying listen-only");
          refreshParticipants();
        } else {
          toast(err instanceof Error ? err.message : "Could not turn on microphone.");
        }
      }
    } else {
      selfMuting = true;
      try {
        await room.localParticipant.setMicrophoneEnabled(false);
      } catch {
        /* ignore */
      } finally {
        selfMuting = false;
      }
      if (mySeq !== sessionSeq || activeRoom !== room) return;
      set({ micMuted: true, pttActive: false });
      refreshParticipants();
    }
  } finally {
    if (mySeq === sessionSeq) set({ micBusy: false });
  }
}

export function toggleDeafen(): void {
  if (state.status !== "connected" && state.status !== "reconnecting") return;
  const nextDeafened = !state.deafened;
  if (nextDeafened) {
    if (activeRoom && !state.listenOnly && activeRoom.localParticipant.isMicrophoneEnabled) {
      selfMuting = true;
      activeRoom.localParticipant
        .setMicrophoneEnabled(false)
        .catch(() => {})
        .finally(() => {
          selfMuting = false;
        });
    }
    set({ deafened: true, micMuted: true, pttActive: false });
  } else {
    // Un-deafening restores remote audio while leaving mic muted until explicitly unmuted.
    set({ deafened: false, micMuted: true, pttActive: false });
  }
  applyAllAudioStates();
  refreshParticipants();
}

export function setVoiceMode(mode: "open" | "ptt"): void {
  setPrefs({ voiceMode: mode });
  if (mode === "ptt" && activeRoom && !state.micMuted) {
    selfMuting = true;
    activeRoom.localParticipant
      .setMicrophoneEnabled(false)
      .catch(() => {})
      .finally(() => {
        selfMuting = false;
      });
    set({ micMuted: true, pttActive: false });
    refreshParticipants();
  }
}

export async function refreshAudioInputs(): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
  if (!deviceChangeBound && navigator.mediaDevices.addEventListener) {
    deviceChangeBound = true;
    navigator.mediaDevices.addEventListener("devicechange", () => {
      void refreshAudioInputs();
    });
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices
      .filter((d) => d.kind === "audioinput")
      .map((d, i) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${i + 1}`,
      }));
    set({ audioInputs, selectedInputId: getState().prefs.voiceInputId || "" });
  } catch {
    /* ignore permission/device errors */
  }
}

export async function setAudioInput(deviceId: string): Promise<void> {
  setPrefs({ voiceInputId: deviceId });
  set({ selectedInputId: deviceId });
  if (!activeRoom) return;
  try {
    await activeRoom.switchActiveDevice("audioinput", deviceId || "default");
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not switch microphone.");
  }
}

function setPttActive(active: boolean) {
  if (state.status !== "connected" || !activeRoom || state.listenOnly) return;
  if (getState().prefs.voiceMode !== "ptt") return;
  if (active && state.deafened) return;
  if (active === state.pttActive) return;

  const room = activeRoom;
  const mySeq = sessionSeq;
  if (active) {
    set({ pttActive: true });
    room.localParticipant
      .setMicrophoneEnabled(true)
      .then(() => {
        if (mySeq !== sessionSeq || activeRoom !== room || !state.pttActive) {
          selfMuting = true;
          room.localParticipant
            .setMicrophoneEnabled(false)
            .catch(() => {})
            .finally(() => {
              selfMuting = false;
            });
          return;
        }
        set({ micMuted: false });
        refreshParticipants();
        void refreshAudioInputs();
      })
      .catch((err) => {
        if (mySeq !== sessionSeq || activeRoom !== room) return;
        set({ pttActive: false, micMuted: true });
        if (isMicUnavailableError(err)) {
          set({ listenOnly: true });
          toast("Microphone unavailable. Staying listen-only");
        }
        refreshParticipants();
      });
  } else {
    selfMuting = true;
    room.localParticipant
      .setMicrophoneEnabled(false)
      .catch(() => {})
      .finally(() => {
        selfMuting = false;
      });
    set({ pttActive: false, micMuted: true });
    refreshParticipants();
  }
}

export async function unlockAudio(): Promise<void> {
  if (!activeRoom) return;
  try {
    await activeRoom.startAudio();
    set({ needsAudioUnlock: !activeRoom.canPlaybackAudio });
  } catch {
    set({ needsAudioUnlock: true });
  }
}

export function setLocalParticipantVolume(playerId: string, volume: number): void {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
  const pref = getPrefs(playerId);
  pref.localVolume = clamped;
  const els = participantAudio.get(playerId);
  if (els) for (const el of els) applyAudioElementState(el, playerId);
  refreshParticipants();
}

export function toggleLocalParticipantMute(playerId: string): void {
  const pref = getPrefs(playerId);
  pref.localMuted = !pref.localMuted;
  const els = participantAudio.get(playerId);
  if (els) for (const el of els) applyAudioElementState(el, playerId);
  refreshParticipants();
}

/** After any room change: drop people who left, and re-apply focus (someone may have switched tables). */
export function syncVoicePlayers(): void {
  const allowed = allowedPlayerIds();
  let changed = false;
  for (const playerId of [...participantAudio.keys()]) {
    if (!allowed.has(playerId)) detachParticipantAudio(playerId);
  }
  for (const playerId of Object.keys(state.participants)) {
    if (!allowed.has(playerId)) changed = true;
  }
  for (const playerId of [...localAudioPrefs.keys()]) {
    if (!allowed.has(playerId)) localAudioPrefs.delete(playerId);
  }
  if (changed && activeRoom) refreshParticipants();
  if (getState().prefs.voiceFocus) applyAllAudioStates();
}

/* ---------------- idle disconnect ----------------
   Voice minutes are metered per connected person, so don't stay connected for nobody:
   leave after a while alone, or after a long stretch muted with no sign of life. */
const ALONE_MS = 5 * 60_000;
const ABSENT_MS = 45 * 60_000;
let aloneSince: number | null = null;
let lastSign = Date.now();

function checkIdle(): void {
  if (state.status !== "connected" || !activeRoom) {
    aloneSince = null;
    lastSign = Date.now();
    return;
  }
  const now = Date.now();
  aloneSince = activeRoom.remoteParticipants.size ? null : aloneSince ?? now;
  if (!state.micMuted) lastSign = now;
  if (aloneSince && now - aloneSince > ALONE_MS) {
    leaveVoice();
    toast("Left voice: nobody else was there.");
  } else if (now - lastSign > ABSENT_MS) {
    leaveVoice();
    toast("Left voice: you were away for a while.");
  }
}

if (typeof window !== "undefined") {
  setInterval(checkIdle, 15_000);
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, () => (lastSign = Date.now()), { passive: true });
  window.addEventListener("pagehide", () => leaveVoice());
  window.addEventListener("blur", () => {
    if (state.pttActive) setPttActive(false);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state.pttActive) setPttActive(false);
  });
  window.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (state.status !== "connected" || state.listenOnly || state.deafened) return;
    if (getState().prefs.voiceMode !== "ptt") return;
    const target = e.target as Element | null;
    if (target?.closest?.(PTT_IGNORE_SELECTOR)) return;
    e.preventDefault();
    setPttActive(true);
  });
  window.addEventListener("keyup", (e) => {
    if (e.code !== "Space" || !state.pttActive) return;
    e.preventDefault();
    setPttActive(false);
  });
}
