// Counts down the wait that a busy source asked for, one second at a time, so the gallery can
// show the user how long is left before it asks the source again. Only one wait runs at a
// time: a wait that is cancelled, or replaced by a new one, never resolves, so the search
// that was waiting on it never sends its retry.
export class BusyCountdown {
  private timer?: ReturnType<typeof setInterval>;

  // onTick receives the seconds left, then undefined once no wait is running.
  constructor(private readonly onTick: (secondsLeft: number | undefined) => void) {}

  // Starts a wait of `seconds`, abandoning any wait already running, and resolves when it ends.
  public wait(seconds: number): Promise<void> {
    clearInterval(this.timer);
    return new Promise((resolve) => {
      let left = seconds;
      this.onTick(left);
      this.timer = setInterval(() => {
        left -= 1;
        if (left > 0) {
          this.onTick(left);
          return;
        }
        this.cancel();
        resolve();
      }, 1000);
    });
  }

  // Stops the countdown and tells the gallery that no wait is running. A wait that was still
  // running is abandoned: its promise never resolves.
  public cancel(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.onTick(undefined);
  }
}
