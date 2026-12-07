import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusyCountdown } from "./BusyCountdown";

describe("BusyCountdown", () => {
  let ticks: (number | undefined)[];
  let countdown: BusyCountdown;

  beforeEach(() => {
    vi.useFakeTimers();
    ticks = [];
    countdown = new BusyCountdown((left) => ticks.push(left));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Whether a promise has settled by now, without waiting for it.
  async function hasSettled(promise: Promise<void>): Promise<boolean> {
    let settled = false;
    promise.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    return settled;
  }

  it("counts down once a second and resolves when the wait is over", async () => {
    const wait = countdown.wait(3);
    expect(ticks).toEqual([3]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(ticks).toEqual([3, 2, 1]);
    expect(await hasSettled(wait)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ticks).toEqual([3, 2, 1, undefined]);
    expect(await hasSettled(wait)).toBe(true);
  });

  it("never resolves a cancelled wait, and says no wait is running", async () => {
    const wait = countdown.wait(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect(countdown.cancel()).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(ticks).toEqual([3, 2, undefined]);
    expect(await hasSettled(wait)).toBe(false);
  });

  it("reports that there was nothing to cancel when no wait is running", async () => {
    expect(countdown.cancel()).toBe(false);
    countdown.wait(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(countdown.cancel()).toBe(false);
    expect(ticks).toEqual([1, undefined]);
  });

  it("abandons the running wait when a new one starts", async () => {
    const first = countdown.wait(5);
    await vi.advanceTimersByTimeAsync(1000);
    const second = countdown.wait(2);
    await vi.advanceTimersByTimeAsync(10000);
    expect(ticks).toEqual([5, 4, 2, 1, undefined]);
    expect(await hasSettled(first)).toBe(false);
    expect(await hasSettled(second)).toBe(true);
  });
});
