import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoDeal, MIN_RESUME_MS, RESUME_LOCK_MS, sanitizeAutoDealSeconds } from "./autoDeal";

describe("AutoDeal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sanitizes allowed auto-deal options", () => {
    expect(sanitizeAutoDealSeconds(0)).toBe(0);
    expect(sanitizeAutoDealSeconds(5)).toBe(5);
    expect(sanitizeAutoDealSeconds(10)).toBe(10);
    expect(sanitizeAutoDealSeconds(15)).toBe(15);
    expect(sanitizeAutoDealSeconds(12)).toBe(10);
    expect(sanitizeAutoDealSeconds("bad", 5)).toBe(5);
    expect(sanitizeAutoDealSeconds(undefined, 15)).toBe(15);
  });

  it("fires after the configured seconds, and does not arm in manual mode", () => {
    const onFire = vi.fn();
    const ad = new AutoDeal(onFire);

    ad.start(0);
    expect(ad.view()).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(onFire).not.toHaveBeenCalled();

    ad.start(10);
    expect(ad.view()).toMatchObject({ paused: false, pausedBy: null, resumeAt: null });
    vi.advanceTimersByTime(9_999);
    expect(onFire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFire).toHaveBeenCalledTimes(1);
    expect(ad.view()).toBeNull();
  });

  it("pauses indefinitely and resumes with the remaining time when >= 5s", () => {
    const onFire = vi.fn();
    const ad = new AutoDeal(onFire);

    ad.start(15);
    vi.advanceTimersByTime(7_000); // 8s remaining
    const pausedAt = Date.now();
    expect(ad.pause("p1")).toBe(true);
    expect(ad.pause("p2")).toBe(false);
    expect(ad.view()).toEqual({
      at: null,
      paused: true,
      pausedBy: "p1",
      remainingMs: 8_000,
      resumeAt: pausedAt + RESUME_LOCK_MS,
    });

    // Stays paused indefinitely.
    vi.advanceTimersByTime(10 * 60_000);
    expect(onFire).not.toHaveBeenCalled();

    expect(ad.resume()).toBe(true);
    expect(ad.resume()).toBe(false);
    vi.advanceTimersByTime(7_999);
    expect(onFire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it("blocks resuming for 3 seconds after pausing", () => {
    const onFire = vi.fn();
    const ad = new AutoDeal(onFire);

    ad.start(10);
    expect(ad.pause("p1")).toBe(true);
    expect(ad.resume()).toBe(false);
    expect(ad.view()?.paused).toBe(true);

    vi.advanceTimersByTime(RESUME_LOCK_MS - 1);
    expect(ad.resume()).toBe(false);
    expect(ad.view()?.paused).toBe(true);

    vi.advanceTimersByTime(1);
    expect(ad.resume()).toBe(true);
    expect(ad.view()).toMatchObject({ paused: false, pausedBy: null, resumeAt: null });
  });

  it("enforces at least 5 seconds on resume when less than 5s remained", () => {
    const onFire = vi.fn();
    const ad = new AutoDeal(onFire);

    ad.start(5);
    vi.advanceTimersByTime(3_200); // 1.8s remaining
    expect(ad.pause("p1")).toBe(true);
    expect(ad.view()?.remainingMs).toBe(1_800);

    vi.advanceTimersByTime(RESUME_LOCK_MS);
    expect(ad.resume()).toBe(true);
    vi.advanceTimersByTime(MIN_RESUME_MS - 1);
    expect(onFire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it("clears both running and paused states cleanly", () => {
    const onFire = vi.fn();
    const ad = new AutoDeal(onFire);

    ad.start(10);
    ad.clear();
    expect(ad.view()).toBeNull();
    vi.advanceTimersByTime(20_000);
    expect(onFire).not.toHaveBeenCalled();

    ad.start(10);
    ad.pause("p1");
    ad.clear();
    expect(ad.view()).toBeNull();
    expect(ad.resume()).toBe(false);
  });
});
