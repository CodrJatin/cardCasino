/**
 * Tiny synthesized sound effects (no audio files). Muted unless prefs.sound.
 *
 * Everything runs through one quiet master bus: a low master gain, a low-pass filter that
 * removes harsh highs, and a compressor so stacked sounds (a deal, a pile sweep) never spike.
 * Each effect is also throttled so bursts of events don't machine-gun the same sound.
 */
import { getState } from "./store";

const MASTER_VOLUME = 0.55;

let ctx: AudioContext | null = null;
let bus: AudioNode | null = null;

function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    const master = ctx.createGain();
    master.gain.value = MASTER_VOLUME;
    const soften = ctx.createBiquadFilter();
    soften.type = "lowpass";
    soften.frequency.value = 7500;
    soften.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    master.connect(soften).connect(comp).connect(ctx.destination);
    bus = master;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** Skip a sound if the same kind is already scheduled within `gap` seconds of it. */
const lastAt: Record<string, number> = {};
function allow(kind: string, when: number, gap: number): boolean {
  const prev = lastAt[kind];
  if (prev !== undefined && Math.abs(when - prev) < gap) return false;
  lastAt[kind] = when;
  return true;
}

let noiseBuf: AudioBuffer | null = null;
function noise(a: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Filtered noise with a soft attack and a smooth decay (card slides, swishes). */
function puff(t: number, dur: number, freq: number, gain: number, sweepTo?: number) {
  const a = ctx!;
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const f = a.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(freq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  f.Q.value = 0.7;
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(bus!);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

/**
 * A card sliding across felt: band-passed noise that swells in, then falls in pitch and fades
 * as the card slows. No tonal "thump" underneath (that is what made it sound like dice).
 */
function swish(t: number, dur: number, gain: number, from: number, to: number) {
  const a = ctx!;
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const hp = a.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 450;
  const bp = a.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.setValueAtTime(gain, t + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(hp).connect(bp).connect(g).connect(bus!);
  src.start(t, Math.random() * 0.6);
  src.stop(t + dur + 0.02);
}

const jitter = (v: number, amt: number) => v * (1 + (Math.random() * 2 - 1) * amt);

/* ---------------- recorded samples (Kenney "Casino Audio", CC0) ---------------- */

/**
 * Which recordings to use: "soft" (filtered, compressed, ~7 dB quieter) or "original".
 * To compare without a rebuild: localStorage.setItem("deckhouse:sounds", "original") and reload.
 */
const DEFAULT_SET: "soft" | "original" = "soft";
const SET = (() => {
  try {
    return localStorage.getItem("deckhouse:sounds") === "original" ? "original" : localStorage.getItem("deckhouse:sounds") === "soft" ? "soft" : DEFAULT_SET;
  } catch {
    return DEFAULT_SET;
  }
})();
const SAMPLE_DIR = SET === "soft" ? "/sounds/soft" : "/sounds";

const SAMPLES = {
  slide: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `card-slide-${n}`),
  place: [1, 2, 3, 4].map((n) => `card-place-${n}`),
  shove: [1, 2, 3, 4].map((n) => `card-shove-${n}`),
  shuffle: ["card-shuffle"],
  chip: [...[1, 2, 3, 4].map((n) => `chips-collide-${n}`), ...[1, 2, 3, 4].map((n) => `chips-stack-${n}`)],
  chips: [1, 2, 3].map((n) => `chips-handle-${n}`),
} as const;
type SampleKind = keyof typeof SAMPLES;

const buffers = new Map<string, AudioBuffer>();
let loading = false;
/** Fetch and decode every sample once, after the first user gesture. Failures just leave the synth fallback. */
function loadSamples(a: AudioContext) {
  if (loading) return;
  loading = true;
  const names = new Set(Object.values(SAMPLES).flat());
  for (const name of names) {
    fetch(`${SAMPLE_DIR}/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((b) => a.decodeAudioData(b))
      .then((buf) => void buffers.set(name, buf))
      .catch(() => {});
  }
}

const lastPick: Partial<Record<SampleKind, string>> = {};
/** Play a random take of `kind` (never the same take twice in a row), slightly varied in speed. */
function sample(kind: SampleKind, t: number, gain: number): boolean {
  const ready = SAMPLES[kind].filter((n) => buffers.has(n));
  if (!ready.length) return false;
  const pool = ready.length > 1 ? ready.filter((n) => n !== lastPick[kind]) : ready;
  const name = pool[Math.floor(Math.random() * pool.length)];
  lastPick[kind] = name;
  const a = ctx!;
  const src = a.createBufferSource();
  src.buffer = buffers.get(name)!;
  src.playbackRate.value = jitter(1, 0.05);
  const g = a.createGain();
  g.gain.value = jitter(gain, 0.1);
  src.connect(g).connect(bus!);
  src.start(t);
  return true;
}

/** A soft sine note with a gentle attack (bells, chimes, the body of a thump). */
function note(t: number, freq: number, dur: number, gain: number, attack = 0.012) {
  const a = ctx!;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "sine";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus!);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Runs `play` at currentTime + delay if sound is on and the throttle allows it. */
function play(kind: string, delay: number, gap: number, fn: (t: number) => void) {
  if (!getState().prefs.sound) return;
  const a = ac();
  if (!a) return;
  const t = a.currentTime + Math.max(0, delay);
  if (!allow(kind, t, gap)) return;
  fn(t);
}

export const sfx = {
  /** A card dealt / sliding across the felt. */
  card(delay = 0) {
    play("card", delay, 0.07, (t) => {
      if (sample("slide", t, 0.9)) return;
      const dur = jitter(0.15, 0.15);
      swish(t, dur, jitter(0.12, 0.12), jitter(4200, 0.1), jitter(1700, 0.12));
    });
  },
  /** A card laid down on the table (board cards, a play, a check knock, a card landing in a hand). */
  place(delay = 0) {
    play("place", delay, 0.07, (t) => {
      if (sample("place", t, 0.9)) return;
      puff(t, 0.05, 1800, 0.06);
    });
  },
  /** A whole deck being shuffled. */
  shuffle(delay = 0) {
    play("shuffle", delay, 0.6, (t) => {
      if (sample("shuffle", t, 0.8)) return;
      for (let i = 0; i < 6; i++) swish(t + i * 0.07, 0.08, 0.06, 3500, 2000);
    });
  },
  /** Clay chips touching: two quiet, rounded clicks. */
  chip(delay = 0) {
    play("chip", delay, 0.08, (t) => {
      if (sample("chip", t, 0.8)) return;
      note(t, 1250, 0.05, 0.022, 0.002);
      note(t + 0.035, 1480, 0.045, 0.016, 0.002);
      puff(t, 0.03, 2600, 0.03);
    });
  },
  /** Your turn: a soft two-note "ding-dong" in the middle register. */
  turn() {
    play("turn", 0, 0.5, (t) => {
      note(t, 587, 0.45, 0.05, 0.02);
      note(t + 0.16, 784, 0.6, 0.045, 0.02);
    });
  },
  /** A pot or a game won: a warm, low chime. */
  win() {
    play("win", 0, 0.6, (t) => {
      sample("chips", t, 0.8);
      [392, 494, 587, 784].forEach((f, i) => note(t + 0.15 + i * 0.11, f, 0.7, 0.03, 0.02));
    });
  },
  /** Cards pushed away: a quiet downward swish. */
  fold(delay = 0) {
    play("fold", delay, 0.12, (t) => {
      if (sample("shove", t, 0.8)) return;
      swish(t, 0.24, 0.08, 2600, 700);
    });
  },
};

/** Browsers need a user gesture before audio; unlock on first interaction. */
window.addEventListener(
  "pointerdown",
  () => {
    const a = ac();
    if (a) loadSamples(a);
  },
  { once: true },
);
