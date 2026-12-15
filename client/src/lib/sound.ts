/** Tiny synthesized sound effects (no audio files). Muted unless prefs.sound. */
import { getState } from "./store";

let ctx: AudioContext | null = null;
function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function noiseBurst(dur: number, freq: number, gain: number, delay = 0) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = 1.2;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

function tone(freq: number, dur: number, gain: number, delay = 0, type: OscillatorType = "sine") {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const on = () => getState().prefs.sound;

export const sfx = {
  card(delay = 0) {
    if (on()) noiseBurst(0.07, 2400, 0.35, delay);
  },
  chip(delay = 0) {
    if (!on()) return;
    tone(2100, 0.06, 0.05, delay, "triangle");
    tone(3300, 0.05, 0.03, delay + 0.015, "triangle");
  },
  turn() {
    if (!on()) return;
    tone(660, 0.18, 0.06);
    tone(990, 0.28, 0.05, 0.12);
  },
  win() {
    if (!on()) return;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 0.05, i * 0.09));
  },
  fold() {
    if (on()) noiseBurst(0.12, 900, 0.2);
  },
};

/** Browsers need a user gesture before audio; unlock on first interaction. */
window.addEventListener("pointerdown", () => ac(), { once: true });
