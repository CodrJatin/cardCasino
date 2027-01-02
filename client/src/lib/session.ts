/** Small localStorage wrapper: display name, seat tokens per room, and personal preferences. */
const KEY = "cardcasino:v1";
/** Pre-rebrand key: read once so saved names and seats survive the rename. */
const OLD_KEY = "deckhouse:v1";

interface Saved {
  name?: string;
  /** Random id for this browser (lets a host ban someone for good). */
  device?: string;
  seats?: Record<string, { token: string; playerId: string; at: number }>;
  prefs?: Partial<Prefs>;
}

export interface Prefs {
  helpers: boolean;
  sound: boolean;
  voiceMode: "open" | "ptt";
  voiceInputId: string;
  /** Turn down people who are at other tables. */
  voiceFocus: boolean;
}

const DEFAULT_PREFS: Prefs = { helpers: true, sound: true, voiceMode: "open", voiceInputId: "", voiceFocus: false };

function read(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY) || "{}") as Saved;
  } catch {
    return {};
  }
}
function write(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode — ignore */
  }
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

export const session = {
  device(): string {
    const s = read();
    if (s.device) return s.device;
    const device = newId();
    write({ ...s, device });
    return device;
  },
  name(): string {
    return read().name || "";
  },
  setName(name: string) {
    write({ ...read(), name });
  },
  seat(code: string) {
    return read().seats?.[code.toUpperCase()] ?? null;
  },
  saveSeat(code: string, token: string, playerId: string) {
    const s = read();
    const seats = { ...(s.seats || {}) };
    seats[code.toUpperCase()] = { token, playerId, at: Date.now() };
    // keep the 10 most recent rooms
    const recent = Object.entries(seats).sort((a, b) => b[1].at - a[1].at).slice(0, 10);
    write({ ...s, seats: Object.fromEntries(recent) });
  },
  forgetSeat(code: string) {
    const s = read();
    if (!s.seats) return;
    delete s.seats[code.toUpperCase()];
    write(s);
  },
  prefs(): Prefs {
    return { ...DEFAULT_PREFS, ...(read().prefs || {}) };
  },
  setPrefs(p: Partial<Prefs>) {
    const s = read();
    write({ ...s, prefs: { ...(s.prefs || {}), ...p } });
  },
};
