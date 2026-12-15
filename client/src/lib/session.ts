/** Small localStorage wrapper: display name, seat tokens per table, and personal preferences. */
const KEY = "deckhouse:v1";

interface Saved {
  name?: string;
  seats?: Record<string, { token: string; playerId: string; at: number }>;
  prefs?: Partial<Prefs>;
}

export interface Prefs {
  helpers: boolean;
  sound: boolean;
}

const DEFAULT_PREFS: Prefs = { helpers: true, sound: true };

function read(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") as Saved;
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

export const session = {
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
    // keep the 10 most recent tables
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
