import type { AutoDealView } from "../../shared/protocol";

export const AUTO_DEAL_OPTIONS = [0, 5, 10, 15] as const;
export const MIN_RESUME_MS = 5_000;
export const RESUME_LOCK_MS = 3_000;

export function sanitizeAutoDealSeconds(v: unknown, fallback = 10): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const r = Math.round(n);
  return (AUTO_DEAL_OPTIONS as readonly number[]).includes(r) ? r : fallback;
}

/**
 * Between-round auto-deal countdown with pause/resume for any player.
 * Once paused, resuming is locked for `RESUME_LOCK_MS`.
 * Resuming always waits at least `MIN_RESUME_MS` (or the remaining time if longer).
 */
export class AutoDeal {
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;
  private pausedBy: string | null = null;
  private remainingMs: number | null = null;
  private resumeAt: number | null = null;

  constructor(private readonly onFire: () => void) {}

  /** Begin counting down `seconds` (0 = manual mode: clears any timer/pause). */
  start(seconds: number): void {
    this.clear();
    if (seconds <= 0) return;
    this.arm(seconds * 1000);
  }

  /** Pause the running countdown. Returns true if state changed. */
  pause(byId: string): boolean {
    if (this.deadline === null || this.pausedBy !== null) return false;
    const now = Date.now();
    this.remainingMs = Math.max(0, this.deadline - now);
    this.pausedBy = byId;
    this.resumeAt = now + RESUME_LOCK_MS;
    this.clearTimer();
    this.deadline = null;
    return true;
  }

  /** Resume a paused countdown for max(remaining, MIN_RESUME_MS) once unlocked. Returns true if state changed. */
  resume(): boolean {
    if (this.pausedBy === null) return false;
    if (this.resumeAt !== null && Date.now() < this.resumeAt) return false;
    const wait = Math.max(this.remainingMs ?? 0, MIN_RESUME_MS);
    this.pausedBy = null;
    this.remainingMs = null;
    this.resumeAt = null;
    this.arm(wait);
    return true;
  }

  /** Cancel and clear all state (when dealing, switching to manual, or disposing). */
  clear(): void {
    this.clearTimer();
    this.deadline = null;
    this.pausedBy = null;
    this.remainingMs = null;
    this.resumeAt = null;
  }

  view(): AutoDealView | null {
    if (this.pausedBy !== null) {
      return { at: null, paused: true, pausedBy: this.pausedBy, remainingMs: this.remainingMs, resumeAt: this.resumeAt };
    }
    if (this.deadline !== null) {
      return { at: this.deadline, paused: false, pausedBy: null, remainingMs: null, resumeAt: null };
    }
    return null;
  }

  private arm(delayMs: number): void {
    this.clearTimer();
    this.deadline = Date.now() + delayMs;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deadline = null;
      this.pausedBy = null;
      this.remainingMs = null;
      this.resumeAt = null;
      this.onFire();
    }, delayMs);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
