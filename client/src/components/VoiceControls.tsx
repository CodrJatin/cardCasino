import { useStore } from "../lib/store";
import { joinVoice, leaveVoice, toggleDeafen, toggleMic, unlockAudio, useVoice } from "../lib/voice";
import { Icon } from "./Icons";

/** Compact voice controls mounted in the TableShell and Lobby top bars. Hidden when voice is disabled. */
export function VoiceControls() {
  const voiceEnabled = useStore((s) => !!s.room?.voiceEnabled);
  const meId = useStore((s) => s.me?.playerId);
  const status = useVoice((s) => s.status);
  const connectingStep = useVoice((s) => s.connectingStep);
  const micBusy = useVoice((s) => s.micBusy);
  const listenOnly = useVoice((s) => s.listenOnly);
  const micMuted = useVoice((s) => s.micMuted);
  const deafened = useVoice((s) => s.deafened);
  const needsAudioUnlock = useVoice((s) => s.needsAudioUnlock);
  const quality = useVoice((s) => s.quality);
  const pttActive = useVoice((s) => s.pttActive);
  const voiceMode = useStore((s) => s.prefs.voiceMode);
  const selfSpeaking = useVoice((s) => (meId ? !!s.participants[meId]?.speaking : false));

  if (!voiceEnabled) return null;

  if (status === "idle" || status === "error") {
    return (
      <button
        type="button"
        className="voice-btn voice-join"
        onClick={() => void joinVoice()}
        title="Join voice (joins muted)"
        aria-label="Join voice channel"
      >
        <Icon name="mic" size={16} />
        <span className="hide-sm">Join voice</span>
      </button>
    );
  }

  if (status === "connecting" || status === "reconnecting") {
    const label = connectingStep || (status === "reconnecting" ? "Reconnecting…" : "Connecting…");
    return (
      <button
        type="button"
        className="voice-btn voice-join is-busy"
        disabled
        aria-busy="true"
        aria-label={label}
        title={label}
      >
        <span className="voice-spin" aria-hidden="true" />
        <span className="hide-sm">{label}</span>
      </button>
    );
  }

  const pttMode = voiceMode === "ptt" && !listenOnly;
  const micLabel = micBusy
    ? "Activating microphone…"
    : listenOnly
      ? "Listen-only — click to enable microphone"
      : pttMode
        ? pttActive
          ? "Transmitting (Push to talk)"
          : "Push to talk — hold Space to speak"
        : micMuted
          ? "Unmute microphone"
          : "Mute microphone";

  const micCls = [
    "voice-btn",
    "voice-icon",
    micBusy && "is-busy",
    listenOnly ? "is-listen" : micMuted ? "is-muted" : "is-live",
    pttMode && !pttActive && "is-ptt",
    (selfSpeaking || pttActive) && !micMuted && !listenOnly && "is-speaking",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="voice-cluster" role="group" aria-label="Voice controls">
      {(quality === "poor" || quality === "lost") && (
        <span
          className={"voice-quality is-" + quality}
          title={quality === "lost" ? "Voice connection lost" : "Weak voice connection"}
          aria-label={quality === "lost" ? "Voice connection lost" : "Weak voice connection"}
        />
      )}
      {needsAudioUnlock && (
        <button
          type="button"
          className="voice-btn voice-unlock"
          onClick={() => void unlockAudio()}
          aria-label="Enable voice audio"
          title="Tap to enable voice audio"
        >
          <Icon name="sound" size={15} />
          <span className="hide-sm">Enable audio</span>
        </button>
      )}
      <button
        type="button"
        className={micCls}
        onClick={() => void toggleMic()}
        disabled={micBusy}
        aria-pressed={micMuted || listenOnly}
        aria-busy={micBusy}
        aria-label={micLabel}
        title={micLabel}
      >
        {micBusy ? (
          <span className="voice-spin" aria-hidden="true" />
        ) : (
          <Icon name={listenOnly ? "headphones" : micMuted ? "micOff" : "mic"} size={16} />
        )}
      </button>
      <button
        type="button"
        className={"voice-btn voice-icon voice-deafen" + (deafened ? " is-deafened" : "")}
        onClick={toggleDeafen}
        aria-pressed={deafened}
        aria-label={deafened ? "Undeafen audio" : "Deafen audio"}
        title={deafened ? "Undeafen (mic stays muted)" : "Deafen (mutes incoming audio and your mic)"}
      >
        <Icon name="headphones" size={16} />
      </button>
      <button
        type="button"
        className="voice-btn voice-icon voice-leave"
        onClick={leaveVoice}
        aria-label="Leave voice"
        title="Leave voice"
      >
        <Icon name="phoneOff" size={15} />
      </button>
    </div>
  );
}

/** Small muted or listen-only badge overlaid on a player's seat avatar. Skips bots. */
export function VoiceAvatarBadge({ playerId, isBot }: { playerId: string; isBot?: boolean }) {
  const vp = useVoice((s) => (isBot ? undefined : s.participants[playerId]));
  if (isBot || !vp?.connected) return null;
  if (vp.listenOnly) {
    return (
      <span className="voice-badge is-listen" title="Listen-only" aria-label="Listen-only">
        <Icon name="headphones" size={10} />
      </span>
    );
  }
  if (vp.muted) {
    return (
      <span className="voice-badge is-muted" title="Muted" aria-label="Muted">
        <Icon name="micOff" size={10} />
      </span>
    );
  }
  return null;
}

/** Returns true when this non-bot player is actively speaking in voice. */
export function useIsSpeaking(playerId: string, isBot?: boolean): boolean {
  return useVoice((s) => (isBot ? false : !!s.participants[playerId]?.speaking));
}
